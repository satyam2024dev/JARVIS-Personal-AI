import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { parseCameraVoiceCommand, parseCameraSceneFollowUp } from '../client/src/services/voiceService.js';
import {
  answerCameraSceneQuestion,
  classifyCameraQuestionError,
  sanitizeCameraQuestionObservations,
} from './services/visionService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5078;
const APP_URL = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(__dirname, '../client/dist');

function verifyParserAndContext(pass) {
  const examples = [
    ['Jarvis, what is happening around me?', 'what is happening around me'],
    ['What objects can you see?', 'what objects can you see'],
    ['Has anything changed?', 'has anything changed'],
    ['Describe the current scene.', 'describe the current scene'],
    ['What happened recently?', 'what happened recently'],
  ];
  for (const [phrase, question] of examples) {
    assert.deepEqual(parseCameraVoiceCommand(phrase), { action: 'ASK_SCENE', question });
  }
  assert.deepEqual(parseCameraSceneFollowUp('Is the mug still there?'), {
    action: 'ASK_SCENE', question: 'is the mug still there',
  });
  assert.equal(parseCameraSceneFollowUp('Who is in the room?'), null, 'Identity questions must not be routed to this feature');

  const bounded = sanitizeCameraQuestionObservations(Array.from({ length: 8 }, (_, index) => ({
    timestamp: 't'.repeat(100),
    description: `Scene ${index} ` + 'd'.repeat(700),
    objects: Array.from({ length: 30 }, () => 'o'.repeat(150)),
    persistentObjects: ['Desk'],
    newlyObservedObjects: ['Parcel'],
    disappearedObjects: ['Cup'],
    sceneChanges: 'c'.repeat(500),
    visibleText: 'v'.repeat(500),
    limitations: Array.from({ length: 12 }, () => 'l'.repeat(200)),
  })));
  assert.equal(bounded.length, 5);
  assert.equal(bounded[0].description.length, 600);
  assert.equal(bounded[0].objects.length, 20);
  assert.equal(bounded[0].objects[0].length, 120);
  assert.equal(bounded[0].disappearedObjects[0], 'Cup');
  assert.equal(bounded[0].sceneChanges.length, 400);
  assert.equal(bounded[0].visibleText.length, 400);
  assert.equal(bounded[0].limitations.length, 8);
  const timedOut = classifyCameraQuestionError(new Error('aborted'), { timedOut: true });
  assert.equal(timedOut.statusCode, 504);
  assert.equal(timedOut.code, 'GEMINI_TIMEOUT');
  const upstream = classifyCameraQuestionError(new Error('socket closed'));
  assert.equal(upstream.statusCode, 502);
  assert.equal(upstream.code, 'GEMINI_UPSTREAM_ERROR');

  return answerCameraSceneQuestion({ question: 'What is visible?', recentObservations: [] }).then((result) => {
    assert.equal(result.hasRecentObservation, false);
    assert.equal(result.isStale, true);
    pass('Parser recognizes supported scene questions/follow-ups; identity prompts are excluded; backend context is bounded; missing observations return honestly without Gemini');
  });
}

async function launchBrowser() {
  for (const options of [{ headless: true }, { headless: true, channel: 'msedge' }, { headless: true, channel: 'chrome' }]) {
    try { return await chromium.launch(options); } catch { /* try available browser binaries */ }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

async function runUi(pass) {
  await fs.access(path.join(DIST, 'index.html'));
  const staticApp = express();
  staticApp.use(express.static(DIST));
  staticApp.use((_req, res) => res.sendFile(path.join(DIST, 'index.html')));
  const server = await new Promise((resolve) => {
    const instance = staticApp.listen(PORT, '127.0.0.1', () => resolve(instance));
  });
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    await context.addInitScript(() => {
      window.__sceneQa = { cameraCalls: 0, frameCalls: 0, questionCalls: 0, speech: [], speechMode: 'success', questionMode: 'success' };
      window.__JARVIS_CAMERA_MONITOR_CONFIG__ = { maxObservations: 4, maxSessionDurationMs: 120000, staleThresholdMs: 60000 };
      class FakeRecognition {
        start() { window.__fakeCameraRecognition = this; this.onstart?.(); }
        abort() { this.onend?.(); }
        emit(transcript) {
          const result = [{ transcript }]; result.isFinal = true;
          this.onresult?.({ results: [result] }); this.onend?.();
        }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
      class FakeUtterance { constructor(text) { this.text = text; } }
      window.SpeechSynthesisUtterance = FakeUtterance;
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        paused: false, speaking: false, pending: false,
        getVoices: () => [], cancel() {}, resume() {},
        speak(utterance) {
          window.__sceneQa.speech.push(utterance.text);
          setTimeout(() => {
            if (window.__sceneQa.speechMode === 'fail') utterance.onerror?.({ error: 'audio-busy' });
            else { utterance.onstart?.(); utterance.onend?.(); }
          }, 0);
        },
      }});
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: async () => {
          window.__sceneQa.cameraCalls += 1;
          const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
          const ctx = canvas.getContext('2d'); ctx.fillStyle = '#19324a'; ctx.fillRect(0, 0, 1280, 720);
          ctx.fillStyle = '#25c7d9'; ctx.fillRect(100, 100, 300, 220);
          const stream = canvas.captureStream(15);
          for (const track of stream.getTracks()) {
            const stop = track.stop.bind(track);
            track.stop = () => { window.__sceneQa.stoppedTracks = (window.__sceneQa.stoppedTracks || 0) + 1; return stop(); };
          }
          return stream;
        },
      }});
    });

    const page = await context.newPage();
    const questionRequests = [];
    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname.replace(/^\/api/, '');
      const cors = { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (pathname === '/auth/me') return json(200, { user: { id: 'qa-user', name: 'QA Tester', email: 'qa@example.invalid' } });
      if (pathname === '/vision/history') return json(200, { history: [] });
      if (pathname === '/vision/camera/monitor/frame' && req.method() === 'POST') {
        await page.evaluate(() => { window.__sceneQa.frameCalls += 1; });
        return json(200, { success: true, observation: {
          timestamp: new Date().toISOString(), status: 'COMPLETED', summary: 'Desk and laptop scene',
          description: 'A desk with a laptop and a ceramic mug.', objects: ['Desk', 'Laptop', 'Ceramic mug'],
          persistentObjects: ['Desk', 'Laptop'], newlyObservedObjects: ['Ceramic mug'], disappearedObjects: ['Notebook'],
          sceneChanges: 'A ceramic mug appeared; the notebook is no longer visible.', visibleText: 'JARVIS QA', limitations: ['Single fixed view'],
        }});
      }
      if (pathname === '/vision/camera/question' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        questionRequests.push(body);
        await page.evaluate(() => { window.__sceneQa.questionCalls += 1; });
        const mode = await page.evaluate(() => window.__sceneQa.questionMode);
        if (mode === 'slow') await new Promise((resolve) => setTimeout(resolve, 900));
        if (mode === 'failure') return json(502, { success: false, code: 'GEMINI_UPSTREAM_ERROR', message: 'Gemini is temporarily unavailable.' });
        if (mode === 'timeout') return json(504, { success: false, code: 'GEMINI_TIMEOUT', message: 'Gemini AI request timed out. Please try again.' });
        const answer = mode === 'slow'
          ? 'Slow scene answer delivered.'
          : body.question.includes('changed') || body.question.includes('happened')
          ? 'A ceramic mug appeared and the notebook disappeared in the recent observations.'
          : body.question.includes('mug')
            ? 'The latest observation includes a ceramic mug on the desk.'
            : 'A desk, laptop, and ceramic mug are visible.';
        return json(200, { success: true, hasRecentObservation: true, isStale: mode === 'stale', confidence: mode === 'stale' ? 'MEDIUM' : 'HIGH', answer });
      }
      return json(200, { history: [], conversations: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    await page.goto(`${APP_URL}/vision?tab=camera&monitor=true`, { waitUntil: 'networkidle' });
    await page.getByText('Controlled Scene Monitoring').waitFor();
    assert.equal(await page.evaluate(() => window.__sceneQa.cameraCalls), 0, 'Opening Vision must not request camera');
    assert.equal(await page.evaluate(() => window.__sceneQa.speech.length), 0, 'Opening Vision must not activate speech recognition or synthesis');

    await page.getByRole('button', { name: 'Listen for camera commands' }).click();
    await page.evaluate(() => window.__fakeCameraRecognition.emit('What is happening around me?'));
    await page.getByText('NO RECENT FRAME').waitFor();
    await page.getByText(/I did not capture a frame for this question/).first().waitFor();
    assert.equal(await page.evaluate(() => window.__sceneQa.cameraCalls), 0, 'Question with no observations must not start camera');
    assert.equal(await page.evaluate(() => window.__sceneQa.questionCalls), 0, 'Question with no observations must not call the question API');
    assert.ok((await page.evaluate(() => window.__sceneQa.speech[0])).includes('No analyzed observations'));
    pass('Voice question with missing observations is displayed and spoken honestly without camera or Gemini activation');

    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText('MONITORING ACTIVE').waitFor();
    await page.getByText('Obs: 1/4').waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'Pause Monitoring' }).click();
    const frameCountBeforeQuestions = await page.evaluate(() => window.__sceneQa.frameCalls);
    const speakQuestion = async (transcript) => {
      await page.getByRole('button', { name: 'Listen for camera commands' }).click();
      await page.evaluate((text) => window.__fakeCameraRecognition.emit(text), transcript);
    };

    await speakQuestion('What objects can you see?');
    await page.waitForFunction(() => window.__sceneQa.questionCalls === 1, null, { timeout: 5000 });
    await page.getByText('A desk, laptop, and ceramic mug are visible.').first().waitFor();
    assert.equal(questionRequests.length, 1);
    assert.equal(questionRequests[0].question, 'what objects can you see');
    assert.ok((await page.evaluate(() => window.__sceneQa.speech)).some((text) => text.includes('A desk, laptop')));
    assert.equal(await page.evaluate(() => window.__sceneQa.frameCalls), frameCountBeforeQuestions, 'A question must not capture another frame');
    pass('Object question uses existing observations once, appears in Vision, and speaks its answer');

    await speakQuestion('Has anything changed?');
    await page.getByText(/ceramic mug appeared and the notebook disappeared/).first().waitFor();
    assert.equal(questionRequests.length, 2);
    assert.ok(questionRequests[1].recentObservations.length <= 5);
    assert.deepEqual(questionRequests[1].recentObservations[0].disappearedObjects, ['Notebook']);
    assert.match(questionRequests[1].recentObservations[0].sceneChanges, /notebook is no longer visible/);

    await speakQuestion('Is the mug still there?');
    await page.getByText('The latest observation includes a ceramic mug on the desk.').first().waitFor();
    assert.equal(questionRequests.length, 3, 'Follow-up must call the scene API exactly once');
    assert.equal(questionRequests[2].recentObservations.length, 1, 'Follow-up uses bounded existing context');
    assert.equal(await page.evaluate(() => window.__sceneQa.frameCalls), frameCountBeforeQuestions);
    pass('Scene-change and follow-up questions receive bounded persistent/new/disappeared context without recapture');

    await page.evaluate(() => { window.__sceneQa.questionMode = 'stale'; });
    await speakQuestion('What happened recently?');
    await page.getByText(/based on a stale observation and may no longer reflect the current scene/i).first().waitFor();
    assert.equal(questionRequests.length, 4);
    assert.ok((await page.evaluate(() => window.__sceneQa.speech)).some((text) => text.includes('based on a stale observation')));
    pass('Stale answers are visibly labeled and the spoken answer includes a freshness caveat');

    await page.evaluate(() => { window.__sceneQa.questionMode = 'slow'; });
    await speakQuestion('What objects can you see?');
    await page.waitForFunction(() => window.__sceneQa.questionCalls === 5, null, { timeout: 5000 });
    await speakQuestion('Has anything changed?');
    await page.getByText(/already being answered/i).waitFor();
    await page.waitForFunction(() => window.__sceneQa.questionCalls === 5, null, { timeout: 3000 });
    assert.equal(questionRequests.length, 5, 'Concurrent follow-up must not cause a second API/Gemini request');
    await page.getByText('Slow scene answer delivered.').first().waitFor({ timeout: 5000 });
    pass('Concurrent voice questions are single-flight; a second question does not issue another Gemini request');

    await page.evaluate(() => { window.__sceneQa.questionMode = 'failure'; });
    await speakQuestion('Describe the current scene.');
    await page.waitForFunction(() => window.__sceneQa.questionCalls === 6, null, { timeout: 5000 });
    await page.getByText('Gemini is temporarily unavailable.').first().waitFor();
    assert.ok((await page.evaluate(() => window.__sceneQa.speech)).some((text) => text.includes('Gemini is temporarily unavailable')));
    await page.evaluate(() => { window.__sceneQa.questionMode = 'timeout'; });
    await speakQuestion('What objects can you see?');
    await page.getByText(/request timed out/i).first().waitFor();
    assert.ok((await page.evaluate(() => window.__sceneQa.speech)).some((text) => text.includes('request timed out')));
    pass('Gemini failure and timeout messages remain visible and are passed through the existing TTS error-safe path');

    await page.evaluate(() => { window.__sceneQa.questionMode = 'success'; window.__sceneQa.speechMode = 'fail'; });
    await speakQuestion('What happened recently?');
    await page.getByText(/ceramic mug appeared and the notebook disappeared/).last().waitFor();
    await page.getByRole('alert').getByText(/Unable to play spoken audio/).waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__sceneQa.cameraCalls), 1, 'Q&A must not request camera after session start');
    pass('Speech synthesis failure is reported while the visual answer remains available');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const pass = (message) => console.log(`PASS: ${message}`);
  await verifyParserAndContext(pass);
  await runUi(pass);
  console.log('\nALL PHASE 7E-B TESTS PASSED.');
}

main().catch((error) => { console.error('FAIL:', error); process.exit(1); });
