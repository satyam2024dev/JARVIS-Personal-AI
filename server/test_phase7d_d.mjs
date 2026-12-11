import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import express from 'express';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import {
  buildDeterministicTemporalSummary,
  detectVisualEvents,
} from './services/cameraSceneIntelligenceService.js';
import {
  buildCameraSessionCsv,
  buildCameraSessionReport,
  MAX_SESSION_REPORT_ALERTS,
  MAX_SESSION_REPORT_EVENTS,
  MAX_SESSION_REPORT_OBSERVATIONS,
} from '../client/src/utils/cameraSessionReport.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_PORT = 5075;
const APP_URL = `http://127.0.0.1:${FRONTEND_PORT}`;
const CLIENT_DIST_DIR = path.resolve(__dirname, '../client/dist');

async function startStaticClientServer() {
  await fs.access(path.join(CLIENT_DIST_DIR, 'index.html'));
  const app = express();
  app.use(express.static(CLIENT_DIST_DIR));
  app.use((_req, res) => res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html')));
  return new Promise((resolve) => {
    const server = app.listen(FRONTEND_PORT, '127.0.0.1', () => resolve(server));
  });
}

async function launchAvailableBrowser() {
  for (const options of [{ headless: true }, { headless: true, channel: 'msedge' }, { headless: true, channel: 'chrome' }]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Try the next installed browser.
    }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

function verifyReportBuilder(pass) {
  const observation = (index) => ({
    timestamp: new Date(1700000000000 + index * 1000).toISOString(),
    status: 'COMPLETED',
    description: index === 0 ? '=2+2, "quoted" scene' : `Scene ${index}`,
    objects: ['Desk', `Object ${index}`],
  });
  const observations = Array.from({ length: 30 }, (_, index) => observation(index));
  const events = Array.from({ length: 110 }, (_, index) => ({
    eventId: `event-${index}`,
    eventType: 'OBJECT_ENTERED',
    firstObservedAt: observation(index).timestamp,
    confidence: 'HIGH',
    description: `Object ${index} entered`,
  }));
  const alerts = Array.from({ length: 110 }, (_, index) => ({
    id: `alert-${index}`,
    timestamp: observation(index).timestamp,
    conditionType: 'NEW_OBJECT_APPEARS',
    severity: 'HIGH',
    confidence: 'HIGH',
    message: `Alert ${index}`,
  }));
  const report = buildCameraSessionReport({
    observations,
    visualEvents: events,
    watchAlerts: alerts,
    watchConditions: Array.from({ length: 15 }, (_, index) => ({ id: `watch-${index}` })),
    sessionStartedAt: observations[0].timestamp,
    sessionEndedAt: observations[29].timestamp,
    temporalSummary: {
      summary: 'Bounded sample summary',
      directObservations: ['Frame one', 'Frame two'],
      inferredExplanations: ['Possible placement between samples'],
      uncertainties: ['Sampling gap'],
      model: 'deterministic',
    },
    nowMs: 1700000040000,
  });
  assert.equal(report.observations.length, MAX_SESSION_REPORT_OBSERVATIONS);
  assert.equal(report.visualEvents.length, MAX_SESSION_REPORT_EVENTS);
  assert.equal(report.alerts.length, MAX_SESSION_REPORT_ALERTS);
  assert.equal(report.watchConditions.length, 10);
  assert.equal(report.statistics.observationCount, 20);
  assert.equal(report.statistics.completedObservationCount, 20);
  assert.equal(report.statistics.uniqueObjectCount, 21);
  assert.equal(report.privacy.rawCameraFramesIncluded, false);
  assert.equal(report.sceneSummary.summary, 'Bounded sample summary');

  const csv = buildCameraSessionCsv(report);
  assert.ok(csv.startsWith('"record_type","timestamp","type"'));
  assert.ok(csv.includes('"\'=2+2, ""quoted"" scene"'), 'CSV text cells must be escaped and formula-safe');
  assert.equal(csv.split('\r\n').length, 2 + report.observations.length + report.visualEvents.length + report.alerts.length);
  pass('Node report checks: bounded export, session statistics, privacy marker, and CSV escaping verified');

  const backendObservations = [
    {
      timestamp: '2026-04-20T10:00:00.000Z',
      status: 'COMPLETED',
      description: 'Desk and laptop.',
      objects: ['Desk', 'Laptop'],
      confidence: 'HIGH',
    },
    {
      timestamp: '2026-04-20T10:00:06.000Z',
      status: 'COMPLETED',
      description: 'Desk, laptop, and parcel.',
      objects: ['Desk', 'Laptop', 'Parcel'],
      confidence: 'HIGH',
    },
  ];
  const backendEvents = detectVisualEvents(backendObservations, {
    nowMs: Date.parse('2026-04-20T10:00:07.000Z'),
  }).events;
  const backendSummary = buildDeterministicTemporalSummary(backendObservations, {
    nowMs: Date.parse('2026-04-20T10:00:07.000Z'),
  });
  assert.ok(backendEvents.some((event) => event.eventType === 'OBJECT_ENTERED' && event.targetObject === 'Parcel'));
  assert.ok(backendSummary.newlyObservedObjects.includes('Parcel'));
  assert.deepEqual(backendSummary.persistentObjects, ['Desk', 'Laptop']);
  const integratedReport = buildCameraSessionReport({
    observations: backendObservations,
    visualEvents: backendEvents,
    nowMs: Date.parse('2026-04-20T10:00:07.000Z'),
  });
  assert.equal(integratedReport.statistics.visualEventCount, backendEvents.length);
  assert.equal(integratedReport.statistics.uniqueObjectCount, 3);
  pass('Backend contract: existing scene intelligence events and summaries feed session analytics correctly');
}

async function verifyDashboardUi(pass) {
  const staticServer = await startStaticClientServer();
  let browser;
  try {
    browser = await launchAvailableBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__dashboardCam = { getUserMediaCalls: 0, stoppedTracks: 0, tracks: [], frameTick: 0 };
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
        maxObservations: 4,
        maxSessionDurationMs: 120000,
        staleThresholdMs: 60000,
      };
      const originalCreate = URL.createObjectURL.bind(URL);
      const originalRevoke = URL.revokeObjectURL.bind(URL);
      window.__reportUrls = { created: [], revoked: [] };
      URL.createObjectURL = (blob) => {
        const url = originalCreate(blob);
        window.__reportUrls.created.push(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        window.__reportUrls.revoked.push(url);
        return originalRevoke(url);
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            window.__dashboardCam.getUserMediaCalls += 1;
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 480;
            canvas.getContext('2d').fillRect(0, 0, 640, 480);
            const stream = canvas.captureStream(15);
            for (const track of stream.getTracks()) {
              window.__dashboardCam.tracks.push(track);
              const originalStop = track.stop.bind(track);
              track.stop = () => {
                if (!track.__countedStopped) {
                  track.__countedStopped = true;
                  window.__dashboardCam.stoppedTracks += 1;
                }
                return originalStop();
              };
            }
            return stream;
          },
        },
      });
    });

    let frameTick = 0;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname.replace(/^\/api/, '');
      const corsHeaders = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
      const json = (status, payload) => route.fulfill({
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'dashboard-user', name: 'Dashboard Tester', email: 'dash@j.local' } });
      }
      if (pathname === '/vision/camera/monitor/frame' && request.method() === 'POST') {
        frameTick += 1;
        const timestamp = new Date(Date.now() + frameTick * 1000).toISOString();
        const isSecond = frameTick >= 2;
        return json(200, {
          success: true,
          observation: {
            id: `sample-${frameTick}`,
            timestamp,
            status: 'COMPLETED',
            summary: isSecond ? 'Desk and new parcel' : 'Desk baseline',
            description: isSecond ? 'Desk with a parcel beside the laptop.' : 'Desk with laptop.',
            objects: isSecond ? ['Desk', 'Laptop', 'Parcel'] : ['Desk', 'Laptop'],
            limitations: [],
            confidence: 'HIGH',
          },
          temporalSummary: {
            summary: isSecond ? 'Parcel observed beside the laptop.' : 'Desk baseline observed.',
            observationCount: frameTick,
          },
          events: isSecond ? [
            {
              eventId: 'OBJECT_ENTERED:parcel',
              eventType: 'OBJECT_ENTERED',
              targetObject: 'Parcel',
              description: 'Parcel entered the sampled scene.',
              firstObservedAt: timestamp,
              lastObservedAt: timestamp,
              confidence: 'HIGH',
              limitations: ['Sample interval gap'],
            },
            {
              eventId: 'ARRANGEMENT_CHANGED@1',
              eventType: 'ARRANGEMENT_CHANGED',
              targetObject: '',
              description: 'Parcel observed beside the laptop.',
              firstObservedAt: timestamp,
              lastObservedAt: timestamp,
              confidence: 'MEDIUM',
              limitations: ['Sample interval gap'],
            },
          ] : [],
          triggeredAlerts: isSecond ? [{
            id: 'dashboard-alert-1',
            conditionId: 'watch_mock',
            conditionLabel: 'Parcel watch',
            conditionType: 'NEW_OBJECT_APPEARS',
            message: 'Parcel entered the sampled scene.',
            timestamp,
            confidence: 'HIGH',
            limitations: ['Sample interval gap'],
          }] : [],
          suppressedCount: 0,
          nextAlertState: {},
        });
      }
      if (pathname === '/vision/camera/monitor/intelligence') {
        return json(200, { success: true, usedGemini: false, temporalSummary: { summary: 'Local temporal summary.' }, events: [] });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [] });
    });

    await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.getByRole('region', { name: 'Camera session analytics dashboard' }).waitFor();
    assert.equal(await page.evaluate(() => window.__dashboardCam.getUserMediaCalls), 0, 'Dashboard mount must not activate camera');
    await page.getByText('Observation Timeline (0/20)').waitFor();

    await page.getByLabel('Watch rule label').fill('Parcel watch');
    await page.getByLabel('Watch target keyword').fill('Parcel');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('Obs: 2/4').waitFor({ timeout: 12000 });
    await page.getByText('Observation Timeline (2/20)').waitFor();
    await page.getByText('Detected Visual Events (2)').waitFor();
    await page.getByText('Watch Alerts (1)').waitFor();
    await page.getByText('HIGH SEVERITY').waitFor();
    await page.getByText(/Cooldown ACTIVE/).waitFor();
    await page.getByLabel('Visual event filter').selectOption('OBJECT_ENTERED');
    await page.getByText('Detected Visual Events (1/2)').waitFor();
    await page.getByText('Session scene summary').waitFor();

    const jsonDownloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const jsonDownload = await jsonDownloadEvent;
    const jsonText = await fs.readFile(await jsonDownload.path(), 'utf8');
    const exportedJson = JSON.parse(jsonText);
    assert.equal(exportedJson.privacy.rawCameraFramesIncluded, false);
    assert.equal(exportedJson.statistics.completedObservationCount, 2);
    assert.ok(exportedJson.visualEvents.length >= 2);
    assert.equal(exportedJson.sceneSummary.summary, 'Parcel observed beside the laptop.');

    const csvDownloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await csvDownloadEvent;
    const csvText = await fs.readFile(await csvDownload.path(), 'utf8');
    assert.ok(csvText.startsWith('"record_type","timestamp"'));
    assert.ok(csvText.includes('"visual_event"'));
    assert.ok(csvText.includes('"session_summary"'));
    const urlStats = await page.evaluate(() => ({
      created: window.__reportUrls.created.length,
      revoked: window.__reportUrls.revoked.length,
    }));
    assert.equal(urlStats.created, 2);
    assert.equal(urlStats.revoked, 2, 'Each export object URL must be revoked');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    const mobileWidths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    assert.ok(mobileWidths.content <= mobileWidths.viewport + 1, `Mobile dashboard overflows: ${JSON.stringify(mobileWidths)}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktopWidths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    assert.ok(desktopWidths.content <= desktopWidths.viewport + 1, `Desktop dashboard overflows: ${JSON.stringify(desktopWidths)}`);

    await page.getByRole('button', { name: 'Stop Monitoring' }).click();
    await context.close();
    pass('Playwright dashboard: activation, timeline, event filters, watch alerts, JSON/CSV downloads, URL cleanup, and responsive widths verified');
  } finally {
    await browser?.close();
    await new Promise((resolve) => staticServer.close(resolve));
  }
}

async function main() {
  const pass = (message) => console.log(`PASS: ${message}`);
  verifyReportBuilder(pass);
  await verifyDashboardUi(pass);
  console.log('\nALL PHASE 7D-D CAMERA DASHBOARD & SCENE ANALYTICS TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
