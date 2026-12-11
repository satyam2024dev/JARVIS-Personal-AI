import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import visionRoutes from './routes/visionRoutes.js';
import User from './models/User.js';
import DocumentRecord from './models/DocumentRecord.js';
import { TEMP_DOCUMENT_DIR } from './services/documentProcessingService.js';

const TEST_PORT = 5064;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

/**
 * Generates a valid 2-page PDF binary in memory:
 * - Page 1 contains extractable text (> 35 chars)
 * - Page 2 has no text stream (simulates a scanned page needing OCR in 7C-B)
 */
function buildTwoPageTestPdfBuffer() {
  const page1Stream = 'BT\n/F1 14 Tf\n50 720 Td\n(JARVIS Phase 7C PDF Extraction Verification Page One.) Tj\nET\n';
  const page2Stream = 'q\n0 0 100 100 re\nf\nQ\n';

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 7 0 R >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(page1Stream)} >>\nstream\n${page1Stream}endstream\nendobj\n`,
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `7 0 obj\n<< /Length ${Buffer.byteLength(page2Stream)} >>\nstream\n${page2Stream}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

/**
 * Generates a valid OOXML DOCX buffer with Heading 1, Paragraph, and 2x2 Table.
 */
async function buildTestDocxBuffer() {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Project Milestones</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Phase 7C extracts DOCX paragraphs and tables cleanly.</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Module</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Status</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Document Extraction</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Verified</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildFakeZipBuffer() {
  const zip = new JSZip();
  zip.file('not_a_docx.txt', 'sneaky archive');
  return zip.generateAsync({ type: 'nodebuffer' });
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
      body: { name: 'Doc Operator A', email: `d7ca_a_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    const cookieA = extractCookieHeader(regA.setCookies);
    createdUserIds.push(regA.data.user.id);

    const regB = await apiJson('/auth/register', {
      method: 'POST',
      body: { name: 'Doc Operator B', email: `d7ca_b_${runId}@test.local`, password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    const cookieB = extractCookieHeader(regB.setCookies);
    createdUserIds.push(regB.data.user.id);

    // 1. Unauthorized rejection
    const unauth = await apiJson('/vision/document');
    assert.equal(unauth.status, 401);
    pass('1. Auth protection', 'Unauthenticated GET /api/vision/document rejected with 401');

    // 2. Signature, extension, binary & oversized validation
    const exeForm = new FormData();
    exeForm.append('document', new Blob(['MZ binary'], { type: 'application/octet-stream' }), 'malware.exe');
    const exeRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: exeForm,
    });
    assert.equal(exeRes.status, 400);

    const spoofPdfForm = new FormData();
    spoofPdfForm.append('document', new Blob(['Plain text claiming to be PDF'], { type: 'application/pdf' }), 'spoof.pdf');
    const spoofPdfRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: spoofPdfForm,
    });
    assert.equal(spoofPdfRes.status, 400);

    const fakeDocxZip = await buildFakeZipBuffer();
    const fakeDocxForm = new FormData();
    fakeDocxForm.append(
      'document',
      new Blob([fakeDocxZip], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'fake.docx'
    );
    const fakeDocxRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: fakeDocxForm,
    });
    assert.equal(fakeDocxRes.status, 400);

    const nulTxtForm = new FormData();
    nulTxtForm.append('document', new Blob([Buffer.from([0x4d, 0x5a, 0x00, 0x01])], { type: 'text/plain' }), 'binary.txt');
    const nulTxtRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: nulTxtForm,
    });
    assert.equal(nulTxtRes.status, 400);

    const oversizedBuf = Buffer.alloc(15 * 1024 * 1024 + 1024, 0x41);
    const bigForm = new FormData();
    bigForm.append('document', new Blob([oversizedBuf], { type: 'text/plain' }), 'huge.txt');
    const bigRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: bigForm,
    });
    assert.equal(bigRes.status, 413);
    pass('2. File validation & upload limits', 'Rejected .exe, spoofed .pdf, non-DOCX zip, NUL .txt (400) and >15MB (413)');

    // 3. Multi-page PDF upload & extraction + OCR candidate page detection
    const pdfBuf = buildTwoPageTestPdfBuffer();
    const pdfForm = new FormData();
    pdfForm.append('document', new Blob([pdfBuf], { type: 'application/pdf' }), 'jarvis_report.pdf');
    const pdfRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: pdfForm,
    });
    const pdfJson = await pdfRes.json();
    assert.equal(pdfRes.status, 201, `Expected 201 PDF, got ${pdfRes.status}: ${pdfJson?.message}`);
    assert.equal(pdfJson.document.fileType, 'PDF');
    assert.equal(pdfJson.document.pageCount, 2);
    assert.match(pdfJson.document.pages[0].text, /JARVIS Phase 7C PDF Extraction Verification Page One/);
    assert.equal(pdfJson.document.pages[1].needsOcr, true);
    assert.deepEqual(pdfJson.document.ocrPageNumbers, [2]);
    assert.equal(pdfJson.document.processingStatus, 'NEEDS_OCR');
    pass('3. PDF upload, page boundaries & low-text OCR flagging', '2 pages parsed cleanly; page 1 extracted, page 2 flagged in ocrPageNumbers=[2]');

    // 4. DOCX upload, paragraph/heading & table extraction
    const docxBuf = await buildTestDocxBuffer();
    const docxForm = new FormData();
    docxForm.append(
      'document',
      new Blob([docxBuf], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'milestones.docx'
    );
    const docxRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: docxForm,
    });
    const docxJson = await docxRes.json();
    assert.equal(docxRes.status, 201, `Expected 201 DOCX, got ${docxRes.status}: ${docxJson?.message}`);
    assert.equal(docxJson.document.fileType, 'DOCX');
    assert.match(docxJson.document.extractedText, /Phase 7C extracts DOCX paragraphs and tables cleanly/);
    assert.equal(docxJson.document.sections.length, 1);
    assert.equal(docxJson.document.sections[0].heading, 'Project Milestones');
    assert.equal(docxJson.document.tables.length, 1);
    assert.deepEqual(docxJson.document.tables[0].headers, ['Module', 'Status']);
    assert.deepEqual(docxJson.document.tables[0].rows[0], ['Document Extraction', 'Verified']);
    pass('4. DOCX upload, heading & table extraction', 'Extracted Heading1, paragraph, and 2x2 table cleanly');

    // 5. UTF-8 TXT upload & extraction
    const txtContent = '# Jarvis Architecture Notes\nUTF-8 symbols: ₹, €, λ.\nAll streams verified.';
    const txtForm = new FormData();
    txtForm.append('document', new Blob([txtContent], { type: 'text/plain' }), 'notes.txt');
    const txtRes = await fetch(`${BASE_URL}/vision/document/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: txtForm,
    });
    const txtJson = await txtRes.json();
    assert.equal(txtRes.status, 201);
    assert.equal(txtJson.document.fileType, 'TXT');
    assert.equal(txtJson.document.sections[0].heading, 'Jarvis Architecture Notes');
    assert.match(txtJson.document.extractedText, /UTF-8 symbols: ₹, €, λ/);
    pass('5. UTF-8 TXT extraction', 'Extracted UTF-8 text, line metadata, and markdown heading');

    // 6. List, Get Detail, User Isolation, Delete & 7A/7B Regression
    const listA = await apiJson('/vision/document', { cookie: cookieA });
    assert.equal(listA.status, 200);
    assert.equal(listA.data.count, 3);

    const listDocx = await apiJson('/vision/document?fileType=DOCX', { cookie: cookieA });
    assert.equal(listDocx.data.count, 1);

    const detailA = await apiJson(`/vision/document/${docxJson.documentId}`, { cookie: cookieA });
    assert.equal(detailA.status, 200);
    assert.ok(detailA.data.document.extractedText.length > 0);

    const listB = await apiJson('/vision/document', { cookie: cookieB });
    assert.equal(listB.status, 200);
    assert.equal(listB.data.count, 0);

    const readB = await apiJson(`/vision/document/${pdfJson.documentId}`, { cookie: cookieB });
    assert.equal(readB.status, 404);
    const delB = await apiJson(`/vision/document/${pdfJson.documentId}`, {
      method: 'DELETE',
      cookie: cookieB,
    });
    assert.equal(delB.status, 404);

    const delA = await apiJson(`/vision/document/${pdfJson.documentId}`, {
      method: 'DELETE',
      cookie: cookieA,
    });
    assert.equal(delA.status, 200);

    const visReg = await apiJson('/vision/history', { cookie: cookieA });
    assert.equal(visReg.status, 200);
    pass('6. History, user isolation, delete & 7A/7B route regression', 'User B blocked (404), User A CRUD + /vision/history regression passed');

    // 7. Temp cleanup
    const leftover = await fs.readdir(TEMP_DOCUMENT_DIR).catch(() => []);
    assert.equal(leftover.length, 0, `Leftover temp docs found: ${leftover.join(', ')}`);
    pass('7. Temp file cleanup', '0 leftover files in server/tmp/documents');

    console.log('\nALL PHASE 7C-A DOCUMENT EXTRACTION TESTS PASSED.');
  } finally {
    if (createdUserIds.length > 0) {
      await Promise.all([
        DocumentRecord.deleteMany({ user: { $in: createdUserIds } }),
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
