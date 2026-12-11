import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { isSpeechRecognitionSupported, parseCameraVoiceCommand } from '../client/src/services/voiceService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5077;
const APP_URL = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(__dirname, '../client/dist');

function verifyParser(pass) {
  const cases = [
    ['Jarvis, start camera monitoring.', 'START_MONITORING'],
    ['J.A.R.V.I.S., start camera monitoring', 'START_MONITORING'],
    ['Hey Jarvis, stop camera monitoring.', 'STOP_MONITORING'],
    ['Jarvis, pause monitoring.', 'PAUSE_MONITORING'],
    ['resume monitoring', 'RESUME_MONITORING'],
    ["Jarvis, what's happening around me?", 'ASK_SCENE'],
  ];
  for (const [phrase, action] of cases) assert.equal(parseCameraVoiceCommand(phrase)?.action, action, phrase);
  for (const phrase of ['start the camera maybe', 'turn on the lights', 'I think we should monitor this']) {
    assert.equal(parseCameraVoiceCommand(phrase), null, phrase);
  }
  assert.equal(isSpeechRecognitionSupported(), false, 'Speech recognition feature detection must safely handle a non-browser runtime');
  const previousWindow = globalThis.window;
  globalThis.window = { webkitSpeechRecognition: function FakeSpeechRecognition() {} };
  assert.equal(isSpeechRecognitionSupported(), true, 'WebKit-prefixed speech recognition must be detected');
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
  pass('Voice parser recognizes explicit supported commands and rejects ambiguous speech');
}

async function launchBrowser() {
  for (const options of [{ headless: true }, { headless: true, channel: 'msedge' }, { headless: true, channel: 'chrome' }]) {
    try { return await chromium.launch(options); } catch { /* try available browsers */ }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

async function runUi(pass) {
  await fs.access(path.join(DIST, 'index.html'));
  const app = express();
  app.use(express.static(DIST));
  app.use((_req, res) => res.sendFile(path.join(DIST, 'index.html')));
  const server = await new Promise((resolve) => {
    const instance = app.listen(PORT, '127.0.0.1', () => resolve(instance));
  });
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    await context.addInitScript(() => {
      window.__voiceVision = { micStarts: 0, cameraCalls: 0, chatCalls: 0, questionCalls: 0, stoppedTracks: 0, mode: 'grant', micMode: 'grant' };
      class FakeRecognition {
        start() {
          window.__voiceVision.micStarts += 1;
          window.__fakeRecognition = this;
          if (window.__voiceVision.micMode === 'deny') { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); return; }
          this.onstart?.();
        }
        abort() { this.onend?.(); }
        emit(text) {
          const result = [{ transcript: text }]; result.isFinal = true;
          this.onresult?.({ results: [result] }); this.onend?.();
        }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: async () => {
          window.__voiceVision.cameraCalls += 1;
          if (window.__voiceVision.mode === 'deny') {
            const error = new DOMException('Permission denied', 'NotAllowedError');
            throw error;
          }
          const createStream = () => {
            const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
            const canvasContext = canvas.getContext('2d');
            const paintFrame = () => { canvasContext.fillStyle = '#223344'; canvasContext.fillRect(0, 0, 320, 240); requestAnimationFrame(paintFrame); };
            requestAnimationFrame(paintFrame);
            const stream = canvas.captureStream(5);
            for (const track of stream.getTracks()) {
              const originalStop = track.stop.bind(track);
              track.stop = () => { if (!track.__stopped) { track.__stopped = true; window.__voiceVision.stoppedTracks += 1; } return originalStop(); };
            }
            return stream;
          };
          if (window.__voiceVision.mode === 'pending') {
            return new Promise((resolve) => { window.__voiceVision.resolveCamera = () => resolve(createStream()); });
          }
          return createStream();
        },
      }});
    });

    const page = await context.newPage();
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const cors = { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (pathname === '/auth/me') return json(200, { user: { id: 'voice-test', name: 'Test', email: 'test@example.invalid' } });
      if (pathname === '/vision/history') return json(200, { history: [] });
      if (pathname === '/vision/camera/monitor/frame') { await page.evaluate(() => { window.__voiceVision.frameCalls = (window.__voiceVision.frameCalls || 0) + 1; }); return json(200, { success: true, observation: { timestamp: new Date().toISOString(), status: 'COMPLETED', summary: 'Desk scene', description: 'Desk scene', objects: ['Desk'], limitations: [] } }); }
      if (pathname === '/vision/camera/question') { await page.evaluate(() => { window.__voiceVision.questionCalls += 1; }); return json(200, { answer: 'A desk is visible.', hasRecentObservation: true, isStale: false }); }
      if (pathname === '/chat/message' && req.method() === 'POST') { await page.evaluate(() => { window.__voiceVision.chatCalls += 1; }); return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream' }, body: 'event: done\ndata: {}\n\n' }); }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 0, 'Page load must not request camera');
    assert.equal(await page.evaluate(() => window.__voiceVision.micStarts), 0, 'Page load must not start microphone');
    await page.getByRole('button', { name: 'Start voice listening' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis, start camera monitoring.'));
    await page.getByRole('button', { name: 'Confirm & Start Monitoring' }).waitFor();
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 0, 'Voice intent alone must not request camera');
    assert.equal(await page.evaluate(() => window.__voiceVision.chatCalls), 0, 'Camera intent must not reach chat');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText(/Camera activation cancelled/).waitFor();
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 0);
    pass('No automatic mic/camera activation; camera start requires visible confirmation; cancel is safe; command bypasses chat');

    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis start camera monitoring'));
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis start camera monitoring'));
    assert.equal(await page.getByRole('alertdialog', { name: 'Camera monitoring confirmation' }).count(), 1, 'Repeated start speech must not create duplicate confirmations');
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 0, 'Repeated start speech must not request camera before confirmation');
    await page.getByRole('button', { name: 'Confirm & Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor({ timeout: 6000 });
    await page.getByText('Desk scene', { exact: true }).first().waitFor({ timeout: 6000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 1);
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis, pause monitoring'));
    await page.getByText('PAUSED', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis, resume monitoring'));
    await page.getByText('MONITORING ACTIVE').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis, what is happening around me?'));
    await page.getByText('A desk is visible.').first().waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.questionCalls), 1, 'An active observation should use the existing scene question API once');
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 1, 'A scene question must not restart camera monitoring');
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('Jarvis, stop camera monitoring'));
    await page.getByText('STOPPED', { exact: true }).waitFor({ timeout: 5000 });
    assert.ok(await page.evaluate(() => window.__voiceVision.stoppedTracks >= 1));
    pass('Voice pause/resume/scene-question/stop synchronize with camera UI and reuse the existing scene-question API');

    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => { window.__voiceVision.mode = 'deny'; window.__fakeRecognition.emit('start camera monitoring'); });
    await page.getByRole('button', { name: 'Confirm & Start Monitoring' }).click();
    await page.getByText(/permission was denied/i).waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 2);
    assert.equal(await page.evaluate(() => window.__voiceVision.chatCalls), 0);
    pass('Camera permission rejection is reported and does not activate monitoring');

    await page.evaluate(() => { window.__voiceVision.micMode = 'deny'; });
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.getByRole('alert').getByText(/Microphone permission was denied/).waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.cameraCalls), 2, 'Mic denial must not trigger camera permission');
    pass('Microphone permission denial is reported without any camera request');

    await page.evaluate(() => { window.__voiceVision.mode = 'pending'; window.__voiceVision.micMode = 'grant'; window.__voiceVision.framesBeforeCancel = window.__voiceVision.frameCalls || 0; });
    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeRecognition.emit('begin camera monitoring'));
    await page.getByRole('button', { name: 'Confirm & Start Monitoring' }).click();
    await page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Cancel Camera Request' }).click();
    await page.evaluate(() => window.__voiceVision.resolveCamera());
    await page.waitForFunction(() => window.__voiceVision.stoppedTracks >= 2, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.frameCalls || 0), await page.evaluate(() => window.__voiceVision.framesBeforeCancel), 'Cancelled late stream must never be sampled');
    pass('Stop during pending camera permission releases every late track and starts no frame sampling');

    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.evaluate(() => { window.__voiceVision.mode = 'pending'; window.__voiceVision.framesBeforeUnmount = window.__voiceVision.frameCalls || 0; });
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByRole('button', { name: 'Cancel Camera Request' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Single Snapshot' }).click();
    await page.evaluate(() => window.__voiceVision.resolveCamera());
    await page.waitForFunction(() => window.__voiceVision.stoppedTracks >= 3, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__voiceVision.frameCalls || 0), await page.evaluate(() => window.__voiceVision.framesBeforeUnmount), 'Unmounted late stream must never be sampled');
    pass('Unmount during pending camera permission releases every late track and starts no frame sampling');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const pass = (message) => console.log(`PASS: ${message}`);
  verifyParser(pass);
  await runUi(pass);
  console.log('\nALL PHASE 7E-A TESTS PASSED.');
}

main().catch((error) => { console.error('FAIL:', error); process.exit(1); });
