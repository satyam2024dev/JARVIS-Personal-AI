import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import DocumentRecord, { DOCUMENT_FILE_TYPES } from '../models/DocumentRecord.js';
import {
  cleanupTempDocument,
  extractDocumentContent,
  validateDocumentFile,
} from '../services/documentProcessingService.js';
import { executeDocumentOcrJob } from '../services/documentOcrService.js';
import { answerDocumentQuestion } from '../services/documentQAService.js';
import {
  createEmptyStructuredExtraction,
  extractDocumentStructuredData,
} from '../services/documentStructuredExtractionService.js';
import { generateDocumentSummary } from '../services/documentSummarizationService.js';
import { cleanupOcrStaging, stagePdfForOcr } from '../services/pdfPageRendererService.js';

/**
 * POST /api/vision/document/upload
 * Validates, extracts (PDF/DOCX/TXT), persists normalized DocumentRecord without keeping raw binary,
 * and cleans up temp upload files unconditionally.
 */
export async function uploadAndExtractDocument(req, res, next) {
  const tempPath = req.file?.path || null;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'A document file (PDF, DOCX, or TXT) is required in field "document".',
      });
    }

    const buffer = req.file.buffer || (await fs.readFile(req.file.path));

    let validatedMeta;
    try {
      validatedMeta = await validateDocumentFile({
        buffer,
        originalName: req.file.originalname,
        declaredMimeType: req.file.mimetype,
      });
    } catch (validationErr) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOCUMENT_FILE',
        message: validationErr.message,
      });
    }

    let extracted;
    try {
      extracted = await extractDocumentContent(buffer, validatedMeta.fileType);
    } catch (extractErr) {
      return res.status(422).json({
        success: false,
        code: 'DOCUMENT_EXTRACTION_FAILED',
        message: extractErr?.message || 'Unable to parse or extract contents from this document.',
      });
    }

    const normalizedPages = (extracted.pages || []).map((p) => ({
      ...p,
      ocrStatus: p.needsOcr ? 'PENDING' : 'SKIPPED',
    }));

    const doc = await DocumentRecord.create({
      user: req.user._id,
      fileName: validatedMeta.fileName,
      fileType: validatedMeta.fileType,
      mimeType: validatedMeta.mimeType,
      fileSizeBytes: validatedMeta.fileSizeBytes,
      fileHash: validatedMeta.fileHash,
      processingStatus: extracted.processingStatus,
      extractionStatus: extracted.extractionStatus,
      pageCount: extracted.pageCount,
      metadata: extracted.metadata,
      pages: normalizedPages,
      sections: extracted.sections,
      tables: extracted.tables,
      ocrPageNumbers: extracted.ocrPageNumbers,
      ocrJob: {
        status: extracted.ocrPageNumbers.length > 0 ? 'PENDING' : 'IDLE',
        totalTargetPages: extracted.ocrPageNumbers.length,
      },
      extractedText: extracted.extractedText,
    });

    if (validatedMeta.fileType === 'PDF' && extracted.ocrPageNumbers.length > 0) {
      await stagePdfForOcr(doc._id.toString(), buffer);
    }

    return res.status(201).json({
      success: true,
      documentId: doc._id.toString(),
      document: doc.toDetailJSON({ includeExtractedText: true }),
    });
  } catch (err) {
    return next(err);
  } finally {
    if (tempPath) {
      await cleanupTempDocument(tempPath);
    }
  }
}

/**
 * GET /api/vision/document
 * Lists authenticated user's uploaded documents with optional ?fileType=PDF|DOCX|TXT filter.
 */
export async function listDocuments(req, res, next) {
  try {
    const { fileType, limit = '30' } = req.query || {};
    const filter = { user: req.user._id };

    if (fileType && String(fileType).trim().toUpperCase() !== 'ALL') {
      const normalized = String(fileType).trim().toUpperCase();
      if (!DOCUMENT_FILE_TYPES.includes(normalized)) {
        return res.status(400).json({
          success: false,
          message: `Invalid fileType filter. Allowed: ${DOCUMENT_FILE_TYPES.join(', ')}`,
        });
      }
      filter.fileType = normalized;
    }

    const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 30));
    const docs = await DocumentRecord.find(filter).sort({ createdAt: -1 }).limit(safeLimit);

    return res.status(200).json({
      success: true,
      count: docs.length,
      documents: docs.map((d) => d.toSummaryJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/vision/document/:id
 */
export async function getDocumentById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOne({ _id: id, user: req.user._id }).select(
      '+extractedText'
    );
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      document: doc.toDetailJSON({ includeExtractedText: true }),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/vision/document/:id
 */
export async function deleteDocument(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const deleted = await DocumentRecord.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    await cleanupOcrStaging(id);

    return res.status(200).json({
      success: true,
      id: deleted._id.toString(),
      message: 'Document and derived data deleted.',
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/vision/document/:id/ocr
 * Runs OCR on needsOcr or explicitly requested PDF pages.
 */
export async function runDocumentOcr(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const { pages = null, scale = 2.0, language = 'eng' } = req.body || {};
    if (pages !== null && !Array.isArray(pages)) {
      return res.status(400).json({ success: false, message: '"pages" must be an array of page numbers.' });
    }

    const result = await executeDocumentOcrJob({
      documentId: id,
      userId: req.user._id,
      requestedPages: pages,
      scale,
      language,
      retryOnly: false,
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      skipped: Boolean(result.skipped),
      reason: result.reason || null,
      document: result.document,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'OCR_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * GET /api/vision/document/:id/ocr
 * Returns OCR status, progress, per-page confidence/duration/errors, and retry status.
 */
export async function getDocumentOcrStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOne({ _id: id, user: req.user._id });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    const ocrPages = (doc.pages || []).map((p) => ({
      pageNumber: p.pageNumber,
      needsOcr: Boolean(p.needsOcr),
      extractionMethod: p.extractionMethod,
      ocrStatus: p.ocrStatus,
      ocrConfidence: p.ocrConfidence ?? null,
      ocrDurationMs: p.ocrDurationMs ?? null,
      ocrError: p.ocrError || null,
      ocrCompletedAt: p.ocrCompletedAt || null,
      charCount: p.charCount || 0,
    }));

    const failedPages = ocrPages.filter((p) => p.ocrStatus === 'FAILED').map((p) => p.pageNumber);
    const pendingPages = ocrPages
      .filter((p) => p.needsOcr && p.ocrStatus === 'PENDING')
      .map((p) => p.pageNumber);

    return res.status(200).json({
      success: true,
      documentId: doc._id.toString(),
      fileType: doc.fileType,
      processingStatus: doc.processingStatus,
      extractionStatus: doc.extractionStatus,
      pageCount: doc.pageCount,
      ocrJob: doc.ocrJob || { status: 'IDLE' },
      ocrPageNumbers: doc.ocrPageNumbers || [],
      canRetry: failedPages.length > 0 || pendingPages.length > 0,
      failedPages,
      pendingPages,
      pages: ocrPages,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/vision/document/:id/ocr/retry
 * Retries OCR only for FAILED or remaining PENDING PDF pages.
 */
export async function retryDocumentOcr(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const { pages = null, scale = 2.0, language = 'eng' } = req.body || {};
    if (pages !== null && !Array.isArray(pages)) {
      return res.status(400).json({ success: false, message: '"pages" must be an array of page numbers.' });
    }

    const result = await executeDocumentOcrJob({
      documentId: id,
      userId: req.user._id,
      requestedPages: pages,
      scale,
      language,
      retryOnly: true,
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      skipped: Boolean(result.skipped),
      reason: result.reason || null,
      document: result.document,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'OCR_RETRY_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * POST /api/vision/document/:id/summarize
 * Generates or regenerates a structured hierarchical Gemini summary for a user-owned document.
 */
export async function summarizeDocument(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const { summaryType = 'DETAILED' } = req.body || {};
    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await generateDocumentSummary({
      documentId: id,
      userId: req.user._id,
      summaryType,
      signal: abortController.signal,
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      summary: result.summary,
      chunkStats: result.chunkStats,
      document: result.document,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'SUMMARY_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * GET /api/vision/document/:id/summary
 * Returns the persisted summary status and content for a user-owned document.
 */
export async function getDocumentSummary(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOne({ _id: id, user: req.user._id });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      documentId: doc._id.toString(),
      fileName: doc.fileName,
      fileType: doc.fileType,
      pageCount: doc.pageCount,
      summary: doc.summary || { status: 'IDLE' },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/vision/document/:id/ask
 * Answers a grounded question against a user-owned document using retrieval + Gemini Q&A.
 */
export async function askDocumentQuestion(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const { question, conversationHistory } = req.body || {};
    if (conversationHistory !== undefined && !Array.isArray(conversationHistory)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_CONVERSATION_HISTORY',
        message: 'conversationHistory must be an array of message turns.',
      });
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await answerDocumentQuestion({
      documentId: id,
      userId: req.user._id,
      question,
      conversationHistory: conversationHistory || [],
      signal: abortController.signal,
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      answer: result.answer,
      sourcePageReferences: result.sourcePageReferences,
      supportingEvidence: result.supportingEvidence,
      confidence: result.confidence,
      insufficientInformation: result.insufficientInformation,
      retrievedPages: result.retrievedPages,
      qaEntry: result.qaEntry,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'DOCUMENT_QA_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * GET /api/vision/document/:id/qa/history
 * Returns bounded persisted Q&A history for a user-owned document.
 */
export async function getDocumentQaHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOne({ _id: id, user: req.user._id });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      documentId: doc._id.toString(),
      fileName: doc.fileName,
      history: doc.qaHistory || [],
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/vision/document/:id/qa/history
 * Clears persisted Q&A history for a user-owned document.
 */
export async function clearDocumentQaHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOneAndUpdate(
      { _id: id, user: req.user._id },
      { $set: { qaHistory: [], qaExchanges: [] } },
      { returnDocument: 'after' }
    );
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      documentId: doc._id.toString(),
      message: 'Document Q&A history cleared.',
      history: [],
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/vision/document/:id/extract
 * Extracts structured entities, dates, metrics, definitions, action items, tables, and key-values
 * for a user-owned document using bounded chunk processing and strict validation.
 */
export async function extractStructuredDocument(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const { categories } = req.body || {};
    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await extractDocumentStructuredData({
      documentId: id,
      userId: req.user._id,
      categories,
      signal: abortController.signal,
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      documentId: id,
      structuredExtraction: result.structuredExtraction,
      chunkStats: result.chunkStats,
      document: result.document,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'DOCUMENT_EXTRACTION_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * GET /api/vision/document/:id/extraction
 * Returns persisted structured extraction status and categorized records for a user-owned document.
 */
export async function getDocumentExtraction(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const doc = await DocumentRecord.findOne({ _id: id, user: req.user._id });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    return res.status(200).json({
      success: true,
      documentId: doc._id.toString(),
      fileName: doc.fileName,
      fileType: doc.fileType,
      pageCount: doc.pageCount,
      structuredExtraction: doc.structuredExtraction || createEmptyStructuredExtraction(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/vision/document/:id/extraction
 * Resets persisted structured extraction data for a user-owned document unless an extraction job is active.
 */
export async function clearDocumentExtraction(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid document ID.' });
    }

    const empty = createEmptyStructuredExtraction();
    const updated = await DocumentRecord.findOneAndUpdate(
      {
        _id: id,
        user: req.user._id,
        'structuredExtraction.status': { $ne: 'PROCESSING' },
      },
      { $set: { structuredExtraction: empty } },
      { returnDocument: 'after' }
    );

    if (!updated) {
      const existing = await DocumentRecord.findOne({ _id: id, user: req.user._id });
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Document not found.' });
      }
      return res.status(409).json({
        success: false,
        code: 'EXTRACTION_ALREADY_RUNNING',
        message: 'Cannot clear structured extraction while an extraction job is currently running.',
      });
    }

    return res.status(200).json({
      success: true,
      documentId: updated._id.toString(),
      message: 'Structured document extraction cleared.',
      structuredExtraction: updated.structuredExtraction,
    });
  } catch (err) {
    return next(err);
  }
}
