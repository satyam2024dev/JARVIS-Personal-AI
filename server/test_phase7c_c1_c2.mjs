import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import { connectDB } from './config/db.js';
import DocumentRecord from './models/DocumentRecord.js';
import User from './models/User.js';
import {
  buildDocumentChunks,
  formatPageRange,
  splitLongTextPreservingBoundaries,
  validateSummaryPayload,
} from './services/documentChunkingService.js';

async function runTests() {
  await connectDB();
  let testUser = null;
  const createdDocIds = [];

  const pass = (label, detail = '') => console.log(`PASS: ${label}${detail ? ` — ${detail}` : ''}`);

  try {
    testUser = await User.create({
      name: 'Chunk Test User',
      email: `c7cc1_${Date.now()}@test.local`,
      password: 'Password123!',
    });

    // 1. 7C-C1: DocumentRecord summary defaults, persistence, & invalid enum rejection
    const doc = await DocumentRecord.create({
      user: testUser._id,
      fileName: 'architecture_guide.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      fileSizeBytes: 2450,
      processingStatus: 'EXTRACTED',
      pageCount: 4,
      pages: [
        { pageNumber: 1, text: 'Chapter 1: System Architecture overview and core design.', extractionMethod: 'TEXT', charCount: 54, needsOcr: false, ocrStatus: 'SKIPPED' },
        { pageNumber: 2, text: 'Scanned metrics table and deployment timeline for Q4 2026.', ocrText: 'Scanned metrics table and deployment timeline for Q4 2026.', extractionMethod: 'OCR', charCount: 58, needsOcr: false, ocrStatus: 'COMPLETED' },
        { pageNumber: 3, text: '', extractionMethod: 'NONE', charCount: 0, needsOcr: true, ocrStatus: 'PENDING' },
        { pageNumber: 4, text: 'Conclusion: Monitor latency and enforce zero-trust isolation.', extractionMethod: 'TEXT', charCount: 61, needsOcr: false, ocrStatus: 'SKIPPED' },
      ],
      sections: [
        { level: 1, heading: 'System Architecture', pageNumber: 1 },
        { level: 1, heading: 'Conclusion', pageNumber: 4 },
      ],
      tables: [
        {
          pageNumber: 2,
          caption: 'Q4 Targets',
          headers: ['Metric', 'Target'],
          rows: [['Latency', '< 120ms']],
        },
      ],
      extractedText: 'Original native + OCR extracted text.',
    });
    createdDocIds.push(doc._id);

    assert.equal(doc.summary.status, 'IDLE');
    assert.equal(doc.summary.summaryType, 'DETAILED');
    assert.equal(doc.toSummaryJSON().summaryStatus, 'IDLE');

    await assert.rejects(
      () =>
        DocumentRecord.create({
          user: testUser._id,
          fileName: 'bad_enum.txt',
          fileType: 'TXT',
          mimeType: 'text/plain',
          fileSizeBytes: 10,
          'summary.status': 'INVALID_STATUS',
        }),
      /is not a valid enum value/i
    );

    const validatedSummary = validateSummaryPayload(
      {
        shortSummary: 'Architectural overview and Q4 latency targets.',
        detailedSummary: 'Covers design on page 1, scanned metrics on page 2, and conclusions on page 4.',
        sections: [
          { section: 'System Architecture', summary: 'Core overview.', pages: [1, 99] }, // 99 should be stripped!
        ],
        keyPoints: ['Zero-trust isolation', 'Latency < 120ms'],
        importantDates: ['Q4 2026'],
        definitions: [{ term: 'Zero-trust', definition: 'Strict per-user verification.' }],
        actionItems: ['Monitor API latency'],
        technicalConcepts: ['MongoDB Isolation', 'OCR Merging'],
        conclusions: ['Enforce strict isolation'],
        sourcePageReferences: [1, 2, 3, 4, 999], // Empty page 3 and non-existent 999 stripped!
      },
      { validPageNumbers: [1, 2, 4] }
    );

    assert.deepEqual(validatedSummary.sections[0].pages, [1]);
    assert.deepEqual(validatedSummary.sourcePageReferences, [1, 2, 4]);

    doc.summary = {
      ...doc.summary,
      status: 'COMPLETED',
      summaryType: 'DETAILED',
      ...validatedSummary,
      model: 'gemini-3.5-flash-lite',
      processedPageRange: '1-2, 4',
      chunkCount: 1,
      generatedAt: new Date(),
    };
    await doc.save();

    const reloaded = await DocumentRecord.findById(doc._id).select('+extractedText');
    assert.equal(reloaded.summary.status, 'COMPLETED');
    assert.equal(reloaded.summary.technicalConcepts[0], 'MongoDB Isolation');
    assert.equal(reloaded.extractedText, 'Original native + OCR extracted text.', 'Extraction text must remain untouched');
    pass('1. 7C-C1 Summary schema & validation', 'Enum guards, invented page filtering, and extraction preservation verified');

    // 2. 7C-C2 Content chunking: mixed native + OCR + empty page + table preservation
    const chunked = buildDocumentChunks(reloaded.toDetailJSON({ includeExtractedText: true }), {
      maxChars: 2500,
    });
    assert.equal(chunked.chunks.length, 1);
    assert.deepEqual(chunked.stats.processedPageNumbers, [1, 2, 4]);
    assert.deepEqual(chunked.stats.emptyPageNumbers, [3]);
    assert.deepEqual(chunked.stats.ocrPageNumbersIncluded, [2]);
    assert.equal(chunked.stats.processedPageRange, '1-2, 4');
    assert.match(chunked.chunks[0].text, /\[Page 1\]/);
    assert.match(chunked.chunks[0].text, /\[Page 2 · OCR\]/);
    assert.match(chunked.chunks[0].text, /\| Metric \| Target \|/);
    assert.equal(chunked.chunks[0].hasOcrText, true);
    pass('2. 7C-C2 Mixed native/OCR/empty/table chunking', `Chunk stats: pages=${chunked.stats.processedPageRange}, skipped empty=[${chunked.stats.emptyPageNumbers}]`);

    // 3. Long single-page paragraph splitting + multi-chunk boundary preservation
    const paraA = `Paragraph One. ${'Alpha beta gamma delta. '.repeat(35)}`;
    const paraB = `Paragraph Two. ${'Epsilon zeta eta theta. '.repeat(35)}`;
    const longSinglePage = `${paraA}\n\n${paraB}`;
    const splitPieces = splitLongTextPreservingBoundaries(longSinglePage, {
      maxChars: 900,
      overlapChars: 120,
    });
    assert.ok(splitPieces.length >= 2);
    for (const p of splitPieces) {
      assert.ok(p.length <= 900, `Chunk exceeded maxChars: ${p.length}`);
    }

    const longDoc = {
      pages: [
        { pageNumber: 1, text: longSinglePage, extractionMethod: 'TEXT' },
        { pageNumber: 2, text: '# Next Chapter\nFinal thoughts on scaling.', extractionMethod: 'TEXT' },
      ],
      sections: [{ level: 1, heading: 'Next Chapter', pageNumber: 2 }],
      tables: [],
    };
    const longChunked = buildDocumentChunks(longDoc, { maxChars: 900, overlapChars: 100 });
    assert.ok(longChunked.chunks.length >= 3);
    assert.equal(longChunked.chunks[0].pageNumbers[0], 1);
    assert.equal(longChunked.chunks[longChunked.chunks.length - 1].pageNumbers.includes(2), true);
    assert.equal(longChunked.chunks[longChunked.chunks.length - 1].sectionHeadings[0], 'Next Chapter');
    pass('3. Long-document & section-boundary chunking', `Split oversized doc into ${longChunked.chunks.length} bounded chunks with Part labels and headings preserved`);

    // 4. Empty document handling + page range formatter
    const emptyChunked = buildDocumentChunks({ pages: [{ pageNumber: 1, text: '   ' }] });
    assert.equal(emptyChunked.chunks.length, 0);
    assert.equal(emptyChunked.stats.nonEmptyPages, 0);
    assert.equal(formatPageRange([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
    pass('4. Empty document handling & page range formatting', 'Empty doc returned 0 chunks cleanly; range formatting accurate');

    console.log('\nALL PHASE 7C-C1 & 7C-C2 TESTS PASSED.');
  } finally {
    if (createdDocIds.length > 0) {
      await DocumentRecord.deleteMany({ _id: { $in: createdDocIds } });
    }
    if (testUser) {
      await User.deleteOne({ _id: testUser._id });
    }
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
