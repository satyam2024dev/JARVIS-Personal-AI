import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import User from './models/User.js';
import VisionHistory from './models/VisionHistory.js';
import {
  analyzeTemporalScene,
  buildDeterministicTemporalSummary,
  detectVisualEvents,
  evaluateWatchConditions,
  validateWatchConditions,
} from './services/cameraSceneIntelligenceService.js';

const BACKEND_PORT = 5075;
const API_URL = `http://127.0.0.1:${BACKEND_PORT}/api`;
const FRONTEND_PORT = 5076;
const APP_URL = `http://127.0.0.1:${FRONTEND_PORT}`;
const CLIENT_DIST_DIR = path.resolve(__dirname, '../client/dist');

function extractCookieHeader(setCookieHeaders = []) {
  return setCookieHeaders
    .map((h) => h.split(';')[0])
    .filter(Boolean)
    .join('; ');
}

async function apiJson(pathname, { method = 'GET', body, cookie = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${API_URL}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, setCookies };
}

async function launchAvailableBrowser() {
  for (const opts of [
    { headless: true },
    { headless: true, channel: 'msedge' },
    { headless: true, channel: 'chrome' },
  ]) {
    try {
      return await chromium.launch(opts);
    } catch {
      // Try next channel
    }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

async function startStaticClientServer() {
  await fs.access(path.join(CLIENT_DIST_DIR, 'index.html'));
  const app = express();
  app.use(express.static(CLIENT_DIST_DIR));
  app.use((_req, res) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
  return new Promise((resolve) => {
    const server = app.listen(FRONTEND_PORT, '127.0.0.1', () => resolve(server));
  });
}

async function runBackendAndServiceTests(pass) {
  const t0 = new Date(Date.now() - 25000).toISOString();
  const t1 = new Date(Date.now() - 18000).toISOString();
  const t2 = new Date(Date.now() - 11000).toISOString();
  const t3 = new Date(Date.now() - 4000).toISOString();

  // 10. Missing baseline (0 and 1 observation)
  const emptyTemporal = buildDeterministicTemporalSummary([]);
  assert.equal(emptyTemporal.hasBaseline, false);
  assert.equal(emptyTemporal.isStale, true);
  assert.deepEqual(emptyTemporal.newlyObservedObjects, []);

  const singleObs = [{ timestamp: t0, status: 'COMPLETED', description: 'Desk and monitor.', objects: ['Desk', 'Monitor'] }];
  const singleEvents = detectVisualEvents(singleObs);
  assert.equal(singleEvents.events.length, 0);
  const singleTemporal = buildDeterministicTemporalSummary(singleObs);
  assert.equal(singleTemporal.observationCount, 1);
  assert.ok(singleTemporal.uncertainties.some((u) => u.includes('single baseline')));
  pass('10. Missing baseline (0 & 1 observation) emits zero false events');

  // 1, 2, 3, 4, 5. Temporal summary + New/Persistent/Disappeared + Arrangement/Text + Event timestamps + Sampling gap uncertainty
  const obsSeq = [
    {
      timestamp: t0,
      status: 'COMPLETED',
      summary: 'Desk with laptop',
      description: 'Wooden desk with laptop.',
      objects: ['Desk', 'Laptop'],
      visibleText: 'IDLE',
      limitations: [],
      confidence: 'HIGH',
    },
    {
      timestamp: t1,
      status: 'COMPLETED',
      summary: 'Coffee mug entered, text changed',
      description: 'Wooden desk with laptop and ceramic coffee mug on right side.',
      objects: ['Desk', 'Laptop', 'Coffee mug'],
      visibleText: 'BUILD OK',
      sceneChanges: 'Coffee mug placed to the right of laptop',
      limitations: [],
      confidence: 'HIGH',
    },
    {
      timestamp: t2,
      status: 'COMPLETED',
      summary: 'Coffee mug persists',
      description: 'Wooden desk with laptop and ceramic coffee mug.',
      objects: ['Desk', 'Laptop', 'Coffee mug'],
      visibleText: 'BUILD OK',
      limitations: [],
      confidence: 'HIGH',
    },
  ];

  const temporal = buildDeterministicTemporalSummary(obsSeq);
  assert.deepEqual(temporal.persistentObjects, ['Desk', 'Laptop']);
  assert.deepEqual(temporal.newlyObservedObjects, ['Coffee mug']);
  assert.ok(temporal.directObservations.length === 3);
  assert.ok(temporal.inferredExplanations.length >= 1);

  const detEvents = detectVisualEvents(obsSeq);
  const mugEnter = detEvents.events.find(
    (e) => e.eventType === 'OBJECT_ENTERED' && e.targetObject === 'Coffee mug'
  );
  assert.ok(mugEnter);
  assert.equal(mugEnter.firstObservedAt, t1);
  assert.equal(mugEnter.lastObservedAt, t2);
  assert.equal(mugEnter.isContinuing, true);
  assert.ok(mugEnter.limitations.some((l) => l.includes('Transition occurred between sampled frames')));
  assert.ok(detEvents.events.some((e) => e.eventType === 'TEXT_CHANGED'));
  assert.ok(detEvents.events.some((e) => e.eventType === 'ARRANGEMENT_CHANGED'));

  // Disappeared object on t3
  const obsWithLeave = [
    ...obsSeq,
    {
      timestamp: t3,
      status: 'COMPLETED',
      summary: 'Coffee mug removed',
      description: 'Wooden desk with laptop only.',
      objects: ['Desk', 'Laptop'],
      visibleText: 'BUILD OK',
      limitations: [],
      confidence: 'HIGH',
    },
  ];
  const leaveTemporal = buildDeterministicTemporalSummary(obsWithLeave);
  assert.deepEqual(leaveTemporal.disappearedObjects, []); // compared against baseline t0; check event step t2->t3!
  const leaveEvents = detectVisualEvents(obsWithLeave);
  assert.ok(
    leaveEvents.events.some((e) => e.eventType === 'OBJECT_LEFT' && e.targetObject === 'Coffee mug')
  );
  pass('1-5. Temporal summary, new/persistent/disappeared objects, arrangement/text diffs, timestamps & gap uncertainty verified');

  // 11. Stale observations handling
  const staleCheck = buildDeterministicTemporalSummary(obsSeq, {
    staleThresholdMs: 5000,
    nowMs: Date.now() + 30000,
  });
  assert.equal(staleCheck.isStale, true);
  assert.ok(staleCheck.uncertainties.some((u) => u.includes('(stale)')));
  pass('11. Stale observation detection and caveat verified');

  // 6, 8, 9. Watch condition validation (including unsafe biometric block), deduplication & cooldown
  assert.throws(
    () =>
      validateWatchConditions([
        { type: 'NEW_OBJECT_APPEARS', label: 'Facial recognition alert', targetObject: 'person face' },
      ]),
    (err) => err.code === 'UNSAFE_WATCH_CONDITION' && err.statusCode === 400
  );

  const validConds = validateWatchConditions([
    { id: 'w1', type: 'NEW_OBJECT_APPEARS', label: 'Watch Mug', targetObject: 'Coffee mug', cooldownMs: 15000 },
    { id: 'w2', type: 'OBJECT_DISAPPEARS', label: 'Paused Rule', targetObject: 'Laptop', enabled: false },
  ]);

  const nowBase = 1700000000000;
  // Turn t1 (mug enters) -> triggers alert!
  const eval1 = evaluateWatchConditions({
    conditions: validConds,
    events: detectVisualEvents(obsSeq.slice(0, 2)).events,
    latestObservation: obsSeq[1],
    previousAlertState: {},
    nowMs: nowBase,
  });
  assert.equal(eval1.triggeredAlerts.length, 1);

  // Turn t2 (mug stays present) -> deduplicated cleanly (0 new alerts!)
  const eval2 = evaluateWatchConditions({
    conditions: validConds,
    events: detEvents.events,
    latestObservation: obsSeq[2],
    previousAlertState: eval1.nextAlertState,
    nowMs: nowBase + 5000,
  });
  assert.equal(eval2.triggeredAlerts.length, 0);

  // Turn t4 (mug re-enters inside 15s cooldown at +10s) -> suppressed!
  const t4 = new Date(Date.now() - 1000).toISOString();
  const obsReEnter = [
    ...obsWithLeave,
    {
      timestamp: t4,
      status: 'COMPLETED',
      summary: 'Mug returned',
      description: 'Coffee mug returned to desk.',
      objects: ['Desk', 'Laptop', 'Coffee mug'],
      limitations: [],
    },
  ];
  const reEnterEvents = detectVisualEvents(obsReEnter).events;
  const evalWithinCooldown = evaluateWatchConditions({
    conditions: validConds,
    events: reEnterEvents,
    latestObservation: obsReEnter[4],
    previousAlertState: eval2.nextAlertState,
    nowMs: nowBase + 10000,
  });
  assert.equal(evalWithinCooldown.triggeredAlerts.length, 0);
  assert.equal(evalWithinCooldown.suppressedCount, 1);

  // After 15s cooldown (+20s) -> triggers cleanly!
  const evalAfterCooldown = evaluateWatchConditions({
    conditions: validConds,
    events: reEnterEvents,
    latestObservation: obsReEnter[4],
    previousAlertState: eval2.nextAlertState,
    nowMs: nowBase + 20000,
  });
  assert.equal(evalAfterCooldown.triggeredAlerts.length, 1);
  pass('6/8/9. Unsafe biometric rejection, alert deduplication, & cooldown suppression/recovery verified');

  // 12. Gemini failure handling falls back cleanly to deterministic temporal summary
  const failedGeminiRes = await analyzeTemporalScene({
    recentObservations: obsSeq,
    watchConditions: validConds,
    useGemini: true,
    geminiInvoke: async () => {
      throw new Error('Simulated Gemini timeout');
    },
  });
  assert.equal(failedGeminiRes.usedGemini, false);
  assert.ok(failedGeminiRes.geminiError.includes('Simulated Gemini timeout'));
  assert.equal(failedGeminiRes.temporalSummary.observationCount, 3);
  pass('12. Gemini temporal synthesis failure falls back cleanly with explicit error note');

  // Live HTTP Endpoint + Auth + Live Gemini test
  const runId = Date.now();
  const createdUserIds = [];

  await connectDB();
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/vision', visionRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });
  const backendServer = await new Promise((resolve) => {
    const s = app.listen(BACKEND_PORT, '127.0.0.1', () => resolve(s));
  });

  try {
    const unauth = await apiJson('/vision/camera/monitor/intelligence', {
      method: 'POST',
      body: { recentObservations: obsSeq },
    });
    assert.equal(unauth.status, 401);

    const regA = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Temporal User A', email: `tmp7dc_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    createdUserIds.push(regA.data.user.id);
    const cookieA = extractCookieHeader(regA.setCookies);

    // Unsafe biometric watch condition rejected via HTTP 400
    const badWatch = await apiJson('/vision/camera/monitor/intelligence', {
      method: 'POST',
      cookie: cookieA,
      body: {
        recentObservations: obsSeq,
        watchConditions: [{ type: 'NEW_OBJECT_APPEARS', targetObject: 'facial recognition' }],
      },
    });
    assert.equal(badWatch.status, 400);

    // Live Gemini temporal synthesis check
    if (process.env.GEMINI_API_KEY && process.env.SKIP_LIVE_GEMINI !== '1') {
      const liveIntel = await apiJson('/vision/camera/monitor/intelligence', {
        method: 'POST',
        cookie: cookieA,
        body: {
          recentObservations: obsSeq,
          watchConditions: validConds,
          useGemini: true,
        },
      });
      assert.equal(liveIntel.status, 200);
      assert.equal(liveIntel.data.usedGemini, true, `Live Gemini fallback: ${liveIntel.data.geminiError}`);
      assert.ok(liveIntel.data.temporalSummary.summary.length > 10);
      assert.ok(liveIntel.data.events.length >= 2);
      pass('13/Live. Authenticated /vision/camera/monitor/intelligence & Live Gemini synthesis verified');
    } else {
      console.log('SKIP: Live Gemini temporal summary test skipped (GEMINI_API_KEY missing or SKIP_LIVE_GEMINI=1)');
    }
  } finally {
    await VisionHistory.deleteMany({ user: { $in: createdUserIds } }).catch(() => {});
    await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await new Promise((resolve) => backendServer.close(resolve));
    await mongoose.disconnect();
  }
}

async function runBrowserWatchUiTests(pass) {
  const staticServer = await startStaticClientServer();
  const browser = await launchAvailableBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
      window.__cam7dc = { stoppedTracks: 0 };
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
        maxObservations: 4,
        maxSessionDurationMs: 120000,
        staleThresholdMs: 60000,
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getDisplayMedia: async () => {
            throw new Error('Unused');
          },
          getUserMedia: async () => {
            const c = document.createElement('canvas');
            c.width = 640;
            c.height = 480;
            c.getContext('2d').fillRect(0, 0, 640, 480);
            const stream = c.captureStream(15);
            for (const t of stream.getTracks()) {
              const orig = t.stop.bind(t);
              t.stop = () => {
                if (!t.__s) {
                  t.__s = true;
                  window.__cam7dc.stoppedTracks += 1;
                }
                return orig();
              };
            }
            return stream;
          },
        },
      });
    });

    let tick = 0;
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const method = req.method();
      const corsHeaders = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
      const json = (status, payload) =>
        route.fulfill({
          status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

      if (pathname === '/auth/me') return json(200, { user: { id: 'u1', name: 'Tester', email: 't@j.local' } });
      if (pathname === '/vision/camera/monitor/frame' && method === 'POST') {
        tick += 1;
        const ts = new Date().toISOString();
        const isFirst = tick === 1;
        const obs = {
          timestamp: ts,
          status: 'COMPLETED',
          summary: isFirst ? 'Desk baseline' : 'Package arrived on desk',
          description: isFirst ? 'Desk and keyboard.' : 'Desk, keyboard, and a brown parcel box.',
          objects: isFirst ? ['Desk', 'Keyboard'] : ['Desk', 'Keyboard', 'Parcel box'],
          persistentObjects: ['Desk', 'Keyboard'],
          newlyObservedObjects: isFirst ? [] : ['Parcel box'],
          disappearedObjects: [],
          hasPreviousBaseline: !isFirst,
          sceneChanges: isFirst ? '' : 'Parcel box placed on left corner',
          visibleText: isFirst ? '' : 'PARCEL-7D',
          limitations: ['Sampling interval gap caveat'],
          confidence: 'HIGH',
        };
        const events = isFirst
          ? []
          : [
              {
                eventId: 'OBJECT_ENTERED:parcel box',
                eventType: 'OBJECT_ENTERED',
                targetObject: 'Parcel box',
                description: 'New object "Parcel box" observed entering the visible scene.',
                firstObservedAt: ts,
                lastObservedAt: ts,
                confidence: 'HIGH',
                limitations: ['Transition occurred between sampled frames (~4s interval).'],
              },
            ];
        // Emulate Watch Alert firing on tick 2, deduplicated on tick 3+
        const triggeredAlerts =
          tick === 2
            ? [
                {
                  id: 'alert_parcel_1',
                  conditionId: 'w_mock',
                  conditionLabel: 'Watch Parcel',
                  eventType: 'OBJECT_ENTERED',
                  message: 'New object "Parcel box" observed entering the visible scene.',
                  timestamp: ts,
                  confidence: 'HIGH',
                  limitations: ['Sampling interval gap caveat'],
                },
              ]
            : [];

        return json(200, {
          success: true,
          observation: obs,
          temporalSummary: {
            hasBaseline: true,
            observationCount: tick,
            isStale: false,
            summary: obs.description,
            directObservations: [`[${ts}] ${obs.description}`],
            inferredExplanations: isFirst ? [] : ['Object count increased vs baseline.'],
            uncertainties: ['Sampling interval gap caveat'],
          },
          events,
          triggeredAlerts,
          suppressedCount: tick >= 3 ? 1 : 0,
          nextAlertState: { active: true },
        });
      }
      if (pathname === '/vision/camera/monitor/intelligence' && method === 'POST') {
        return json(200, {
          success: true,
          usedGemini: true,
          temporalSummary: {
            hasBaseline: true,
            observationCount: tick,
            isStale: false,
            summary: 'AI Temporal Brief: Parcel box entered after baseline frame and stayed visible.',
            directObservations: ['Baseline: Desk & Keyboard', 'Later: Parcel box visible'],
            inferredExplanations: ['Likely placed between baseline and follow-up frame.'],
            uncertainties: ['Exact placement moment between sampled frames is unknown.'],
            model: 'gemini-3.5-flash-lite',
          },
          events: [],
        });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [] });
    });

    await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();

    // 6 & 7. Watch condition creation, biometric rejection, pause, edit, and deletion in UI
    await page.getByLabel('Watch target keyword').fill('facial recognition');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByText(/Biometric, identity, or personal-attribute watch conditions are prohibited/i).waitFor({ timeout: 5000 });

    await page.getByLabel('Watch rule label').fill('Watch Parcel');
    await page.getByLabel('Watch target keyword').fill('Parcel box');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByText('Watch Parcel').waitFor({ timeout: 5000 });

    await page.getByLabel('Pause Watch Parcel').click();
    await page.getByText('PAUSED', { exact: true }).first().waitFor({ timeout: 5000 });
    await page.getByLabel('Enable Watch Parcel').click();
    await page.getByLabel('Edit Watch Parcel').click();
    await page.getByLabel('Watch rule label').fill('Watch Parcel Edited');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Watch Parcel Edited').waitFor({ timeout: 5000 });

    // Create + delete extra rule
    await page.getByLabel('Watch rule label').fill('Temp Rule');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByLabel('Delete Temp Rule').click();
    assert.equal(await page.getByText('Temp Rule').count(), 0);
    pass('7. Watch condition creation, biometric UI block, pause/resume, edit & delete verified');

    // Start monitoring -> wait for 2 frames -> alert toast + alerts panel + events log + AI temporal brief
    await page.getByLabel('Sampling interval').selectOption('4000');
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('Obs: 2/4').waitFor({ timeout: 10000 });
    await page.getByText('Watch Alerts (1)').waitFor({ timeout: 5000 });
    await page.getByText('Detected Visual Events (1)').waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: /Synthesize Temporal Brief/i }).click();
    await page.getByText(/AI Temporal Brief: Parcel box entered/i).first().waitFor({ timeout: 5000 });
    await page.getByText('Cautious Explanations (Inference)').waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'Stop Monitoring' }).click();
    assert.equal(await page.evaluate(() => window.__cam7dc.stoppedTracks), 1);
    pass('14/UI. Visual Events, Watch Alerts toast/list, & AI Temporal Brief synthesis verified');

    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => staticServer.close(resolve));
  }
}

async function main() {
  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);
  await runBackendAndServiceTests(pass);
  await runBrowserWatchUiTests(pass);
  console.log('\nALL PHASE 7D-C SCENE INTELLIGENCE & VISUAL EVENT DETECTION TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
