import DocumentRecord from '../models/DocumentRecord.js';
import { DEFAULT_DOCUMENT_LOCK_LEASE_MS } from './documentRecoveryService.js';
import {
  MAX_OCR_PAGES_PER_JOB,
  cleanupOcrStaging,
  normalizeRenderScale,
  readStagedPdfForOcr,
  renderSelectedPdfPages,
} from './pdfPageRendererService.js';
import { runWithOcrWorker, validateOcrLanguage } from './ocrService.js';

/**
 * Merges native PDF extraction and OCR results per page cleanly:
 * - Preserves sufficient native text untouched.
 * - Uses OCR-derived text for scanned/low-text pages and tags boundaries clearly (`[Page N · OCR]`).
 * - Maintains strict ascending page order and avoids duplicate text.
 */
export function mergeNativeAndOcrPages(pages = []) {
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const mergedChunks = [];
  const remainingOcrPages = [];

  for (const page of sorted) {
    const hasNative = !page.needsOcr && page.extractionMethod === 'TEXT' && (page.text || '').trim().length > 0;

    if (hasNative && page.ocrStatus !== 'COMPLETED') {
      // Preserve native text intact
      page.ocrStatus = 'SKIPPED';
      mergedChunks.push(`[Page ${page.pageNumber}]\n${page.text.trim()}`);
      continue;
    }

    if (page.ocrStatus === 'COMPLETED') {
      const ocrText = (page.ocrText || '').trim();
      const existingNative = (page.text || '').trim();

      let combined = ocrText;
      if (existingNative && ocrText && !ocrText.includes(existingNative) && !existingNative.includes(ocrText)) {
        combined = `${existingNative}\n${ocrText}`;
      } else if (!ocrText && existingNative) {
        combined = existingNative;
      }

      page.text = combined;
      page.charCount = combined.length;
      page.extractionMethod = combined ? 'OCR' : page.extractionMethod;
      page.needsOcr = false;

      if (combined) {
        mergedChunks.push(`[Page ${page.pageNumber} · OCR]\n${combined}`);
      }
      continue;
    }

    // Pending or failed OCR page
    if (page.needsOcr) {
      remainingOcrPages.push(page.pageNumber);
    }
    if ((page.text || '').trim()) {
      mergedChunks.push(`[Page ${page.pageNumber}]\n${page.text.trim()}`);
    }
  }

  const extractedText = mergedChunks.join('\n\n').trim();
  const wordCount = extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0;

  return {
    pages: sorted,
    extractedText,
    remainingOcrPages,
    wordCount,
    charCount: extractedText.length,
  };
}

function resolveTargetPages(doc, { requestedPages = null, retryOnly = false } = {}) {
  if (Array.isArray(requestedPages) && requestedPages.length > 0) {
    const validated = Array.from(
      new Set(
        requestedPages.map((n) => Number(n))
      )
    );

    for (const pageNum of validated) {
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > doc.pageCount) {
        const err = new Error(
          `Invalid page number ${pageNum}. Document has ${doc.pageCount} page(s) (1..${doc.pageCount}).`
        );
        err.statusCode = 400;
        err.code = 'INVALID_PAGE_NUMBER';
        throw err;
      }
    }

    if (validated.length > MAX_OCR_PAGES_PER_JOB) {
      const err = new Error(
        `Cannot OCR more than ${MAX_OCR_PAGES_PER_JOB} pages in a single request.`
      );
      err.statusCode = 400;
      err.code = 'OCR_PAGE_LIMIT_EXCEEDED';
      throw err;
    }

    if (retryOnly) {
      return validated.filter((pNum) => {
        const p = doc.pages.find((item) => item.pageNumber === pNum);
        return p && ['FAILED', 'PENDING'].includes(p.ocrStatus);
      });
    }
    return validated.sort((a, b) => a - b);
  }

  if (retryOnly) {
    return doc.pages
      .filter((p) => p.ocrStatus === 'FAILED' || (p.needsOcr && p.ocrStatus === 'PENDING'))
      .map((p) => p.pageNumber)
      .slice(0, MAX_OCR_PAGES_PER_JOB);
  }

  return doc.pages
    .filter((p) => p.needsOcr && p.ocrStatus !== 'COMPLETED')
    .map((p) => p.pageNumber)
    .slice(0, MAX_OCR_PAGES_PER_JOB);
}

/**
 * Orchestrates OCR for eligible/selected PDF pages using atomic DB concurrency lock,
 * bounded page rendering, Tesseract worker recognition, and native/OCR merging.
 */
export async function executeDocumentOcrJob({
  documentId,
  userId,
  requestedPages = null,
  scale = 2.0,
  language = 'eng',
  retryOnly = false,
  overridePdfBuffer = null,
  customRecognizerFactory = null,
} = {}) {
  const safeLang = validateOcrLanguage(language);
  const safeScale = normalizeRenderScale(scale);

  const initialDoc = await DocumentRecord.findOne({ _id: documentId, user: userId }).select(
    '+extractedText'
  );
  if (!initialDoc) {
    return { found: false };
  }

  if (initialDoc.fileType !== 'PDF') {
    const err = new Error('OCR is only applicable to PDF documents.');
    err.statusCode = 400;
    err.code = 'OCR_NOT_APPLICABLE';
    throw err;
  }

  const staleLockCutoff = new Date(Date.now() - DEFAULT_DOCUMENT_LOCK_LEASE_MS);
  if (
    initialDoc.ocrJob?.status === 'PROCESSING' &&
    (!initialDoc.ocrJob?.startedAt || new Date(initialDoc.ocrJob.startedAt) >= staleLockCutoff)
  ) {
    const err = new Error('OCR processing is already running for this document.');
    err.statusCode = 409;
    err.code = 'OCR_ALREADY_RUNNING';
    throw err;
  }

  const targetPages = resolveTargetPages(initialDoc, { requestedPages, retryOnly });
  if (targetPages.length === 0) {
    return {
      found: true,
      skipped: true,
      reason: retryOnly
        ? 'No failed or pending OCR pages require retry.'
        : 'All document pages already contain sufficient extracted text; OCR is not needed.',
      document: initialDoc.toDetailJSON({ includeExtractedText: true }),
    };
  }

  // Acquire atomic document-level OCR lock preventing duplicate simultaneous jobs (auto-reclaiming stale locks)
  const lockedDoc = await DocumentRecord.findOneAndUpdate(
    {
      _id: documentId,
      user: userId,
      $or: [
        { 'ocrJob.status': { $ne: 'PROCESSING' } },
        { 'ocrJob.startedAt': { $lt: staleLockCutoff } },
      ],
    },
    {
      $set: {
        'ocrJob.status': 'PROCESSING',
        'ocrJob.language': safeLang,
        'ocrJob.scale': safeScale,
        'ocrJob.totalTargetPages': targetPages.length,
        'ocrJob.completedPages': 0,
        'ocrJob.failedPages': 0,
        'ocrJob.startedAt': new Date(),
        'ocrJob.completedAt': null,
        'ocrJob.errorMessage': null,
      },
    },
    { returnDocument: 'after' }
  ).select('+extractedText');

  if (!lockedDoc) {
    const err = new Error('OCR processing is already active for this document.');
    err.statusCode = 409;
    err.code = 'OCR_ALREADY_RUNNING';
    throw err;
  }

  try {
    let pdfBuffer = overridePdfBuffer;
    if (!pdfBuffer) {
      try {
        pdfBuffer = await readStagedPdfForOcr(documentId);
      } catch {
        const err = new Error(
          'Source PDF for OCR is no longer staged. Re-upload the PDF or include the PDF file to run OCR.'
        );
        err.statusCode = 400;
        err.code = 'OCR_SOURCE_UNAVAILABLE';
        throw err;
      }
    }

    for (const p of lockedDoc.pages) {
      if (targetPages.includes(p.pageNumber)) {
        p.ocrStatus = 'PROCESSING';
        p.ocrError = null;
      }
    }
    await lockedDoc.save();

    let completedCount = 0;
    let failedCount = 0;

    const executeRecognitionPass = async (recognizeFn) => {
      await renderSelectedPdfPages({
        pdfBuffer,
        pageNumbers: targetPages,
        scale: safeScale,
        onPageRendered: async ({ pageNumber, buffer }) => {
          const outcome = await recognizeFn({ pageNumber, imageBuffer: buffer });
          const targetPage = lockedDoc.pages.find((p) => p.pageNumber === pageNumber);
          if (!targetPage) return;

          if (outcome.status === 'COMPLETED') {
            completedCount += 1;
            targetPage.ocrStatus = 'COMPLETED';
            targetPage.ocrText = outcome.text;
            targetPage.ocrConfidence = outcome.confidence;
            targetPage.ocrDurationMs = outcome.durationMs;
            targetPage.ocrError = null;
            targetPage.ocrCompletedAt = outcome.completedAt || new Date();
          } else {
            failedCount += 1;
            targetPage.ocrStatus = 'FAILED';
            targetPage.ocrDurationMs = outcome.durationMs ?? null;
            targetPage.ocrError = outcome.error || 'OCR recognition failed on this page.';
          }
        },
      });
    };

    if (typeof customRecognizerFactory === 'function') {
      await executeRecognitionPass(customRecognizerFactory);
    } else {
      await runWithOcrWorker(safeLang, executeRecognitionPass);
    }

    const merged = mergeNativeAndOcrPages(lockedDoc.pages);
    lockedDoc.pages = merged.pages;
    lockedDoc.extractedText = merged.extractedText;
    lockedDoc.ocrPageNumbers = merged.remainingOcrPages;
    lockedDoc.metadata = {
      ...(lockedDoc.metadata || {}),
      wordCount: merged.wordCount,
      charCount: merged.charCount,
    };

    const finalJobStatus =
      failedCount > 0 && completedCount === 0
        ? 'FAILED'
        : failedCount > 0 || merged.remainingOcrPages.length > 0
          ? 'PARTIAL'
          : 'COMPLETED';

    lockedDoc.processingStatus =
      merged.remainingOcrPages.length === 0 ? 'EXTRACTED' : 'NEEDS_OCR';
    lockedDoc.extractionStatus =
      merged.remainingOcrPages.length === 0 ? 'COMPLETE' : 'PARTIAL_OCR_NEEDED';

    lockedDoc.ocrJob = {
      status: finalJobStatus,
      language: safeLang,
      scale: safeScale,
      totalTargetPages: targetPages.length,
      completedPages: completedCount,
      failedPages: failedCount,
      startedAt: lockedDoc.ocrJob.startedAt,
      completedAt: new Date(),
      errorMessage:
        failedCount > 0 ? `${failedCount} page(s) failed OCR recognition and can be retried.` : null,
    };

    await lockedDoc.save();

    if (merged.remainingOcrPages.length === 0 && failedCount === 0) {
      await cleanupOcrStaging(documentId);
    }

    return {
      found: true,
      skipped: false,
      document: lockedDoc.toDetailJSON({ includeExtractedText: true }),
    };
  } catch (err) {
    await DocumentRecord.updateOne(
      { _id: documentId, user: userId },
      {
        $set: {
          'ocrJob.status': 'FAILED',
          'ocrJob.completedAt': new Date(),
          'ocrJob.errorMessage': err?.message || 'OCR job failed unexpectedly.',
        },
      }
    ).catch(() => {});
    throw err;
  }
}
