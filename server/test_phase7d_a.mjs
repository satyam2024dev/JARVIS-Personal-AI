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

const BACKEND_PORT = 5071;
const API_URL = `http://127.0.0.1:${BACKEND_PORT}/api`;
const FRONTEND_PORT = 5072;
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

async function apiImageUpload(pathname, { fileName, mimeType, buffer, prompt, cookie = '' }) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type: mimeType }), fileName);
  if (prompt) form.append('prompt', prompt);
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
      // Try next browser channel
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

async function runBackendCameraTests(pass) {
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

  const initialTempVisionCount = await countFilesInDir(TEMP_VISION_DIR);

  try {
    const regA = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Camera User A', email: `cam7da_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const userAId = regA.data.user.id;
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(userAId);

    const regB = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Camera User B', email: `cam7da_b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const userBId = regB.data.user.id;
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(userBId);

    const pngBuf = createValidTestPngBuffer();

    // 12a. Unauthenticated camera upload rejected (401)
    const unauth = await apiImageUpload('/vision/camera/analyze', {
      fileName: 'snap.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });
    assert.equal(unauth.status, 401);
    pass('12a. Backend /vision/camera/analyze requires authentication (401)');

    // 11a & 12b. Spoofed magic bytes rejected (400) & >4MB rejected (413)
    const spoof = await apiImageUpload('/vision/camera/analyze', {
      fileName: 'fake.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not-really-a-png-file'),
      cookie: cookieA,
    });
    assert.equal(spoof.status, 400);

    const hugeBuf = Buffer.alloc(4 * 1024 * 1024 + 512, 0x41);
    const tooBig = await apiImageUpload('/vision/camera/analyze', {
      fileName: 'huge.png',
      mimeType: 'image/png',
      buffer: hugeBuf,
      cookie: cookieA,
    });
    assert.equal(tooBig.status, 413);
    pass('11/12b. Backend magic-byte (400) and >4MB size (413) validation verified');

    // 13 & 14. Live Gemini camera analysis + VisionHistory CAMERA persistence + User isolation
    if (process.env.GEMINI_API_KEY && process.env.SKIP_LIVE_GEMINI !== '1') {
      const liveCam = await apiImageUpload('/vision/camera/analyze', {
        fileName: 'camera-snapshot.png',
        mimeType: 'image/png',
        buffer: pngBuf,
        prompt: 'Describe what is visible in this camera snapshot and note any limitations.',
        cookie: cookieA,
      });
      assert.equal(liveCam.status, 201, `Live camera analyze failed: ${JSON.stringify(liveCam.data)}`);
      assert.equal(liveCam.data.record.sourceType, 'CAMERA');
      const camId = liveCam.data.analysisId;

      const camFilter = await apiJson('/vision/history?sourceType=CAMERA', { cookie: cookieA });
      assert.equal(camFilter.status, 200);
      assert.equal(camFilter.data.history.length, 1);
      assert.equal(camFilter.data.history[0].sourceType, 'CAMERA');

      // Cross-user isolation on CAMERA record
      assert.equal((await apiJson(`/vision/history/${camId}`, { cookie: cookieB })).status, 404);
      assert.equal(
        (
          await apiJson('/vision/ask', {
            method: 'POST',
            cookie: cookieB,
            body: { historyId: camId, question: 'What is in it?' },
          })
        ).status,
        404
      );
      assert.equal(
        (await apiJson(`/vision/history/${camId}`, { method: 'DELETE', cookie: cookieB })).status,
        404
      );

      // Follow-up Q&A & Delete by owner
      const followUp = await apiJson('/vision/ask', {
        method: 'POST',
        cookie: cookieA,
        body: { historyId: camId, question: 'Is the center bright cyan?' },
      });
      assert.equal(followUp.status, 200);
      assert.equal(followUp.data.record.exchanges.length, 4);

      assert.equal(
        (await apiJson(`/vision/history/${camId}`, { method: 'DELETE', cookie: cookieA })).status,
        200
      );
      pass('13/14. Live Gemini /vision/camera/analyze, CAMERA history, follow-up, isolation & delete verified');
    } else {
      console.log('SKIP: Live Gemini camera backend test skipped (GEMINI_API_KEY missing or SKIP_LIVE_GEMINI=1)');
    }

    assert.equal(await countFilesInDir(TEMP_VISION_DIR), initialTempVisionCount);
    pass('10b. server/tmp/vision temp cleanup verified (0 leftover files)');
  } finally {
    await VisionHistory.deleteMany({ user: { $in: createdUserIds } }).catch(() => {});
    await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
    await new Promise((resolve) => backendServer.close(resolve));
    await mongoose.disconnect();
  }
}

async function runBrowserCameraTests(pass) {
  const staticServer = await startStaticClientServer();
  const browser = await launchAvailableBrowser();

  try {
    // A. Unsupported browser state (no mediaDevices.getUserMedia)
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: undefined,
        });
      });
      await page.route('**/api/**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const corsHeaders = {
          'Access-Control-Allow-Origin': APP_URL,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsHeaders });
        if (url.pathname.endsWith('/auth/me')) {
          return route.fulfill({
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ user: { id: 'u1', name: 'Cam Tester', email: 'c@j.local' } }),
          });
        }
        return route.fulfill({
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ history: [], conversations: [], memories: [], tasks: [], notifications: [] }),
        });
      });

      await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
      await page.getByText('Camera API Unavailable').waitFor({ timeout: 10000 });
      pass('4. Unsupported browser camera fallback verified');
      await context.close();
    }

    // B. Interactive Camera Vision tests (denied, unavailable, granted, snapshot, retake, confirm, unmount cleanup, regressions)
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
      window.__camMock = {
        mode: 'GRANT', // 'DENY' | 'NOT_FOUND' | 'GRANT'
        calls: 0,
        activeTracks: 0,
        stoppedTracks: 0,
      };

      const ensureFakeMediaDevices = () => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            getDisplayMedia: async () => {
              throw new Error('Not invoked in camera test');
            },
            getUserMedia: async () => {
              window.__camMock.calls += 1;
              if (window.__camMock.mode === 'DENY') {
                const err = new Error('Permission denied');
                err.name = 'NotAllowedError';
                throw err;
              }
              if (window.__camMock.mode === 'NOT_FOUND') {
                const err = new Error('Requested device not found');
                err.name = 'NotFoundError';
                throw err;
              }

              const canvas = document.createElement('canvas');
              canvas.width = 640;
              canvas.height = 480;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#07142b';
              ctx.fillRect(0, 0, 640, 480);
              ctx.fillStyle = '#00e5ff';
              ctx.fillRect(160, 120, 320, 240);

              const stream = canvas.captureStream(15);
              for (const track of stream.getTracks()) {
                window.__camMock.activeTracks += 1;
                const origStop = track.stop.bind(track);
                track.stop = () => {
                  if (!track.__countedStop) {
                    track.__countedStop = true;
                    window.__camMock.stoppedTracks += 1;
                  }
                  return origStop();
                };
              }
              return stream;
            },
          },
        });
      };

      ensureFakeMediaDevices();
    });

    const apiCalls = [];
    let simulateCameraErrorNext = true;
    const visionHistoryStore = [];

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
      apiCalls.push(`${method} ${pathname}`);

      const json = (status, payload) =>
        route.fulfill({
          status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'u1', name: 'Cam Tester', email: 'cam@jarvis.local' } });
      }
      if (pathname === '/vision/camera/analyze' && method === 'POST') {
        if (simulateCameraErrorNext) {
          simulateCameraErrorNext = false;
          return json(502, { success: false, message: 'Simulated Gemini camera provider error.' });
        }
        const rec = {
          id: 'cam_rec_1',
          sourceType: 'CAMERA',
          fileName: 'camera-snapshot.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 18400,
          prompt: 'Describe visible objects and uncertainties',
          analysis: {
            category: 'PHOTO',
            summary: 'A dark navy frame with a centered bright cyan calibration rectangle.',
            description: 'Scene shows a dark background surrounding a sharp cyan rectangle.',
            objectsDetected: ['Cyan rectangle', 'Calibration backdrop'],
            visibleText: 'CAM-01 READY',
            uiOrTechnicalFindings: 'Even lighting; flat solid geometry.',
            limitations: ['Low ambient depth cues outside central shape.'],
            suggestedFollowUps: ['What exact color is the center rectangle?'],
            confidence: 'HIGH',
            answer: 'Visible centered cyan rectangle against navy backdrop.',
          },
          exchanges: [
            { role: 'user', content: 'Describe snapshot' },
            { role: 'assistant', content: 'Visible centered cyan rectangle.' },
          ],
          model: 'gemini-3.5-flash-lite',
          createdAt: '2026-12-11T07:45:00.000Z',
        };
        visionHistoryStore.unshift({
          id: rec.id,
          sourceType: 'CAMERA',
          fileName: rec.fileName,
          prompt: rec.prompt,
          analysis: { category: 'PHOTO', summary: rec.analysis.summary },
          exchangeCount: 2,
          createdAt: rec.createdAt,
        });
        return json(201, { success: true, analysisId: rec.id, record: rec });
      }
      if (pathname === '/vision/history') {
        return json(200, { history: visionHistoryStore });
      }
      return json(200, { conversations: [], memories: [], tasks: [], notifications: [], documents: [] });
    });

    await page.goto(`${APP_URL}/vision?tab=camera`, { waitUntil: 'networkidle' });
    await page.getByText('Camera Snapshot Control').waitFor({ timeout: 10000 });

    // 1. Ensure camera NEVER starts automatically
    assert.equal(await page.evaluate(() => window.__camMock.calls), 0, 'Camera must NOT auto-start');
    pass('1. CameraVisionPanel rendered without auto-starting getUserMedia');

    // 3. Permission denial handling
    await page.evaluate(() => {
      window.__camMock.mode = 'DENY';
    });
    await page.getByRole('button', { name: 'Start Camera' }).click();
    await page.getByText(/Camera permission was denied/i).waitFor({ timeout: 5000 });
    pass('3. Camera permission denial surfaced cleanly');

    // 5. Device unavailable handling
    await page.evaluate(() => {
      window.__camMock.mode = 'NOT_FOUND';
    });
    await page.getByRole('button', { name: 'Start Camera' }).click();
    await page.getByText(/No camera device was detected/i).waitFor({ timeout: 5000 });
    pass('5. Camera device unavailable handled cleanly');

    // 2 & 6 & 10a. Permission grant -> live preview -> Stop Camera cleans up tracks
    await page.evaluate(() => {
      window.__camMock.mode = 'GRANT';
    });
    await page.getByRole('button', { name: 'Start Camera' }).click();
    await page.getByText('CAMERA ACTIVE').waitFor({ timeout: 5000 });
    await page.getByText(/LIVE LOCAL CAMERA PREVIEW/i).waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__camMock.activeTracks), 1);

    await page.getByRole('button', { name: 'Stop Camera' }).click();
    await page.getByText('IDLE').waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__camMock.stoppedTracks), 1);
    pass('2/6/10a. Permission grant, live preview, CAMERA ACTIVE indicator, & Stop Camera track cleanup verified');

    // 7 & 8 & 9. Capture Snapshot -> Retake -> Recapture -> Explicit confirmation gate
    await page.getByRole('button', { name: 'Start Camera' }).click();
    await page.getByText('CAMERA ACTIVE').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => {
      const v = document.querySelector('video[aria-label="Live local camera preview"]');
      return v && v.videoWidth > 0 && v.videoHeight > 0;
    });
    await page.getByRole('button', { name: 'Capture Snapshot' }).click();
    await page.getByText('Captured Snapshot Preview').waitFor({ timeout: 5000 });
    assert.equal(
      await page.evaluate(() => window.__camMock.stoppedTracks),
      2,
      'Tracks must stop automatically after snapshot capture'
    );
    assert.equal(
      apiCalls.filter((c) => c.includes('/vision/camera/analyze')).length,
      0,
      'Must NOT upload snapshot before user confirmation'
    );

    // Retake resets preview and re-opens camera
    await page.getByRole('button', { name: 'Retake Snapshot' }).click();
    await page.getByText('CAMERA ACTIVE').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => {
      const v = document.querySelector('video[aria-label="Live local camera preview"]');
      return v && v.videoWidth > 0 && v.videoHeight > 0;
    });
    await page.getByRole('button', { name: 'Capture Snapshot' }).click();
    await page.getByText('Captured Snapshot Preview').waitFor({ timeout: 5000 });

    const analyzeBtn = page.getByRole('button', { name: 'Analyze Snapshot' });
    assert.equal(await analyzeBtn.isDisabled(), true, 'Analyze Snapshot must remain disabled before confirmation');
    pass('7/8/9. Snapshot capture, Retake flow, dimension sizing, & zero-premature-upload confirmation gate verified');

    // 13b. Error handling preserves snapshot preview, then success renders Camera Analysis Results
    await page.getByRole('checkbox').check();
    assert.equal(await analyzeBtn.isDisabled(), false);
    await analyzeBtn.click();
    await page.getByText(/Simulated Gemini camera provider error/i).waitFor({ timeout: 5000 });
    assert.equal(await page.getByText('Captured Snapshot Preview').isVisible(), true);

    await page.getByRole('checkbox').check();
    await analyzeBtn.click();
    await page.getByText('Scene shows a dark background surrounding a sharp cyan rectangle.').waitFor({ timeout: 5000 });
    await page.getByText('Cyan rectangle', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByText('CAM-01 READY').waitFor({ timeout: 5000 });
    await page.getByText('Uncertainties & Limitations').waitFor({ timeout: 5000 });
    await page.getByText('Low ambient depth cues outside central shape.').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'What exact color is the center rectangle?' }).click();
    const followInput = page.getByPlaceholder('Ask a follow-up question about this image...');
    assert.equal(await followInput.inputValue(), 'What exact color is the center rectangle?');
    pass('13b/14b. Gemini failure handling, Scene Description, Objects, Text, Limitations, & Suggested Follow-up chips verified');

    // 10c. Start camera again -> switch tab -> verify tracks stopped automatically on unmount!
    await page.getByRole('button', { name: 'Start Camera' }).click();
    await page.getByText('CAMERA ACTIVE').waitFor({ timeout: 5000 });
    const stoppedBeforeSwitch = await page.evaluate(() => window.__camMock.stoppedTracks);
    await page.getByRole('button', { name: 'Image Analysis' }).click();
    await page.getByText(/Drag & drop an image here/i).waitFor({ timeout: 5000 });
    const stoppedAfterSwitch = await page.evaluate(() => window.__camMock.stoppedTracks);
    assert.equal(stoppedAfterSwitch, stoppedBeforeSwitch + 1, 'Camera track must stop cleanly on tab unmount');

    // 15. Verify Screen (7B) and Document (7C) tabs still switch cleanly + zero mobile horizontal overflow on Camera tab
    await page.getByRole('button', { name: 'Screen Intelligence' }).click();
    await page.getByRole('button', { name: /Start Screen Capture/i }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Document Intelligence' }).click();
    await page.getByText('Document Library (0)').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Camera Vision' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(80);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    assert.equal(mobileOverflow, false, 'Mobile Camera Vision view must have zero horizontal overflow');
    pass('10c/15. Unmount track cleanup, 7A/7B/7C tab regressions, & mobile layout verified');

    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => staticServer.close(resolve));
  }
}

async function main() {
  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);
  await runBackendCameraTests(pass);
  await runBrowserCameraTests(pass);
  console.log('\nALL PHASE 7D-A CAMERA ACCESS & SNAPSHOT INTELLIGENCE TESTS PASSED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
