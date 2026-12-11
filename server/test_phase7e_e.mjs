import 'dotenv/config';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import path from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { connectDB } from './config/db.js';
import { isGeminiConfigured } from './config/gemini.js';
import Conversation from './models/Conversation.js';
import DocumentRecord from './models/DocumentRecord.js';
import User from './models/User.js';
import VisionHistory from './models/VisionHistory.js';
import chatRoutes from './routes/chatRoutes.js';
import {
  applyClearContextToState,
  CAMERA_CONTEXT_EXPIRED_MS,
  classifyChatIntentMode,
  MultimodalContextError,
  resolveChatMultimodalContext,
  VISUAL_CONTEXT_TTL_MS,
} from './services/multimodalContextService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5082;
const APP_URL = `http://127.0.0.1:${PORT}`;
const DIST = path.resolve(__dirname, '../client/dist');

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xff, 0xff, 0x3f,
  0x00, 0x05, 0xfe, 0x02, 0xfe, 0xdc, 0xcc, 0x59,
  0xe7, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function launchBrowser() {
  for (const options of [
    { headless: true },
    { headless: true, channel: 'msedge' },
    { headless: true, channel: 'chrome' },
  ]) {
    try {
      return await chromium.launch(options);
    } catch {
      // Try next installed channel
    }
  }
  throw new Error('No Chromium, Edge, or Chrome binary available for Playwright.');
}

async function runContinuityUnitTests(pass) {
  const now = Date.now();
  const ownerId = new mongoose.Types.ObjectId();
  const otherUserId = new mongoose.Types.ObjectId();
  const docId = new mongoose.Types.ObjectId();
  const visId = new mongoose.Types.ObjectId();

  // 1. Intent mode switching
  const docOnlyCtx = {
    activeMode: 'DOCUMENT',
    document: { documentId: docId.toString(), label: 'architecture.pdf' },
  };
  assert.equal(classifyChatIntentMode({ message: 'What is on page 2?', activeContext: docOnlyCtx }), 'DOCUMENT');
  assert.equal(classifyChatIntentMode({ message: 'Explain that section in more detail', activeContext: docOnlyCtx }), 'DOCUMENT');
  assert.equal(classifyChatIntentMode({ message: 'What is the weather in Delhi?', activeContext: docOnlyCtx }), 'GENERAL');

  const multiCtx = {
    activeMode: 'DOCUMENT',
    document: { documentId: docId.toString(), label: 'architecture.pdf' },
    cameraSession: {
      monitorState: 'PAUSED',
      observations: [{ timestamp: new Date(now - 5000).toISOString(), description: 'Desk' }],
    },
  };
  assert.equal(classifyChatIntentMode({ message: 'What objects are visible on camera?', activeContext: multiCtx }), 'CAMERA');
  assert.equal(classifyChatIntentMode({ message: 'Summarize the PDF report', activeContext: multiCtx }), 'DOCUMENT');
  pass('Unit: Natural intent mode switching across GENERAL, DOCUMENT, and CAMERA verified');

  // 2. Context clearing helpers
  const clearedDocOnly = applyClearContextToState(multiCtx, 'DOCUMENT');
  assert.equal(clearedDocOnly.document, undefined);
  assert.ok(clearedDocOnly.cameraSession);
  assert.equal(clearedDocOnly.activeMode, 'GENERAL');

  const clearedAll = applyClearContextToState(multiCtx, 'ALL');
  assert.deepEqual(clearedAll, { activeMode: 'GENERAL' });
  pass('Unit: Selective and full context clearing verified');

  // 3. Follow-up retention, expiration, and cross-user isolation
  const origDocFind = DocumentRecord.findOne;
  const origVisFind = VisionHistory.findOne;
  DocumentRecord.findOne = async (filter) => {
    if (String(filter._id) === String(docId) && String(filter.user) === String(ownerId)) {
      return {
        _id: docId,
        user: ownerId,
        fileName: 'architecture.pdf',
        fileType: 'PDF',
        fileSizeBytes: 2048,
        pageCount: 2,
        processingStatus: 'READY',
        summary: { status: 'COMPLETED', shortSummary: 'Design overview and milestone dates.' },
        pages: [
          { pageNumber: 1, text: 'Architecture uses React and Express.' },
          { pageNumber: 2, text: 'Milestone review is scheduled on Monday 10 AM.' },
        ],
        sections: [{ heading: 'Milestones', pageNumber: 2, level: 1 }],
        tables: [],
      };
    }
    return null;
  };
  VisionHistory.findOne = (filter) => ({
    select: async () => {
      if (String(filter._id) === String(visId) && String(filter.user) === String(ownerId)) {
        return {
          _id: visId,
          user: ownerId,
          fileName: 'error_screen.png',
          sourceType: 'SCREEN',
          mimeType: 'image/png',
          fileSizeBytes: VALID_PNG_BYTES.length,
          imageHash: 'errhash',
          imageBase64: VALID_PNG_BYTES.toString('base64'),
          createdAt: new Date(now - 30000),
          prompt: 'Explain error',
          analysis: { category: 'UI_ERROR', summary: 'Null pointer in ChatInput', visibleText: 'TypeError' },
        };
      }
      return null;
    },
  });

  try {
    // Follow-up WITHOUT passing documentId again should auto-hydrate retained doc context
    const docFollowUp = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'When is the milestone review in the document?',
      existingActiveContext: docOnlyCtx,
      nowMs: now,
    });
    assert.equal(docFollowUp.intentMode, 'DOCUMENT');
    assert.equal(docFollowUp.hasMultimodalContext, true);
    assert.match(docFollowUp.contextSections[0], /Monday 10 AM/);

    // Clear on same turn suppresses carry-over
    const docClearedTurn = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'When is the milestone review?',
      existingActiveContext: docOnlyCtx,
      clearContext: 'DOCUMENT',
      nowMs: now,
    });
    assert.equal(docClearedTurn.hasMultimodalContext, false);
    assert.equal(docClearedTurn.nextActiveContext.document, undefined);

    // Retained ad-hoc image summary works within TTL and expires past TTL
    const retainedImgCtx = {
      activeMode: 'IMAGE',
      recentImageSummary: {
        kind: 'IMAGE',
        label: 'diagram.png',
        mimeType: 'image/png',
        assistantSummary: 'Architecture flowchart showing API gateway connected to MongoDB.',
        attachedAt: new Date(now - 10000),
        expiresAt: new Date(now + VISUAL_CONTEXT_TTL_MS),
      },
    };
    const imgFollowUp = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'What does the image show connecting to MongoDB?',
      existingActiveContext: retainedImgCtx,
      nowMs: now,
    });
    assert.match(imgFollowUp.contextSections[0], /BEGIN RETAINED IMAGE CONTEXT/);
    assert.match(imgFollowUp.contextSections[0], /API gateway/);

    const imgExpired = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'Look at the image again',
      existingActiveContext: retainedImgCtx,
      nowMs: now + VISUAL_CONTEXT_TTL_MS + 5000,
    });
    assert.match(imgExpired.contextSections[0], /RETAINED IMAGE CONTEXT — EXPIRED/);

    // VisionHistory retention + TTL expiration + cross-user check
    const retainedVisCtx = {
      activeMode: 'VISION',
      visionRecord: {
        visionHistoryId: visId,
        label: 'error_screen.png',
        expiresAt: new Date(now + VISUAL_CONTEXT_TTL_MS),
      },
    };
    const visFollowUp = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'What text is in that screenshot?',
      existingActiveContext: retainedVisCtx,
      nowMs: now,
    });
    assert.equal(visFollowUp.inlineImages.length, 1);

    await assert.rejects(
      () =>
        resolveChatMultimodalContext({
          userId: otherUserId,
          userQuestion: 'Read screenshot',
          existingActiveContext: retainedVisCtx,
          nowMs: now,
        }),
      (err) => err instanceof MultimodalContextError && err.statusCode === 404
    );

    // Camera context expiration past CAMERA_CONTEXT_EXPIRED_MS (>15 min)
    const expiredCamCtx = {
      activeMode: 'CAMERA',
      cameraSession: {
        monitorState: 'STOPPED',
        lastObservationAt: new Date(now - CAMERA_CONTEXT_EXPIRED_MS - 60000),
        observations: [
          {
            timestamp: new Date(now - CAMERA_CONTEXT_EXPIRED_MS - 60000).toISOString(),
            description: 'Coffee cup on wooden table.',
            objects: ['Coffee cup', 'Table'],
          },
        ],
      },
    };
    const camExpiredResult = await resolveChatMultimodalContext({
      userId: ownerId,
      userQuestion: 'Is the coffee cup still visible on camera?',
      existingActiveContext: expiredCamCtx,
      nowMs: now,
    });
    assert.equal(camExpiredResult.cameraFreshness.status, 'EXPIRED');
    assert.equal(camExpiredResult.cameraFreshness.isExpired, true);
    assert.match(camExpiredResult.contextSections[0], /CAMERA CONTEXT — EXPIRED/);
    assert.doesNotMatch(camExpiredResult.contextSections[0], /Coffee cup on wooden table/);
    assert.equal(camExpiredResult.nextActiveContext.cameraSession.observations.length, 0);

    pass('Unit: Follow-up document/image/VisionHistory retention, camera expiration, and cross-user isolation verified');
  } finally {
    DocumentRecord.findOne = origDocFind;
    VisionHistory.findOne = origVisFind;
  }
}

async function runPlaywrightContinuityE2E(pass) {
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
      window.__e2e7ee = {
        chatCalls: 0,
        clearContextCalls: [],
        cancelCalls: 0,
        chatPayloads: [],
      };
      class FakeRecognition {
        start() {
          window.__fakeRec7ee = this;
          this.onstart?.();
        }
        abort() {
          this.onend?.();
        }
        emit(transcript) {
          const result = [{ transcript }];
          result.isFinal = true;
          this.onresult?.({ results: [result] });
          this.onend?.();
        }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;

      class FakeUtterance {
        constructor(text) {
          this.text = text;
        }
      }
      window.SpeechSynthesisUtterance = FakeUtterance;
      let speaking = false;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          paused: false,
          get speaking() {
            return speaking;
          },
          pending: false,
          getVoices: () => [],
          cancel() {
            speaking = false;
            window.__e2e7ee.cancelCalls += 1;
          },
          resume() {},
          speak(utterance) {
            speaking = true;
            setTimeout(() => {
              utterance.onstart?.();
              // Hold speaking open briefly so cancellation can interrupt it cleanly
              setTimeout(() => {
                if (speaking) {
                  speaking = false;
                  utterance.onend?.();
                }
              }, 300);
            }, 0);
          },
        },
      });

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 480;
            canvas.height = 270;
            const c = canvas.getContext('2d');
            c.fillStyle = '#092238';
            c.fillRect(0, 0, 480, 270);
            return canvas.captureStream(10);
          },
        },
      });
    });

    const page = await context.newPage();
    let storedActiveContext = null;
    const convHistory = [];

    await page.route('**/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname.replace(/^\/api/, '');
      const cors = {
        'Access-Control-Allow-Origin': APP_URL,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Accept,Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

      const json = (status, body) =>
        route.fulfill({
          status,
          headers: { ...cors, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      if (pathname === '/auth/me') {
        return json(200, { user: { id: 'u-7ee', name: 'Aarav', email: 'aarav@example.invalid' } });
      }
      if (pathname === '/vision/document' && req.method() === 'GET') {
        return json(200, {
          success: true,
          documents: [
            {
              id: '507f1f77bcf86cd799439011',
              fileName: 'architecture.pdf',
              fileType: 'PDF',
              pageCount: 4,
              processingStatus: 'READY',
            },
          ],
        });
      }
      if (pathname === '/vision/camera/monitor/frame' && req.method() === 'POST') {
        return json(200, {
          success: true,
          observation: {
            timestamp: new Date().toISOString(),
            status: 'COMPLETED',
            summary: 'Workbench with oscilloscope',
            description: 'Workbench with oscilloscope.',
            objects: ['Workbench', 'Oscilloscope'],
            limitations: [],
          },
        });
      }
      if (pathname === '/chat/conversations/660000000000000000000009/context' && req.method() === 'DELETE') {
        const scope = url.searchParams.get('scope') || 'ALL';
        await page.evaluate((s) => window.__e2e7ee.clearContextCalls.push(s), scope);
        storedActiveContext = { activeMode: 'GENERAL' };
        return json(200, {
          success: true,
          conversation: {
            id: '660000000000000000000009',
            title: 'Continuity Session',
            messages: convHistory,
            activeContext: storedActiveContext,
          },
        });
      }
      if (pathname === '/chat/message' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        await page.evaluate((payload) => {
          window.__e2e7ee.chatCalls += 1;
          window.__e2e7ee.chatPayloads.push(payload);
        }, body);

        if (body.message.includes('SLOW_DUP_TEST')) {
          await new Promise((r) => setTimeout(r, 450));
        }

        if (body.documentId) {
          storedActiveContext = {
            activeMode: 'DOCUMENT',
            document: {
              documentId: body.documentId,
              label: 'architecture.pdf',
              fileType: 'PDF',
              pageCount: 4,
            },
          };
        }

        let reply = 'General response complete.';
        if (body.cameraContext?.observations?.length > 0) {
          reply = 'Camera session context preserved: workbench and oscilloscope observed.';
        } else if (storedActiveContext?.document?.documentId && !body.message.includes('weather')) {
          reply = body.documentId
            ? 'Initial document response from architecture.pdf.'
            : 'Follow-up answered seamlessly from retained architecture.pdf.';
        }

        convHistory.push(
          { id: `u-${convHistory.length + 1}`, role: 'user', content: body.message, timestamp: new Date().toISOString() },
          { id: `a-${convHistory.length + 2}`, role: 'assistant', content: reply, timestamp: new Date().toISOString() }
        );

        const sseBody =
          `event: status\ndata: ${JSON.stringify({ status: 'thinking' })}\n\n` +
          `event: chunk\ndata: ${JSON.stringify({ text: reply })}\n\n` +
          `event: done\ndata: ${JSON.stringify({
            conversation: {
              id: '660000000000000000000009',
              title: 'Continuity Session',
              messages: [...convHistory],
              activeContext: storedActiveContext,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            memoryResult: { saved: [], updated: [], pendingSuggestions: [] },
          })}\n\n`;

        return route.fulfill({
          status: 200,
          headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8' },
          body: sseBody,
        });
      }

      return json(200, { conversations: [], history: [], documents: [], memories: [], tasks: [], notifications: [], unreadCount: 0 });
    });

    // 1. Attach document, send Turn 1 -> retained chip stays visible cleanly -> send natural Turn 2 follow-up WITHOUT re-attaching
    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Attach document, vision, or camera context' }).click();
    await page.getByRole('button', { name: /architecture\.pdf/ }).click();
    await page.getByPlaceholder(/Transmit command/).fill('What is on page 1?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByText('Initial document response from architecture.pdf.').first().waitFor({ timeout: 5000 });
    await page.getByRole('region', { name: 'Active conversation context' }).getByText('RETAINED').waitFor();

    await page.getByPlaceholder(/Transmit command/).fill('What about section 2?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await page.getByText('Follow-up answered seamlessly from retained architecture.pdf.').first().waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => Boolean(window.__e2e7ee.chatPayloads[1]?.documentId)), false, 'Follow-up does not require re-attaching documentId client-side');
    pass('E2E: Document context retained in UI and natural follow-up succeeded without re-attaching');

    // 2. Voice interruption while assistant speech is playing (via new voice listening start)
    await page.waitForFunction(() => window.speechSynthesis.speaking === true, null, { timeout: 2000 }).catch(() => {});
    await page.getByRole('button', { name: 'Start voice listening' }).click();
    assert.ok(await page.evaluate(() => window.__e2e7ee.cancelCalls >= 1), 'Starting mic cancels ongoing TTS cleanly');
    await page.getByRole('button', { name: 'Stop voice listening' }).click();
    pass('E2E: Voice interruption safely cancels active TTS playback');

    // 3. Context removal via Clear context persists to DELETE /api/chat/conversations/:id/context
    await page.getByRole('button', { name: 'Clear all active context' }).click();
    await page.waitForFunction(() => window.__e2e7ee.clearContextCalls.includes('ALL'), null, { timeout: 3000 });
    assert.equal(await page.getByRole('region', { name: 'Active conversation context' }).count(), 0);
    pass('E2E: Clear context removes active context indicator and persists server-side');

    // 4. Duplicate request guard (rapid duplicate Enter / form submit while in-flight)
    const callsBeforeDup = await page.evaluate(() => window.__e2e7ee.chatCalls);
    await page.getByPlaceholder(/Transmit command/).fill('SLOW_DUP_TEST');
    await page.locator('form').evaluate((form) => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await page.getByText('General response complete.').first().waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__e2e7ee.chatCalls), callsBeforeDup + 1);
    pass('E2E: Duplicate simultaneous submission prevented (exactly 1 request sent)');

    // 5. Navigation continuity: Home -> Vision (monitor capture) -> Home -> Vision (IDLE remount!) -> Home preserves bounded observations
    await page.getByRole('link', { name: /Vision/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/vision');
    await page.getByRole('button', { name: /Camera/i }).click();
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.getByRole('button', { name: 'Start Monitoring' }).click();
    await page.getByText(/Workbench with oscilloscope/).first().waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'Stop Monitoring' }).click();

    await page.getByRole('link', { name: /Home/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/');
    // Revisit Vision Camera Monitoring (remounts CameraMonitoringView in IDLE) and return Home
    await page.getByRole('link', { name: /Vision/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/vision');
    await page.getByRole('button', { name: /Camera/i }).click();
    await page.getByRole('button', { name: 'Controlled Monitoring' }).click();
    await page.getByRole('link', { name: /Home/i }).click();
    await page.waitForFunction(() => window.location.pathname === '/');

    await page.getByRole('button', { name: 'Start voice listening' }).click();
    await page.evaluate(() => window.__fakeRec7ee.emit('Jarvis, what objects are visible?'));
    await page.getByText(/Camera session context preserved: workbench and oscilloscope observed/).first().waitFor({ timeout: 5000 });
    pass('E2E: Navigation continuity (Home <-> Vision <-> Home) preserves bounded camera observations');

    await context.close();
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runLiveMongoContinuityTests(pass) {
  let connected = false;
  try {
    await connectDB();
    connected = true;
  } catch (err) {
    console.log(`SKIP_MONGODB: Live MongoDB continuity check skipped (${err.name}: ${err.message})`);
    return;
  }

  const createdIds = { users: [], docs: [], convs: [] };
  const apiApp = express();
  apiApp.use(express.json({ limit: '32kb' }));
  apiApp.use('/api/chat', chatRoutes);
  const apiServer = await new Promise((resolve) => {
    const s = apiApp.listen(5083, '127.0.0.1', () => resolve(s));
  });

  try {
    const suffix = Date.now();
    const userA = await User.create({
      name: 'User Alpha',
      email: `alpha7ee_${suffix}@example.com`,
      password: 'Password123!',
    });
    const userB = await User.create({
      name: 'User Beta',
      email: `beta7ee_${suffix}@example.com`,
      password: 'Password123!',
    });
    createdIds.users.push(userA._id, userB._id);

    const docA = await DocumentRecord.create({
      user: userA._id,
      fileName: 'continuity.txt',
      fileType: 'TXT',
      mimeType: 'text/plain',
      fileSizeBytes: 140,
      pageCount: 1,
      processingStatus: 'READY',
      pages: [{ pageNumber: 1, text: 'Secret continuity token is PHOENIX-77. Deployment target is Friday.' }],
    });
    createdIds.docs.push(docA._id);

    const tokenA = jwt.sign({ sub: userA._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenB = jwt.sign({ sub: userB._id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const base = 'http://127.0.0.1:5083/api/chat';

    if (isGeminiConfigured()) {
      // Turn 1: attach docA
      const r1 = await fetch(`${base}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `jarvis_token=${tokenA}` },
        body: JSON.stringify({
          message: 'What continuity token is in continuity.txt? Reply concisely.',
          documentId: docA._id.toString(),
          stream: false,
        }),
      });
      assert.equal(r1.status, 200);
      const j1 = await r1.json();
      assert.match(j1.conversation.messages[1]?.content || '', /PHOENIX-77/i);
      const convId = j1.conversation.id;
      createdIds.convs.push(new mongoose.Types.ObjectId(convId));

      // Turn 2: natural follow-up WITHOUT re-sending documentId
      const r2 = await fetch(`${base}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `jarvis_token=${tokenA}` },
        body: JSON.stringify({
          conversationId: convId,
          message: 'And what deployment day is mentioned in that same document? Reply concisely.',
          stream: false,
        }),
      });
      assert.equal(r2.status, 200);
      const j2 = await r2.json();
      assert.match(j2.conversation.messages[3]?.content || '', /Friday/i);

      // Cross-user isolation on conversationId & clear-context endpoint
      const crossFollowUp = await fetch(`${base}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `jarvis_token=${tokenB}` },
        body: JSON.stringify({
          conversationId: convId,
          message: 'Give me the token from that doc',
          stream: false,
        }),
      });
      assert.equal(crossFollowUp.status, 404);

      const crossClear = await fetch(`${base}/conversations/${convId}/context?scope=ALL`, {
        method: 'DELETE',
        headers: { Cookie: `jarvis_token=${tokenB}` },
      });
      assert.equal(crossClear.status, 404);

      const ownerClear = await fetch(`${base}/conversations/${convId}/context?scope=ALL`, {
        method: 'DELETE',
        headers: { Cookie: `jarvis_token=${tokenA}` },
      });
      assert.equal(ownerClear.status, 200);
      const jc = await ownerClear.json();
      assert.equal(jc.conversation.activeContext?.document, undefined);

      pass('MongoDB & Gemini Live: Multi-turn document continuity without re-attaching, cross-user 404 isolation, and DELETE /context verified');
    }
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    if (connected) {
      await Conversation.deleteMany({ _id: { $in: createdIds.convs } }).catch(() => {});
      await DocumentRecord.deleteMany({ _id: { $in: createdIds.docs } }).catch(() => {});
      await User.deleteMany({ _id: { $in: createdIds.users } }).catch(() => {});
      await mongoose.disconnect().catch(() => {});
    }
  }
}

async function main() {
  const pass = (msg) => console.log(`PASS: ${msg}`);
  await runContinuityUnitTests(pass);
  await runPlaywrightContinuityE2E(pass);
  await runLiveMongoContinuityTests(pass);
  console.log('\nALL PHASE 7E-E CONTINUITY TESTS COMPLETED.');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
