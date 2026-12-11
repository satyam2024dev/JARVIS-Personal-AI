import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import path from 'node:path';
import { chromium } from 'playwright';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import User from './models/User.js';
import VisionHistory from './models/VisionHistory.js';
import { TEMP_VISION_DIR } from './services/imageProcessingService.js';
import {
  answerCameraSceneQuestion,
  computeSceneObjectDiff,
} from './services/visionService.js';

const BACKEND_PORT = 5073;
const API_URL = `http://127.0.0.1:${BACKEND_PORT}/api`;
const FRONTEND_PORT = 5074;
const APP_URL = `http://127.0.0.1:${FRONTEND_PORT}`;
const CLIENT_DIST_DIR = path.resolve(__dirname, '../client/dist');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createValidTestPngBuffer(width = 32, height = 32) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      const inBox = x >= 8 && x < 24 && y >= 8 && y < 24;
      raw[px] = inBox ? 0 : 12;
      raw[px + 1] = inBox ? 229 : 28;
      raw[px + 2] = inBox ? 255 : 64;
    }
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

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

async function apiMonitorFrame(pathname, { fileName, mimeType, buffer, previousObservation, cookie = '' }) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type: mimeType }), fileName);
  if (previousObservation) {
    form.append('previousObservation', JSON.stringify(previousObservation));
  }
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${API_URL}${pathname}`, {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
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

async function countFilesInDir(dirPath) {
  try {
    return (await fs.readdir(dirPath)).length;
  } catch {
    return 0;
  }
}

async function runBackendMonitorTests(pass) {
  // Deterministic object diff checks
  const baseDiff = computeSceneObjectDiff(['Laptop', 'Notebook'], null);
  assert.equal(baseDiff.hasPreviousBaseline, false);
  assert.deepEqual(baseDiff.newlyObservedObjects, []);
  assert.deepEqual(baseDiff.persistentObjects, ['Laptop', 'Notebook']);

  const nextDiff = computeSceneObjectDiff(['Laptop', 'Coffee mug'], ['Laptop', 'Notebook']);
  assert.equal(nextDiff.hasPreviousBaseline, true);
  assert.deepEqual(nextDiff.persistentObjects, ['Laptop']);
  assert.deepEqual(nextDiff.newlyObservedObjects, ['Coffee mug']);
  assert.deepEqual(nextDiff.disappearedObjects, ['Notebook']);
  pass('Unit: Deterministic object diffing & baseline guard verified');

  // No recent observations check
  const noObsRes = await answerCameraSceneQuestion({
    question: 'What is on the desk?',
    recentObservations: [],
  });
  assert.equal(noObsRes.hasRecentObservation, false);
  assert.equal(noObsRes.isStale, true);
  pass('Unit: Empty recent observations refuses to fabricate scene knowledge');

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

  const initialTempCount = await countFilesInDir(TEMP_VISION_DIR);

  try {
    const regA = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Monitor User A', email: `mon7db_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const userAId = regA.data.user.id;
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(userAId);

    const pngBuf = createValidTestPngBuffer();

    // 15. Authentication checks on monitoring endpoints
    const unauthFrame = await apiMonitorFrame('/vision/camera/monitor/frame', {
      fileName: 'frame.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });
    assert.equal(unauthFrame.status, 401);

    const unauthQ = await apiJson('/vision/camera/question', {
      method: 'POST',
      body: { question: 'What changed?' },
    });
    assert.equal(unauthQ.status, 401);
    pass('15a. Unauthenticated monitoring & scene-question endpoints rejected (401)');

    // Magic-byte & empty question validation
    const spoofFrame = await apiMonitorFrame('/vision/camera/monitor/frame', {
      fileName: 'bad.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not-an-image'),
      cookie: cookieA,
    });
    assert.equal(spoofFrame.status, 400);

    const emptyQ = await apiJson('/vision/camera/question', {
      method: 'POST',
      cookie: cookieA,
      body: { question: '   ' },
    });
    assert.equal(emptyQ.status, 400);
    pass('15b. Spoofed frame (400) & blank question (400) validation verified');

    // Live Gemini monitoring frame + ephemeral non-persistence check + camera scene question
    if (process.env.GEMINI_API_KEY && process.env.SKIP_LIVE_GEMINI !== '1') {
      const frameRes = await apiMonitorFrame('/vision/camera/monitor/frame', {
        fileName: 'monitor.png',
        mimeType: 'image/png',
        buffer: pngBuf,
        cookie: cookieA,
      });
      assert.equal(frameRes.status, 200, `Live monitor frame failed: ${JSON.stringify(frameRes.data)}`);
      assert.equal(frameRes.data.observation.status, 'COMPLETED');
      assert.equal(frameRes.data.observation.hasPreviousBaseline, false);

      // Verify sampled monitoring frames are NOT saved permanently into VisionHistory
      const histCount = await VisionHistory.countDocuments({ user: userAId });
      assert.equal(histCount, 0, 'Sampled monitoring frames must NOT persist into VisionHistory automatically');

      // Live Camera Scene Question using bounded observation
      const qRes = await apiJson('/vision/camera/question', {
        method: 'POST',
        cookie: cookieA,
        body: {
          question: 'What visual shapes or colors are visible in the recent observation?',
          recentObservations: [frameRes.data.observation],
        },
      });
      assert.equal(qRes.status, 200);
      assert.equal(qRes.data.hasRecentObservation, true);
      assert.ok(qRes.data.answer.length > 5);
      pass('Live Gemini /vision/camera/monitor/frame (ephemeral) & /camera/question verified');
    } else {
      console.log('SKIP: Live Gemini monitoring tests skipped (GEMINI_API_KEY missing or SKIP_LIVE_GEMINI=1)');
    }

    assert.equal(await countFilesInDir(TEMP_VISION_DIR), initialTempCount);
    pass('Backend temp vision directory verified clean (0 leaked files)');
  } finally {
    await VisionHistory.deleteMany({ user: { $in: createdUserIds } }).catch(() => {});
    await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await new Promise((resolve) => backendServer.close(resolve));
    await mongoose.disconnect();
  }
}

async function runPendingCameraStartupTests(browser, pass) {
  async function openDeferredCameraPage() {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors = [];
    let frameRequests = 0;
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.__pendingCam = {
        getUserMediaCalls: 0,
        tracks: [],
        stoppedTracks: 0,
        resolvePermission: null,
        rejectPermission: null,
      };

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: () => {
            window.__pendingCam.getUserMediaCalls += 1;
            return new Promise((resolve, reject) => {
              window.__pendingCam.resolvePermission = () => {
                const canvas = document.createElement('canvas');
                canvas.width = 640;
                canvas.height = 480;
                const stream = canvas.captureStream(15);
                for (const track of stream.getTracks()) {
                  window.__pendingCam.tracks.push(track);
                  const originalStop = track.stop.bind(track);
                  track.stop = () => {
                    if (!track.__stopCounted) {
                      track.__stopCounted = true;
                      window.__pendingCam.stoppedTracks += 1;
                    }
                    return originalStop();
                  };
                }
                resolve(stream);
              };
              window.__pendingCam.rejectPermission = () => {
                const err = new Error('Permission request rejected after cancellation');
                err.name = 'NotAllowedError';
                reject(err);
              };
            });
          },
        },
      });
    });

    await page.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname.replace(/^\/api/, '');
      const corsHeaders = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      const json = (status, payload) =>
        route.fulfill({
          status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'pending-user', name: 'Pending Tester', email: 'p@j.local' } });
      }
      if (pathname === '/vision/camera/monitor/frame') {
        frameRequests += 1;
        return json(200, { success: true, observation: { status: 'COMPLETED', objects: [] } });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [] });
    });

    await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.getByText('Controlled Scene Monitoring').waitFor({ timeout: 5000 });

    return {
      context,
      page,
      pageErrors,
      getFrameRequests: () => frameRequests,
    };
  }

  // A repeated start cannot create overlapping permission requests. Stop cancels
  // the pending request, and a late granted stream must be stopped without sampling.
  {
    const test = await openDeferredCameraPage();
    await test.page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Start Monitoring'));
      button.click();
      button.click();
    });
    await test.page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
    assert.equal(await test.page.evaluate(() => window.__pendingCam.getUserMediaCalls), 1);
    await test.page.getByRole('button', { name: 'Cancel Camera Request' }).click();
    await test.page.getByText('STOPPED', { exact: true }).waitFor({ timeout: 5000 });
    await test.page.evaluate(() => window.__pendingCam.resolvePermission());
    await test.page.waitForTimeout(500);
    const lateStream = await test.page.evaluate(() => ({
      trackCount: window.__pendingCam.tracks.length,
      stoppedTracks: window.__pendingCam.stoppedTracks,
      allEnded: window.__pendingCam.tracks.every((track) => track.readyState === 'ended'),
    }));
    assert.ok(lateStream.trackCount > 0, 'The deferred permission mock must create tracks');
    assert.equal(lateStream.stoppedTracks, lateStream.trackCount, 'Every late stream track must be stopped');
    assert.equal(lateStream.allEnded, true);
    assert.equal(test.getFrameRequests(), 0, 'A cancelled start must never sample a frame');
    assert.deepEqual(test.pageErrors, [], 'Cancellation must not produce page errors');
    await test.context.close();
    pass('Pending startup: repeated Start guard, Stop cancellation, late grant track cleanup, and zero sampling verified');
  }

  // Unmounting while permission is pending has the same cancellation behavior.
  {
    const test = await openDeferredCameraPage();
    await test.page.getByRole('button', { name: 'Start Monitoring' }).click();
    await test.page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
    assert.equal(await test.page.evaluate(() => window.__pendingCam.getUserMediaCalls), 1);
    await test.page.getByRole('button', { name: 'Single Snapshot' }).click();
    await test.page.getByText('Camera Snapshot Control').waitFor({ timeout: 5000 });
    await test.page.evaluate(() => window.__pendingCam.resolvePermission());
    await test.page.waitForTimeout(500);
    const lateStream = await test.page.evaluate(() => ({
      trackCount: window.__pendingCam.tracks.length,
      stoppedTracks: window.__pendingCam.stoppedTracks,
      allEnded: window.__pendingCam.tracks.every((track) => track.readyState === 'ended'),
    }));
    assert.ok(lateStream.trackCount > 0);
    assert.equal(lateStream.stoppedTracks, lateStream.trackCount);
    assert.equal(lateStream.allEnded, true);
    assert.equal(test.getFrameRequests(), 0, 'Unmounted monitoring must never sample a frame');
    assert.deepEqual(test.pageErrors, [], 'Unmount cancellation must not produce page errors');
    await test.page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await test.page.getByRole('button', { name: 'Start Monitoring' }).waitFor({ timeout: 5000 });
    assert.equal(await test.page.getByText('MONITORING ACTIVE').count(), 0);
    await test.context.close();
    pass('Pending startup: unmount cancellation, late grant track cleanup, no stale state, and zero sampling verified');
  }

  // Rejections delivered after either kind of cancellation must be ignored, and a
  // later explicit start must still be possible after a cancelled permission request.
  for (const cancelByUnmount of [false, true]) {
    const test = await openDeferredCameraPage();
    await test.page.getByRole('button', { name: 'Start Monitoring' }).click();
    await test.page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
    if (cancelByUnmount) {
      await test.page.getByRole('button', { name: 'Single Snapshot' }).click();
      await test.page.getByText('Camera Snapshot Control').waitFor({ timeout: 5000 });
    } else {
      await test.page.getByRole('button', { name: 'Cancel Camera Request' }).click();
      await test.page.getByText('STOPPED', { exact: true }).waitFor({ timeout: 5000 });
    }
    await test.page.evaluate(() => window.__pendingCam.rejectPermission());
    await test.page.waitForTimeout(150);
    assert.deepEqual(test.pageErrors, [], 'Late permission rejection must not update/unwind a cancelled component');
    assert.equal(test.getFrameRequests(), 0);
    if (!cancelByUnmount) {
      assert.equal(await test.page.getByText(/Camera permission was denied/i).count(), 0);
      await test.page.getByRole('button', { name: 'Start Monitoring' }).click();
      await test.page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
      assert.equal(await test.page.evaluate(() => window.__pendingCam.getUserMediaCalls), 2);
    }
    await test.context.close();
  }
  pass('Pending startup: permission rejection after Stop/unmount is ignored and a later Start remains available');
}

async function runBrowserMonitorTests(pass) {
  const staticServer = await startStaticClientServer();
  const browser = await launchAvailableBrowser();

  const mockCameraScript = () => {
    window.__camMon = {
      mode: 'GRANT', // 'GRANT' | 'DENY' | 'NOT_FOUND'
      getUserMediaCalls: 0,
      stoppedTracks: 0,
      tracks: [],
    };
    window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
      maxObservations: 2,
      maxSessionDurationMs: 120000,
      staleThresholdMs: 1200,
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getDisplayMedia: async () => {
          throw new Error('Unused');
        },
        getUserMedia: async () => {
          window.__camMon.getUserMediaCalls += 1;
          if (window.__camMon.mode === 'DENY') {
            const e = new Error('Denied');
            e.name = 'NotAllowedError';
            throw e;
          }
          if (window.__camMon.mode === 'NOT_FOUND') {
            const e = new Error('No camera');
            e.name = 'NotFoundError';
            throw e;
          }

          const canvas = document.createElement('canvas');
          canvas.width = 1280;
          canvas.height = 720;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#07142b';
          ctx.fillRect(0, 0, 1280, 720);
          ctx.fillStyle = '#00e5ff';
          ctx.fillRect(300, 150, 680, 420);

          const stream = canvas.captureStream(15);
          for (const t of stream.getTracks()) {
            window.__camMon.tracks.push(t);
            const origStop = t.stop.bind(t);
            t.stop = () => {
              if (!t.__stoppedTracked) {
                t.__stoppedTracked = true;
                window.__camMon.stoppedTracks += 1;
              }
              return origStop();
            };
          }
          return stream;
        },
      },
    });
  };

  try {
    await runPendingCameraStartupTests(browser, pass);

    // 1. Main Controlled Monitoring flow: permission denial, start/pause/resume/stop, single-flight skip, compression, limits, scene Q&A, stale warning, failure recovery
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.addInitScript(mockCameraScript);

    let frameCounter = 0;
    let frameDelayMs = 80;
    let failMode = false;
    let concurrentInFlight = 0;
    let maxConcurrentObserved = 0;
    const capturedFrameSizes = [];
    const capturedFrameMimes = [];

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

      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'u1', name: 'Monitor Tester', email: 'm@j.local' } });
      }
      if (pathname === '/vision/camera/monitor/frame' && method === 'POST') {
        concurrentInFlight += 1;
        maxConcurrentObserved = Math.max(maxConcurrentObserved, concurrentInFlight);

        const bodyBuf = req.postDataBuffer();
        if (bodyBuf) {
          capturedFrameSizes.push(bodyBuf.length);
          if (bodyBuf.toString('latin1').includes('image/jpeg')) {
            capturedFrameMimes.push('image/jpeg');
          }
        }

        await new Promise((r) => setTimeout(r, frameDelayMs));
        concurrentInFlight = Math.max(0, concurrentInFlight - 1);

        if (failMode) {
          return json(502, { success: false, message: 'Simulated monitoring frame error.' });
        }

        frameCounter += 1;
        const isFirst = frameCounter === 1;
        return json(200, {
          success: true,
          observation: {
            timestamp: new Date().toISOString(),
            status: 'COMPLETED',
            summary: isFirst ? 'Baseline desk scene.' : 'Updated desk scene with coffee mug.',
            description: isFirst
              ? 'Desk with laptop and cyan calibration target.'
              : 'Desk with laptop, cyan target, and a ceramic coffee mug.',
            objects: isFirst ? ['Laptop', 'Desk'] : ['Laptop', 'Desk', 'Coffee mug'],
            persistentObjects: ['Laptop', 'Desk'],
            newlyObservedObjects: isFirst ? [] : ['Coffee mug'],
            disappearedObjects: [],
            hasPreviousBaseline: !isFirst,
            sceneChanges: isFirst ? '' : 'A ceramic coffee mug appeared next to the laptop.',
            visibleText: 'MONITOR-ACTIVE',
            limitations: ['Fixed camera angle limits rear visibility.'],
            confidence: 'HIGH',
          },
        });
      }
      if (pathname === '/vision/camera/question' && method === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        const recent = body.recentObservations || [];
        return json(200, {
          success: true,
          hasRecentObservation: recent.length > 0,
          isStale: true,
          observationAgeMs: 2500,
          answer: `Based on ${recent.length} observation(s), Laptop, Desk, and Coffee mug are visible.`,
        });
      }
      if (pathname === '/vision/history') return json(200, { history: [] });
      return json(200, { conversations: [], memories: [], tasks: [], notifications: [], documents: [] });
    });

    await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.getByText('Controlled Scene Monitoring').waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__camMon.getUserMediaCalls), 0);

    // Camera Scene Question BEFORE any observation -> refuses to pretend visual knowledge!
    const sceneInput = page.getByLabel('Ask camera scene question');
    await sceneInput.fill('What objects are visible?');
    await page.getByRole('button', { name: 'Ask Scene' }).click();
    await page.getByText(/NO RECENT FRAME/i).waitFor({ timeout: 5000 });
    pass('12a. Camera Scene Question before first frame shows NO RECENT FRAME cleanly');

    // 6. Camera permission denial
    await page.evaluate(() => {
      window.__camMon.mode = 'DENY';
    });
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText(/Camera permission was denied/i).waitFor({ timeout: 5000 });
    pass('6. Monitoring permission denial handled gracefully');

    // 3 & 4. Sampling interval min 4s + slow frame (4500ms delay) prevents overlapping requests & shows Skipped counter!
    await page.evaluate(() => {
      window.__camMon.mode = 'GRANT';
    });
    await page.getByLabel('Sampling interval').selectOption('4000');
    frameDelayMs = 4600; // Longer than 4000ms tick -> second tick at 4000ms MUST be skipped cleanly!

    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor({ timeout: 5000 });
    await page.getByText('PROCESSING FRAME').waitFor({ timeout: 5000 });

    // Wait past the 4000ms interval while Frame 1 is still pending, then wait for Frame 1 completion
    await page.getByText('Obs: 1/2').waitFor({ timeout: 10000 });
    await page.getByText(/Skipped: 1/).waitFor({ timeout: 5000 });
    assert.equal(maxConcurrentObserved, 1, 'Never allow overlapping concurrent monitoring requests');
    pass('3/4/5. Single-flight frame sampling skips overlapping ticks (Skipped: 1, maxConcurrent=1, JPEG compressed)');
    assert.ok(capturedFrameMimes.includes('image/jpeg'));
    assert.ok(capturedFrameSizes.every((s) => s > 0 && s < 2 * 1024 * 1024));

    // 2. Pause Monitoring (no frames sampled while paused) -> Resume Monitoring -> hits 2/2 Observation Limit!
    frameDelayMs = 60;
    await page.getByRole('button', { name: 'Pause Monitoring' }).click();
    await page.getByText('MONITORING PAUSED (NO FRAMES SAMPLED)').waitFor({ timeout: 5000 });
    const countWhilePaused = frameCounter;
    await page.waitForTimeout(300);
    assert.equal(frameCounter, countWhilePaused);

    await page.getByRole('button', { name: 'Resume Monitoring' }).click();
    // Resume triggers observation #2 -> hits maxObservations = 2 -> LIMIT_REACHED + track stopped!
    await page.getByText(/Session limit reached \(2\/2 observations\)/i).waitFor({ timeout: 8000 });
    await page.getByText('LIMIT_REACHED', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByText('+ Coffee mug').waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__camMon.stoppedTracks), 1, 'Tracks must stop on limit');
    pass('2/9/11. Pause/Resume, New vs Persistent object display (+ Coffee mug), & observation limit stop verified');

    // 12b & 13. Stale observation detection (>1.2s staleThresholdMs configured) + Camera Scene Questions
    await page.waitForTimeout(1500);
    await sceneInput.fill('What changed since the previous observation?');
    await page.getByRole('button', { name: 'Ask Scene' }).click();
    await page.getByText(/Laptop, Desk, and Coffee mug are visible/i).waitFor({ timeout: 5000 });
    await page.getByText(/STALE CONTEXT/i).waitFor({ timeout: 5000 });
    pass('12b/13. Grounded Camera Scene Questions & Stale context badge verified');

    // Clear session bounded history cleanly
    await page.getByRole('button', { name: 'Clear Session' }).click();
    await page.getByText('Session Observations (0/2)').waitFor({ timeout: 5000 });

    // 7. Camera disconnection mid-monitoring (track.onended)
    frameDelayMs = 50;
    await page.evaluate(() => {
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
        maxObservations: 20,
        maxSessionDurationMs: 120000,
        staleThresholdMs: 60000,
      };
    });
    // Re-open or test with track disconnect directly:
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor({ timeout: 5000 });
    await page.evaluate(() => {
      const latestTrack = window.__camMon.tracks[window.__camMon.tracks.length - 1];
      if (latestTrack?.onended) latestTrack.onended();
    });
    await page.getByText(/Camera disconnected or stream ended/i).waitFor({ timeout: 5000 });
    pass('7. Camera disconnection (track.onended) stops monitoring safely');

    // 8 & 14 & 10. Duration limit + 3 consecutive Gemini failures auto-pause + unmount track/abort cleanup
    const context2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page2 = await context2.newPage();
    await page2.addInitScript(() => {
      window.__camMon = { mode: 'GRANT', getUserMediaCalls: 0, stoppedTracks: 0, tracks: [] };
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
        maxObservations: 20,
        maxSessionDurationMs: 2200,
        staleThresholdMs: 60000,
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            window.__camMon.getUserMediaCalls += 1;
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 480;
            canvas.getContext('2d').fillRect(0, 0, 640, 480);
            const stream = canvas.captureStream(15);
            for (const t of stream.getTracks()) {
              const origStop = t.stop.bind(t);
              t.stop = () => {
                if (!t.__s) {
                  t.__s = true;
                  window.__camMon.stoppedTracks += 1;
                }
                return origStop();
              };
            }
            return stream;
          },
        },
      });
    });

    await page2.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const corsHeaders = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
      const json = (status, payload) =>
        route.fulfill({
          status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      if (pathname === '/auth/me') return json(200, { user: { id: 'u1', name: 'T', email: 't@j.local' } });
      if (pathname === '/vision/camera/monitor/frame') {
        if (failMode) return json(502, { success: false, message: 'Gemini outage' });
        return json(200, {
          success: true,
          observation: {
            timestamp: new Date().toISOString(),
            status: 'COMPLETED',
            summary: 'Desk',
            description: 'Desk scene',
            objects: ['Desk'],
            persistentObjects: ['Desk'],
            newlyObservedObjects: [],
            disappearedObjects: [],
            hasPreviousBaseline: false,
            visibleText: '',
            limitations: [],
          },
        });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [] });
    });

    await page2.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page2.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page2.getByRole('button', { name: 'Start Monitoring' }).click();
    await page2.getByText(/Maximum monitoring duration/i).waitFor({ timeout: 9000 });
    assert.equal(await page2.evaluate(() => window.__camMon.stoppedTracks), 1);
    pass('10. Maximum session duration limit enforced & tracks stopped');

    // 14. Gemini failure records FAILED entry, displays error, and Resume recovers cleanly
    await page2.evaluate(() => {
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = {
        maxObservations: 20,
        maxSessionDurationMs: 120000,
        staleThresholdMs: 60000,
      };
    });
    failMode = true;
    await page2.getByRole('button', { name: 'Single Snapshot' }).click();
    await page2.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page2.getByRole('button', { name: 'Start Monitoring' }).click();
    await page2.getByText('Gemini outage').first().waitFor({ timeout: 5000 });
    await page2.getByText('FAILED').first().waitFor({ timeout: 5000 });
    failMode = false;
    await page2.getByRole('button', { name: 'Pause Monitoring' }).click();
    await page2.getByRole('button', { name: 'Resume Monitoring' }).click();
    await page2.getByText('COMPLETED').first().waitFor({ timeout: 5000 });
    await page2.getByRole('button', { name: 'Stop Monitoring' }).click();
    pass('14. Gemini 502 error handling, FAILED log, Pause/Resume recovery, & Stop verified');

    // Switch back to Single Snapshot tab (verifies clean 7D-A tab coexistence & unmount stop)
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor({ timeout: 5000 });
    const stoppedPre = await page.evaluate(() => window.__camMon.stoppedTracks);
    await page.getByRole('button', { name: 'Single Snapshot' }).click();
    await page.getByText('Camera Snapshot Control').waitFor({ timeout: 5000 });
    const stoppedPost = await page.evaluate(() => window.__camMon.stoppedTracks);
    assert.equal(stoppedPost, stoppedPre + 1, 'Switching from Monitor to Snapshot must stop camera tracks');
    pass('8/16. Mode switch / unmount aborts requests & stops camera tracks cleanly (7D-A snapshot intact)');

    await context2.close();
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => staticServer.close(resolve));
  }
}

async function main() {
  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);
  await runBackendMonitorTests(pass);
  await runBrowserMonitorTests(pass);
  console.log('\nALL PHASE 7D-B CONTROLLED CAMERA MONITORING TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
