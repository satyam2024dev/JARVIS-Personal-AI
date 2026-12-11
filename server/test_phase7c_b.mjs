import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import path from 'node:path';
import zlib from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

process.env.AGENT_DRY_RUN_APPS = 'true';

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import memoryRoutes from './routes/memoryRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import User from './models/User.js';
import DocumentRecord from './models/DocumentRecord.js';
import Memory from './models/Memory.js';
import AgentTask from './models/AgentTask.js';
import Reminder from './models/Reminder.js';
import { TEMP_DOCUMENT_DIR } from './services/documentProcessingService.js';
import {
  TEMP_OCR_STAGING_DIR,
  renderSelectedPdfPages,
} from './services/pdfPageRendererService.js';
import { TEMP_OCR_RENDER_DIR, runWithOcrWorker } from './services/ocrService.js';
import { executeDocumentOcrJob, mergeNativeAndOcrPages } from './services/documentOcrService.js';

const TEST_PORT = 5065;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

/**
 * Draws clear black text on a white raster RGB buffer for embedding as a scanned PDF Image XObject.
 * PDF.js finds ZERO native text on this page (`needsOcr: true`), while rendering reproduces the crisp raster image for Tesseract!
 */
function renderTextBitmapRgb(text, width = 460, height = 110) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(text, 22, 68);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return { width, height, compressedRgb: zlib.deflateSync(rgb) };
}

/**
 * Builds a multi-page PDF supporting both native text pages and genuine raster-image scanned pages.
 * Each descriptor: { type: 'native', text } | { type: 'scanned', text } | { type: 'blank' }
 */
function buildFixturePdf(pageSpecs = []) {
  const objects = [];
  const addObj = (body) => {
    const id = objects.length + 1;
    objects.push({ id, body });
    return id;
  };

  const catalogId = addObj(''); // placeholder
  const pagesId = addObj('');   // placeholder
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const kidRefs = [];

  for (const spec of pageSpecs) {
    if (spec.type === 'native') {
      const streamData = `BT\n/F1 14 Tf\n40 720 Td\n(${spec.text}) Tj\nET\n`;
      const contentId = addObj(
        `<< /Length ${Buffer.byteLength(streamData)} >>\nstream\n${streamData}endstream`
      );
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`
      );
      kidRefs.push(`${pageId} 0 R`);
    } else if (spec.type === 'scanned') {
      const bmp = renderTextBitmapRgb(spec.text);
      const imgHeader = `<< /Type /XObject /Subtype /Image /Width ${bmp.width} /Height ${bmp.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${bmp.compressedRgb.length} >>\nstream\n`;
      const imgObjBuf = Buffer.concat([
        Buffer.from(imgHeader, 'ascii'),
        bmp.compressedRgb,
        Buffer.from('\nendstream', 'ascii'),
      ]);
      const imgId = addObj(imgObjBuf);
      const contentStr = `q\n${bmp.width} 0 0 ${bmp.height} 60 500 cm\n/Im0 Do\nQ\n`;
      const contentId = addObj(
        `<< /Length ${Buffer.byteLength(contentStr)} >>\nstream\n${contentStr}endstream`
      );
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /XObject << /Im0 ${imgId} 0 R >> >> >>`
      );
      kidRefs.push(`${pageId} 0 R`);
    } else {
      const contentId = addObj('<< /Length 0 >>\nstream\n\nendstream');
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R >>`
      );
      kidRefs.push(`${pageId} 0 R`);
    }
  }

  objects[catalogId - 1].body = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1].body = `<< /Type /Pages /Kids [${kidRefs.join(' ')}] /Count ${kidRefs.length} >>`;

  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  let byteOffset = chunks[0].length;
  const offsets = [0];

  for (const obj of objects) {
    offsets.push(byteOffset);
    const prefix = Buffer.from(`${obj.id} 0 obj\n`, 'ascii');
    const bodyBuf = Buffer.isBuffer(obj.body) ? obj.body : Buffer.from(obj.body, 'utf8');
    const suffix = Buffer.from('\nendobj\n', 'ascii');
    chunks.push(prefix, bodyBuf, suffix);
    byteOffset += prefix.length + bodyBuf.length + suffix.length;
  }

  const xrefPos = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'ascii'));

  return Buffer.concat(chunks);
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
  app.use('/api/memories', memoryRoutes);
  app.use('/api/agent', agentRoutes);
  app.use('/api/reminders', reminderRoutes);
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
      body: { name: 'OCR User A', email: `o7cb_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookieHeader(regA.setCookies);
    const userAId = regA.data.user.id;
    createdUserIds.push(userAId);

    const regB = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'OCR User B', email: `o7cb_b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(regB.data.user.id);

    // 1. Native PDF text is NOT unnecessarily OCR processed
    const nativePdf = buildFixturePdf([
      { type: 'native', text: 'JARVIS Native PDF Text Sufficient For Direct Extraction Without OCR.' },
    ]);
    const natForm = new FormData();
    natForm.append('document', new Blob([nativePdf], { type: 'application/pdf' }), 'native_only.pdf');
    const natUp = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: natForm,
    });
    const natJson = await natUp.json();
    assert.equal(natUp.status, 201);
    assert.equal(natJson.document.ocrPageNumbers.length, 0);

    const skipOcrRes = await apiJson(`/vision/document/${natJson.documentId}/ocr`, {
      method: 'POST',
      cookie: cookieA,
      body: {},
    });
    assert.equal(skipOcrRes.status, 200);
    assert.equal(skipOcrRes.data.skipped, true);
    pass('1. Native PDF skips OCR', 'Sufficient native text PDF returned skipped=true on POST /ocr');

    // 2, 3, 4, 5, 6, 7, 8. Multi-page Mixed Native + Scanned PDF + Real Tesseract OCR + Blank page confidence null check
    const mixedPdf = buildFixturePdf([
      { type: 'native', text: 'Native Page One Summary Content For Merger Preservation Check.' },
      { type: 'scanned', text: 'JARVIS OCR PAGE TWO' },
      { type: 'scanned', text: 'REPORT TOTAL 9042' },
      { type: 'blank' },
    ]);

    // Test 3 directly via pdfPageRendererService (render ONLY page 2)
    const renderedSample = await renderSelectedPdfPages({
      pdfBuffer: mixedPdf,
      pageNumbers: [2],
      scale: 2.0,
    });
    assert.equal(renderedSample.length, 1);
    assert.equal(renderedSample[0].pageNumber, 2);
    assert.ok(renderedSample[0].buffer.length > 500);

    const mixedForm = new FormData();
    mixedForm.append('document', new Blob([mixedPdf], { type: 'application/pdf' }), 'mixed_scan.pdf');
    const mixedUp = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: mixedForm,
    });
    const mixedJson = await mixedUp.json();
    assert.equal(mixedUp.status, 201);
    assert.deepEqual(mixedJson.document.ocrPageNumbers, [2, 3, 4]);

    // Real end-to-end OCR via POST /api/vision/document/:id/ocr
    const ocrRunRes = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, {
      method: 'POST',
      cookie: cookieA,
      body: { scale: 2.0, language: 'eng' },
    });
    assert.equal(ocrRunRes.status, 200, `OCR run failed: ${ocrRunRes.data?.message}`);
    const afterDoc = ocrRunRes.data.document;

    // Verify native page 1 preserved & skipped OCR; pages 2,3 OCR'd cleanly; page 4 blank => ocrConfidence === null
    assert.equal(afterDoc.pages[0].ocrStatus, 'SKIPPED');
    assert.match(afterDoc.pages[0].text, /Native Page One Summary/);
    assert.equal(afterDoc.pages[1].ocrStatus, 'COMPLETED');
    assert.match(afterDoc.pages[1].text.toUpperCase(), /JARVIS|PAGE TWO/);
    assert.equal(typeof afterDoc.pages[1].ocrConfidence, 'number');
    assert.equal(afterDoc.pages[2].ocrStatus, 'COMPLETED');
    assert.match(afterDoc.pages[2].text.toUpperCase(), /9042|REPORT/);
    assert.equal(afterDoc.pages[3].ocrStatus, 'COMPLETED');
    assert.equal(afterDoc.pages[3].ocrConfidence, null, 'Blank page must NOT invent a confidence score');
    assert.match(afterDoc.extractedText, /\[Page 1\]/);
    assert.match(afterDoc.extractedText, /\[Page 2 · OCR\]/);
    assert.equal(afterDoc.processingStatus, 'EXTRACTED');
    assert.equal(afterDoc.ocrJob.status, 'COMPLETED');

    const ocrStatusGet = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, {
      cookie: cookieA,
    });
    assert.equal(ocrStatusGet.status, 200);
    assert.equal(ocrStatusGet.data.canRetry, false);
    assert.equal(JSON.stringify(ocrStatusGet.data).includes('tmp'), false, 'Must not expose server file paths');
    pass('2-8. Real PDF render, multi-page Tesseract OCR, merging & blank confidence', 'Extracted real scanned text with page numbering preserved and blank page confidence=null');

    // 9. Invalid page numbers rejected
    const badPageRes = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, {
      method: 'POST',
      cookie: cookieA,
      body: { pages: [99] },
    });
    assert.equal(badPageRes.status, 400);
    pass('9. Invalid page rejection', 'Requested page 99 on 4-page PDF rejected with 400');

    // 10. User isolation (User B blocked from User A OCR GET / POST / retry)
    const bGetOcr = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, { cookie: cookieB });
    assert.equal(bGetOcr.status, 404);
    const bPostOcr = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, {
      method: 'POST',
      cookie: cookieB,
      body: {},
    });
    assert.equal(bPostOcr.status, 404);
    pass('10. User isolation', 'User B blocked (404) from User A OCR status and execution endpoints');

    // 11. Duplicate concurrent OCR jobs prevented (409)
    await DocumentRecord.updateOne(
      { _id: mixedJson.documentId },
      { $set: { 'ocrJob.status': 'PROCESSING' } }
    );
    const concurrentRes = await apiJson(`/vision/document/${mixedJson.documentId}/ocr`, {
      method: 'POST',
      cookie: cookieA,
      body: { pages: [2] },
    });
    assert.equal(concurrentRes.status, 409);
    await DocumentRecord.updateOne(
      { _id: mixedJson.documentId },
      { $set: { 'ocrJob.status': 'COMPLETED' } }
    );
    pass('11. Concurrent OCR lock', 'Duplicate simultaneous OCR execution blocked with 409 OCR_ALREADY_RUNNING');

    // 12. Deterministic OCR failure & retry recovery
    const retryPdf = buildFixturePdf([
      { type: 'native', text: 'Native Page One Stays Safe During OCR Failure And Retry.' },
      { type: 'scanned', text: 'RETRY SUCCESS 7788' },
    ]);
    const retryDoc = await DocumentRecord.create({
      user: userAId,
      fileName: 'retry_test.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      fileSizeBytes: retryPdf.length,
      processingStatus: 'NEEDS_OCR',
      extractionStatus: 'PARTIAL_OCR_NEEDED',
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Native Page One Stays Safe During OCR Failure And Retry.', extractionMethod: 'TEXT', charCount: 56, needsOcr: false, ocrStatus: 'SKIPPED' },
        { pageNumber: 2, text: '', extractionMethod: 'NONE', charCount: 0, needsOcr: true, ocrStatus: 'PENDING' },
      ],
      ocrPageNumbers: [2],
      ocrJob: { status: 'PENDING', totalTargetPages: 1 },
    });

    // Inject mock failure on first OCR attempt
    const failRun = await executeDocumentOcrJob({
      documentId: retryDoc._id.toString(),
      userId: userAId,
      overridePdfBuffer: retryPdf,
      customRecognizerFactory: async ({ pageNumber }) => ({
        pageNumber,
        status: 'FAILED',
        text: '',
        confidence: null,
        durationMs: 12,
        error: 'Simulated worker timeout',
      }),
    });
    assert.equal(failRun.document.ocrJob.status, 'FAILED');
    assert.equal(failRun.document.pages[1].ocrStatus, 'FAILED');
    assert.match(failRun.document.pages[0].text, /Native Page One Stays Safe/);

    // Now retry using real Tesseract OCR via runWithOcrWorker cleanly
    let retryOutcome;
    await runWithOcrWorker('eng', async (realRec) => {
      retryOutcome = await executeDocumentOcrJob({
        documentId: retryDoc._id.toString(),
        userId: userAId,
        retryOnly: true,
        overridePdfBuffer: retryPdf,
        customRecognizerFactory: realRec,
      });
    });
    assert.equal(retryOutcome.document.ocrJob.status, 'COMPLETED');
    assert.equal(retryOutcome.document.pages[1].ocrStatus, 'COMPLETED');
    assert.match(retryOutcome.document.pages[1].text.toUpperCase(), /7788|RETRY/);
    pass('12. OCR failure & retry recovery', 'Page failure preserved Page 1 native text; retry recovered Page 2 via real OCR');

    // 14. Large document processing page limit
    const manyPages = Array.from({ length: 22 }, (_, i) => ({
      type: 'blank',
      idx: i,
    }));
    const bigPdf = buildFixturePdf(manyPages);
    await assert.rejects(
      () =>
        renderSelectedPdfPages({
          pdfBuffer: bigPdf,
          pageNumbers: Array.from({ length: 22 }, (_, i) => i + 1),
        }),
      /exceeding the limit/i
    );
    pass('14. Large document page cap', 'Rejected >20-page OCR batch safely');

    // 13. Temporary file cleanup (zero leftover files in all 3 temp dirs!)
    const [leftDoc, leftFrames, leftStaging] = await Promise.all([
      fs.readdir(TEMP_DOCUMENT_DIR).catch(() => []),
      fs.readdir(TEMP_OCR_RENDER_DIR).catch(() => []),
      fs.readdir(TEMP_OCR_STAGING_DIR).catch(() => []),
    ]);
    assert.equal(leftDoc.length, 0);
    assert.equal(leftFrames.length, 0);
    assert.equal(leftStaging.length, 0, `Expected 0 OCR staging files after completion, found: ${leftStaging.join(', ')}`);
    pass('13. Temp & staging file cleanup', '0 leftover files in tmp/documents, tmp/ocr-frames, and tmp/ocr-staging');

    // 15, 16 & 17. Regressions (TXT, 7A/7B vision, Phase 4/5/6)
    const txtForm = new FormData();
    txtForm.append('document', new Blob(['Phase 7C-B TXT regression line.'], { type: 'text/plain' }), 'reg.txt');
    const txtRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: txtForm,
    });
    assert.equal(txtRes.status, 201);

    const [visReg, memReg, agentReg, remReg] = await Promise.all([
      apiJson('/vision/history', { cookie: cookieA }),
      apiJson('/memories', { cookie: cookieA }),
      apiJson('/agent/tasks', { cookie: cookieA }),
      apiJson('/reminders', { cookie: cookieA }),
    ]);
    assert.equal(visReg.status, 200);
    assert.equal(memReg.status, 200);
    assert.equal(agentReg.status, 200);
    assert.equal(remReg.status, 200);

    // Pure merger check
    const mergedUnit = mergeNativeAndOcrPages([
      { pageNumber: 2, text: '', ocrText: 'OCR TWO', needsOcr: true, ocrStatus: 'COMPLETED', extractionMethod: 'NONE' },
      { pageNumber: 1, text: 'NATIVE ONE', needsOcr: false, extractionMethod: 'TEXT' },
    ]);
    assert.equal(mergedUnit.pages[0].pageNumber, 1);
    assert.equal(mergedUnit.pages[1].pageNumber, 2);
    assert.match(mergedUnit.extractedText, /\[Page 1\]\nNATIVE ONE\n\n\[Page 2 · OCR\]\nOCR TWO/);
    pass('15, 16 & 17. Cross-phase regressions', 'TXT upload, mergeNativeAndOcrPages ordering, Phase 7A/7B, 4, 5, and 6 APIs passed');

    console.log('\nALL PHASE 7C-B OCR & PAGE PROCESSING TESTS PASSED.');
  } finally {
    if (createdUserIds.length > 0) {
      await Promise.all([
        DocumentRecord.deleteMany({ user: { $in: createdUserIds } }),
        Memory.deleteMany({ user: { $in: createdUserIds } }),
        AgentTask.deleteMany({ user: { $in: createdUserIds } }),
        Reminder.deleteMany({ user: { $in: createdUserIds } }),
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
