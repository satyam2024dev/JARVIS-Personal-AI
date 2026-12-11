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

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import User from './models/User.js';
import VisionHistory from './models/VisionHistory.js';
import {
  TEMP_VISION_DIR,
  detectImageMimeFromMagicBytes,
  validateAndPrepareImage,
} from './services/imageProcessingService.js';

const TEST_PORT = 5062;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

// CRC32 helper to synthesize a 100% valid 32x32 PNG binary in Node without external dependencies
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter 0
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      // Draw bright cyan square in center over dark navy background
      const inBox = x >= 8 && x < 24 && y >= 8 && y < 24;
      raw[px] = inBox ? 0 : 10;
      raw[px + 1] = inBox ? 229 : 25;
      raw[px + 2] = inBox ? 255 : 65;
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
  app.use('/api/vision', visionRoutes);
  app.use('/api/chat', chatRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(TEST_PORT, '127.0.0.1', () => resolve(s));
  });

  const pass = (name, detail = '') => console.log(`PASS: ${name}${detail ? ` — ${detail}` : ''}`);

  try {
    const regA = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Vision User A', email: `v7a_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(regA.data.user.id);

    const regB = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Vision User B', email: `v7a_b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(regB.data.user.id);

    // 1. Unauthorized rejection
    const unauth = await apiJson('/vision/history');
    assert.equal(unauth.status, 401);
    pass('1. Unauthorized access check', 'GET /api/vision/history without JWT cookie rejected with 401');

    // 2. Magic-byte MIME & invalid file validation
    const pngBuf = createValidTestPngBuffer();
    assert.equal(detectImageMimeFromMagicBytes(pngBuf), 'image/png');
    assert.throws(
      () =>
        validateAndPrepareImage({
          buffer: Buffer.from('not really a png image file!'),
          originalName: 'fake.png',
          declaredMimeType: 'image/png',
        }),
      /Invalid or corrupted image file content/i
    );

    const spoofForm = new FormData();
    spoofForm.append('image', new Blob(['fake executable text payload'], { type: 'image/png' }), 'spoof.png');
    const spoofRes = await fetch(`${BASE_URL}/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: spoofForm,
    });
    assert.equal(spoofRes.status, 400);

    const txtForm = new FormData();
    txtForm.append('image', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
    const txtRes = await fetch(`${BASE_URL}/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: txtForm,
    });
    assert.equal(txtRes.status, 400);
    pass('2 & 3. Image MIME & magic-byte validation', 'Rejected spoofed PNG header and text/plain upload with 400');

    // 3. Oversized file (> 4MB) rejection
    const bigBuf = Buffer.alloc(4 * 1024 * 1024 + 512, 0xaa);
    const bigForm = new FormData();
    bigForm.append('image', new Blob([bigBuf], { type: 'image/png' }), 'huge.png');
    const bigRes = await fetch(`${BASE_URL}/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: bigForm,
    });
    assert.equal(bigRes.status, 413);
    pass('4. Upload size limit', 'Rejected >4MB upload with 413 IMAGE_TOO_LARGE');

    // 4. Live Gemini Image Analysis (POST /api/vision/analyze)
    const validForm = new FormData();
    validForm.append('image', new Blob([pngBuf], { type: 'image/png' }), 'cyan_square_test.png');
    validForm.append('prompt', 'What colors and shape appear in this image? Reply concisely.');
    const analyzeRes = await fetch(`${BASE_URL}/vision/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: validForm,
    });
    const analyzeJson = await analyzeRes.json();
    assert.equal(analyzeRes.status, 201, `Expected 201, got ${analyzeRes.status}: ${analyzeJson?.message}`);
    assert.ok(analyzeJson.analysisId);
    assert.ok(analyzeJson.record.previewDataUrl.startsWith('data:image/png;base64,'));
    assert.match(
      `${analyzeJson.record.analysis.summary} ${analyzeJson.record.analysis.answer}`.toLowerCase(),
      /cyan|blue|square|dark|navy|box/
    );
    pass('5. Live Gemini image analysis', `Analyzed valid PNG via Gemini (${analyzeJson.record.model}): "${analyzeJson.record.analysis.summary}"`);

    // 5. Follow-up question (POST /api/vision/ask)
    const askRes = await apiJson('/vision/ask', {
      method: 'POST',
      cookie: cookieA,
      body: {
        historyId: analyzeJson.analysisId,
        question: 'Is there any readable text inside this image? Answer yes or no briefly.',
      },
    });
    assert.equal(askRes.status, 200);
    assert.ok(askRes.data.answer.length > 0);
    assert.equal(askRes.data.record.exchanges.length, 4);
    pass('6. Follow-up image Q&A', `Saved 4 exchanges; follow-up reply: "${askRes.data.answer.slice(0, 80)}"`);

    // 6. Vision History & User Isolation
    const listA = await apiJson('/vision/history', { cookie: cookieA });
    assert.equal(listA.status, 200);
    assert.equal(listA.data.count, 1);

    const detailA = await apiJson(`/vision/history/${analyzeJson.analysisId}`, { cookie: cookieA });
    assert.equal(detailA.status, 200);
    assert.ok(detailA.data.record.previewDataUrl);

    const listB = await apiJson('/vision/history', { cookie: cookieB });
    assert.equal(listB.status, 200);
    assert.equal(listB.data.count, 0);

    const readB = await apiJson(`/vision/history/${analyzeJson.analysisId}`, { cookie: cookieB });
    assert.equal(readB.status, 404);

    const askB = await apiJson('/vision/ask', {
      method: 'POST',
      cookie: cookieB,
      body: { historyId: analyzeJson.analysisId, question: 'Steal access' },
    });
    assert.equal(askB.status, 404);

    const delB = await apiJson(`/vision/history/${analyzeJson.analysisId}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(delB.status, 404);

    const delA = await apiJson(`/vision/history/${analyzeJson.analysisId}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delA.status, 200);
    pass('7. Vision history CRUD & User isolation', 'User B blocked (404) on read/ask/delete; User A deleted cleanly');

    // 7. Verify temp vision folder cleanup (zero leftover temp files)
    const leftoverFiles = await fs.readdir(TEMP_VISION_DIR).catch(() => []);
    assert.equal(leftoverFiles.length, 0, `Expected 0 temp files remaining, found: ${leftoverFiles.join(', ')}`);
    pass('8. Temporary file cleanup', 'Confirmed server/tmp/vision contains 0 leftover upload files');

    console.log('\nALL PHASE 7A VERIFICATION TESTS PASSED.');
  } finally {
    if (createdUserIds.length > 0) {
      await Promise.all([
        VisionHistory.deleteMany({ user: { $in: createdUserIds } }),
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
