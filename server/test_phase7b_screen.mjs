import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

process.env.AGENT_DRY_RUN_APPS = 'true';

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import memoryRoutes from './routes/memoryRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import plannerRoutes from './routes/plannerRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import User from './models/User.js';
import VisionHistory from './models/VisionHistory.js';
import Memory from './models/Memory.js';
import AgentTask from './models/AgentTask.js';
import Reminder from './models/Reminder.js';
import Conversation from './models/Conversation.js';
import { TEMP_VISION_DIR } from './services/imageProcessingService.js';
import { cleanTextForSpeech } from '../client/src/services/voiceService.js';

const TEST_PORT = 5063;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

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

function createValidScreenshotPng(width = 64, height = 40) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = row + 1 + x * 3;
      const isTopBar = y < 8;
      const isErrorBox = x > 14 && x < 50 && y > 14 && y < 30;
      raw[px] = isErrorBox ? 220 : isTopBar ? 20 : 12;
      raw[px + 1] = isErrorBox ? 45 : isTopBar ? 40 : 18;
      raw[px + 2] = isErrorBox ? 55 : isTopBar ? 80 : 32;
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
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, setCookies };
}

async function runTests() {
  const runId = Date.now();
  const createdUserIds = [];

  await connectDB();

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/memories', memoryRoutes);
  app.use('/api/agent', agentRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/planner', plannerRoutes);
  app.use('/api/vision', visionRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(TEST_PORT, '127.0.0.1', () => resolve(s));
  });

  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);

  try {
    const regA = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Screen Operator A', email: `s7b_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(regA.data.user.id);

    const regB = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Screen Operator B', email: `s7b_b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(regB.data.user.id);

    // 14. Authentication guard on new screen endpoint
    const unauthScreen = await fetch(`${BASE_URL}/vision/screen/analyze`, { method: 'POST' });
    assert.equal(unauthScreen.status, 401);
    pass('14. Authentication', 'POST /api/vision/screen/analyze rejected unauthenticated request with 401');

    // 13. Invalid image rejection on screen endpoint
    const badForm = new FormData();
    badForm.append('image', new Blob(['plain text not png'], { type: 'image/png' }), 'bad_screen.png');
    const badRes = await fetch(`${BASE_URL}/vision/screen/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badForm,
    });
    assert.equal(badRes.status, 400);
    pass('13. Invalid image rejection', 'Rejected spoofed PNG header on /vision/screen/analyze with 400');

    // 8 & 9. Screen analysis using Gemini + sourceType = SCREEN persistence
    const screenPng = createValidScreenshotPng();
    const screenForm = new FormData();
    screenForm.append('image', new Blob([screenPng], { type: 'image/png' }), 'screen_capture.png');
    screenForm.append('prompt', 'Describe this mock screenshot layout and colors.');
    const screenRes = await fetch(`${BASE_URL}/vision/screen/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: screenForm,
    });
    const screenJson = await screenRes.json();
    assert.equal(screenRes.status, 201, `Expected 201, got ${screenRes.status}: ${screenJson?.message}`);
    assert.equal(screenJson.record.sourceType, 'SCREEN');
    assert.ok(screenJson.record.analysis.summary.length > 0);
    assert.ok(['HIGH', 'MEDIUM', 'LOW'].includes(screenJson.record.analysis.confidence));
    pass('8 & 9. Screen analysis & SCREEN persistence', `Persisted sourceType=SCREEN; summary: "${screenJson.record.analysis.summary}"`);

    // 10. Follow-up Q&A on screen record
    const followUp = await apiJson('/vision/ask', {
      method: 'POST',
      cookie: cookieA,
      body: {
        historyId: screenJson.analysisId,
        question: 'Which part of the frame contains red? Answer briefly.',
      },
    });
    assert.equal(followUp.status, 200);
    assert.equal(followUp.data.record.exchanges.length, 4);
    pass('10. Follow-up Q&A', `Screen Q&A persisted 4 exchanges; reply: "${followUp.data.answer.slice(0, 80)}"`);

    // 11 & 12. History filter by sourceType=SCREEN, User isolation & Deletion
    const histScreen = await apiJson('/vision/history?sourceType=SCREEN', { cookie: cookieA });
    assert.equal(histScreen.status, 200);
    assert.equal(histScreen.data.count, 1);
    assert.equal(histScreen.data.history[0].sourceType, 'SCREEN');

    const bList = await apiJson('/vision/history?sourceType=SCREEN', { cookie: cookieB });
    assert.equal(bList.data.count, 0);
    const bDel = await apiJson(`/vision/history/${screenJson.analysisId}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(bDel.status, 404);

    // 15. Phase 7A regression (IMAGE_UPLOAD still works alongside SCREEN)
    const imgForm = new FormData();
    imgForm.append('image', new Blob([screenPng], { type: 'image/png' }), 'regular_upload.png');
    imgForm.append('prompt', 'What shape is in the center?');
    const imgRes = await fetch(`${BASE_URL}/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: imgForm,
    });
    const imgJson = await imgRes.json();
    assert.equal(imgRes.status, 201);
    assert.equal(imgJson.record.sourceType, 'IMAGE_UPLOAD');

    const delScreen = await apiJson(`/vision/history/${screenJson.analysisId}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delScreen.status, 200);
    pass('11, 12 & 15. History filter, User isolation & 7A regression', 'SCREEN history filter, User B 404, 7A IMAGE_UPLOAD & delete verified');

    // 16, 17, 18. Phase 4 Memory, Phase 5 Agent, Phase 6 Productivity + Voice Screen Safety Chat check
    const memPost = await apiJson('/memories', {
      method: 'POST',
      cookie: cookieA,
      body: { content: 'User develops in VS Code on Windows.', category: 'PREFERENCES' },
    });
    assert.equal(memPost.status, 201);

    const agentPost = await apiJson('/agent/tasks', {
      method: 'POST',
      cookie: cookieA,
      body: { description: 'Check Node.js version', waitForRun: true },
    });
    assert.equal(agentPost.status, 201);
    assert.equal(agentPost.data.task.status, 'COMPLETED');

    const remPost = await apiJson('/reminders', {
      method: 'POST',
      cookie: cookieA,
      body: { naturalText: 'Remind me in 20 minutes to stretch', timezone: 'Asia/Kolkata' },
    });
    assert.equal(remPost.status, 201);

    const voiceScreenChat = await apiJson('/chat/message', {
      method: 'POST',
      cookie: cookieA,
      body: {
        message: 'Jarvis, I want you to analyze my screen.',
        stream: false,
        memoryOptions: { enabled: true, autoExtract: false },
      },
    });
    assert.equal(voiceScreenChat.status, 200);
    const botReply = voiceScreenChat.data.conversation.messages[1].content;
    assert.match(botReply.toLowerCase(), /permission|screen|vision|capture/);
    assert.equal(cleanTextForSpeech('J.A.R.V.I.S. needs permission.'), 'Jarvis needs permission.');
    pass('16, 17 & 18. Phase 4/5/6 regressions + Voice Screen Guidance', 'Memory, Agent, Reminder, and permission-aware chat response passed');

    const leftover = await fs.readdir(TEMP_VISION_DIR).catch(() => []);
    assert.equal(leftover.length, 0);
    pass('Temp cleanup', '0 leftover upload files in server/tmp/vision');

    console.log('\nALL PHASE 7B BACKEND & REGRESSION TESTS PASSED.');
  } finally {
    if (createdUserIds.length > 0) {
      await Promise.all([
        VisionHistory.deleteMany({ user: { $in: createdUserIds } }),
        Memory.deleteMany({ user: { $in: createdUserIds } }),
        AgentTask.deleteMany({ user: { $in: createdUserIds } }),
        Reminder.deleteMany({ user: { $in: createdUserIds } }),
        Conversation.deleteMany({ user: { $in: createdUserIds } }),
        User.deleteMany({ _id: { $in: createdUserIds } }),
      ]);
    }
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
