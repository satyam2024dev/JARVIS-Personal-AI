import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import {
  CAMERA_VOICE_ALERT_QUEUE_LIMIT,
  createVisualVoiceAlert,
  createWatchVoiceAlert,
  enqueueCameraVoiceAlert,
} from '../client/src/utils/cameraVoiceAlerts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5079;
const APP_URL = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(__dirname, '../client/dist');

function verifyAlertPolicy(pass) {
  const time = new Date().toISOString();
  const event = (overrides = {}) => ({
    eventId: 'OBJECT_LEFT:cup@2', eventType: 'OBJECT_LEFT', targetObject: 'Cup',
    description: 'Previously observed object "Cup" is no longer visible.',
    confidence: 'HIGH', firstObservedAt: time, lastObservedAt: time, limitations: [],
    ...overrides,
  });
  assert.equal(createVisualVoiceAlert(event({ isContinuing: true }), { latestObservationTimestamp: time }), null,
    'Persistent events must not produce another announcement');
  assert.equal(createVisualVoiceAlert(event({ confidence: 'LOW' }), { latestObservationTimestamp: time }), null,
    'Low confidence events must not be spoken');
  assert.equal(createVisualVoiceAlert(event({ limitations: ['Observation is stale'] }), { latestObservationTimestamp: time }), null,
    'Stale evidence must not be spoken');
  const newEvent = createVisualVoiceAlert(event(), { latestObservationTimestamp: time });
  assert.equal(newEvent.priority, 'HIGH');
  assert.match(newEvent.text, /Cup/);
  assert.equal(createVisualVoiceAlert(event(), { latestObservationTimestamp: new Date(0).toISOString() }), null,
    'An event unrelated to the latest observation must not be announced');

  const watch = createWatchVoiceAlert({
    id: 'alert-1', conditionId: 'condition-1', eventId: 'event-1', eventType: 'OBJECT_ENTERED',
    conditionLabel: 'Watch parcel', message: 'New Parcel was observed.', confidence: 'MEDIUM',
    timestamp: time, cooldownMs: 30000,
  });
  assert.equal(watch.priority, 'MEDIUM');
  assert.match(watch.text, /Possible watch alert/);
  assert.equal(createWatchVoiceAlert({ id: 'x', eventId: 'e', eventType: 'OBJECT_ENTERED', confidence: 'LOW', message: 'x' }), null);
  const textWatch = createWatchVoiceAlert({
    id: 'alert-text', conditionId: 'c', eventId: 'e2', eventType: 'TEXT_CHANGED', conditionLabel: 'Text',
    message: 'Text now says PRIVATE ACCESS CODE 1234', confidence: 'HIGH',
  });
  assert.doesNotMatch(textWatch.text, /PRIVATE ACCESS CODE|1234/,
    'Spoken alerts must not repeat readable text that may contain sensitive content');

  const alert = (id, priority, queuedAt = 1) => ({ id, dedupeKey: id, priority, queuedAt, text: id });
  let queueResult = enqueueCameraVoiceAlert([], alert('low', 'LOW'));
  queueResult = enqueueCameraVoiceAlert(queueResult.queue, alert('medium', 'MEDIUM'));
  queueResult = enqueueCameraVoiceAlert(queueResult.queue, alert('high', 'HIGH'));
  assert.deepEqual(queueResult.queue.map((item) => item.priority), ['HIGH', 'MEDIUM', 'LOW'],
    'Queue orders higher priority first while preserving equal priority arrival order');
  assert.equal(enqueueCameraVoiceAlert(queueResult.queue, alert('high', 'HIGH')).accepted, false,
    'Duplicate alert keys must be rejected');
  let bounded = [];
  for (let index = 0; index < CAMERA_VOICE_ALERT_QUEUE_LIMIT + 1; index += 1) {
    bounded = enqueueCameraVoiceAlert(bounded, alert(`queued-${index}`, 'LOW', index)).queue;
  }
  assert.equal(bounded.length, CAMERA_VOICE_ALERT_QUEUE_LIMIT);
  const replacement = enqueueCameraVoiceAlert(bounded, alert('urgent', 'HIGH', 99));
  assert.equal(replacement.queue.length, CAMERA_VOICE_ALERT_QUEUE_LIMIT);
  assert.equal(replacement.queue[0].id, 'urgent');
  assert.equal(replacement.dropped.length, 1);
  pass('Evidence confidence, stale/persistent suppression, watch alerts, priority ordering, deduplication, and bounded queue policy');
}

async function launchBrowser() {
  for (const options of [{ headless: true }, { headless: true, channel: 'msedge' }, { headless: true, channel: 'chrome' }]) {
    try { return await chromium.launch(options); } catch { /* try installed browsers */ }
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
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(() => {
      window.__spokenAlerts = { calls: [], cancelCount: 0, frameCalls: 0, speechMode: 'success', hold: false };
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = { maxObservations: 8, maxSessionDurationMs: 180000, staleThresholdMs: 60000 };
      class FakeUtterance { constructor(text) { this.text = text; } }
      window.SpeechSynthesisUtterance = FakeUtterance;
      window.__spokenAlerts.finishHeldSpeech = () => {
        window.speechSynthesis.speaking = false;
        window.__activeUtterance?.onend?.();
      };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        speaking: false, pending: false, paused: false, getVoices: () => [], resume() {},
        cancel() {
          window.__spokenAlerts.cancelCount += 1;
          this.speaking = false;
          window.__activeUtterance?.onerror?.({ error: 'canceled' });
        },
        speak(utterance) {
          window.__spokenAlerts.calls.push(utterance.text);
          window.__activeUtterance = utterance;
          this.speaking = true;
          setTimeout(() => {
            utterance.onstart?.();
            if (window.__spokenAlerts.hold) return;
            this.speaking = false;
            if (window.__spokenAlerts.speechMode === 'fail') utterance.onerror?.({ error: 'audio-busy' });
            else utterance.onend?.();
          }, 0);
        },
      }});
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        async getUserMedia() {
          const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
          const ctx = canvas.getContext('2d'); ctx.fillStyle = '#17324a'; ctx.fillRect(0, 0, 320, 240);
          return canvas.captureStream(5);
        },
      }});
    });
    const page = await context.newPage();
    let frameIndex = 0;
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname.replace(/^\/api/, '');
      const cors = { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (pathname === '/auth/me') return json(200, { user: { id: 'alerts-test', name: 'Alerts', email: 'alerts@example.invalid' } });
      if (pathname === '/vision/history') return json(200, { history: [] });
      if (pathname === '/vision/camera/monitor/frame') {
        frameIndex += 1;
        await page.evaluate(() => { window.__spokenAlerts.frameCalls += 1; });
        const timestamp = new Date().toISOString();
        if (frameIndex < 2) return json(200, { success: true, observation: { timestamp, status: 'COMPLETED', summary: 'A desk is visible.', description: 'A desk is visible.', objects: ['Desk'], limitations: [] }, events: [], triggeredAlerts: [] });
        const form = await req.postDataBuffer();
        const text = form?.toString('latin1') || '';
        const match = text.match(/name="watchConditions"\r\n\r\n([\s\S]*?)\r\n/);
        const conditions = match ? JSON.parse(match[1]) : [];
        const condition = conditions[0];
        const event = {
          eventId: 'OBJECT_ENTERED:parcel@2', eventType: 'OBJECT_ENTERED', targetObject: 'Parcel',
          description: 'New object "Parcel" observed entering the visible scene.',
          firstObservedAt: timestamp, lastObservedAt: timestamp, confidence: 'HIGH', limitations: [], isContinuing: false,
        };
        const continuing = { ...event, isContinuing: true, lastObservedAt: timestamp };
        const triggeredAlerts = frameIndex === 2 && condition ? [{
          id: 'alert-parcel', conditionId: condition.id, eventId: event.eventId,
          eventType: event.eventType, conditionLabel: condition.label, message: event.description,
          confidence: 'HIGH', timestamp,
        }] : [];
        const events = frameIndex === 2 ? [event] : frameIndex === 3 ? [continuing] : [{
          ...event, eventId: `OBJECT_LEFT:cup@${frameIndex}`, eventType: 'OBJECT_LEFT', targetObject: 'Cup',
          description: 'Previously observed object "Cup" is no longer visible in the sampled frame.',
          firstObservedAt: timestamp, lastObservedAt: timestamp, isContinuing: false,
        }];
        return json(200, { success: true, observation: { timestamp, status: 'COMPLETED', summary: 'A desk and parcel are visible.', description: 'A desk and parcel are visible.', objects: ['Desk', 'Parcel'], limitations: [] }, events, triggeredAlerts });
      }
      if (pathname === '/vision/camera/question') {
        await new Promise((resolve) => setTimeout(resolve, 6500));
        return json(200, { success: true, hasRecentObservation: true, isStale: false, answer: 'The current observation shows a desk and parcel.' });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    await page.goto(`${APP_URL}/vision?tab=camera&monitor=true`, { waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => window.__spokenAlerts.frameCalls), 0, 'Opening Vision must not sample a camera');
    await page.getByRole('button', { name: 'Enable voice alerts' }).click();
    assert.equal(await page.evaluate(() => window.__spokenAlerts.calls.length), 0, 'Enabling alerts alone must not activate speech');
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor();
    // Add a watch condition before the next sampled frame to exercise alert-specific speech.
    await page.getByLabel('Watch rule label').fill('Parcel watch');
    await page.getByLabel('Watch target keyword').fill('Parcel');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.waitForFunction(() => window.__spokenAlerts.calls.length >= 1, null, { timeout: 12000 });
    const spokenInitial = await page.evaluate(() => [...window.__spokenAlerts.calls]);
    assert.equal(spokenInitial.filter((text) => text.startsWith('Watch alert:')).length, 1,
      'A matching user watch alert should be spoken once');
    assert.equal(spokenInitial.filter((text) => text.startsWith('Visual event observed:')).length, 0,
      'A watch alert should not also announce the same event as a generic visual alert');
    await page.getByText('Announcement history').waitFor();
    await page.getByText(/SPOKEN/).first().waitFor();
    pass('New matching watch event is announced once and shown in the dashboard history');

    await page.waitForFunction(() => window.__spokenAlerts.frameCalls >= 3, null, { timeout: 12000 });
    assert.equal(await page.evaluate(() => window.__spokenAlerts.calls.length), 1,
      'Persistent events in later samples must not be repeated');
    await page.getByRole('button', { name: 'Mute alerts' }).click();
    await page.waitForFunction(() => window.__spokenAlerts.frameCalls >= 4, null, { timeout: 12000 });
    assert.equal(await page.evaluate(() => window.__spokenAlerts.calls.length), 1, 'Muted alerts must not be spoken');
    await page.getByRole('button', { name: 'Unmute alerts' }).click();
    pass('Persistent event deduplication and mute/unmute are respected');

    await page.evaluate(() => { window.__spokenAlerts.hold = true; });
    await page.waitForFunction(() => window.__spokenAlerts.calls.length >= 2, null, { timeout: 12000 });
    await page.getByRole('button', { name: 'Pause Monitoring' }).click();
    await page.getByText('PAUSED', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => window.__spokenAlerts.cancelCount >= 1), 'Pause should stop an active spoken alert');
    await page.getByText(/CANCELLED/).first().waitFor();
    pass('Pause cancels active speech and records cancellation; monitoring controls do not activate audio automatically');

    await page.getByLabel('Ask camera scene question').fill('Describe the current scene');
    await page.getByRole('button', { name: 'Ask Scene' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')]
      .some((button) => button.textContent.includes('Ask Scene') && button.disabled));
    await page.getByRole('button', { name: 'Resume Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor();
    await page.waitForFunction(() => window.__spokenAlerts.frameCalls >= 6, null, { timeout: 12000 });
    assert.equal(await page.evaluate(() => window.__spokenAlerts.calls.length), 2,
      'A visual event observed during scene Q&A must wait without interrupting the Q&A');
    await page.getByText('The current observation shows a desk and parcel.').waitFor({ timeout: 10000 });
    await page.waitForFunction(() => window.__spokenAlerts.calls.length >= 3, null, { timeout: 5000 });
    pass('Visual event speech waits until scene Q&A finishes and does not interrupt it');

    await page.evaluate(() => {
      window.__spokenAlerts.finishHeldSpeech();
      window.__spokenAlerts.hold = false;
      window.__spokenAlerts.speechMode = 'fail';
    });
    await page.waitForFunction(() => window.__spokenAlerts.calls.length >= 4, null, { timeout: 12000 });
    await page.getByText(/Speech playback failed/).waitFor({ timeout: 5000 });
    await page.getByText(/FAILED/).first().waitFor();
    await page.getByRole('button', { name: 'Disable voice alerts' }).click();
    assert.equal(await page.evaluate(() => window.__spokenAlerts.calls.length), 4);
    await page.getByRole('button', { name: 'Stop Monitoring' }).click();
    await page.getByText('STOPPED', { exact: true }).waitFor();
    pass('Speech synthesis failure is reported; disabling and stopping end further announcements');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const pass = (message) => console.log(`PASS: ${message}`);
  verifyAlertPolicy(pass);
  await runUi(pass);
  console.log('\nALL PHASE 7E-C TESTS PASSED.');
}

main().catch((error) => { console.error('FAIL:', error); process.exit(1); });
