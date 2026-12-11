import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import {
  askDocumentQuestion,
  clearDocumentExtraction,
  clearDocumentQaHistory,
  deleteDocument,
  extractStructuredDocument,
  getDocumentById,
  getDocumentExtraction,
  getDocumentOcrStatus,
  getDocumentQaHistory,
  getDocumentSummary,
  listDocuments,
  retryDocumentOcr,
  runDocumentOcr,
  summarizeDocument,
  uploadAndExtractDocument,
} from '../controllers/documentController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  MAX_DOCUMENT_BYTES,
  TEMP_DOCUMENT_DIR,
  cleanupTempDocument,
  ensureTempDocumentDir,
} from '../services/documentProcessingService.js';

const router = express.Router();

ensureTempDocumentDir();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempDocumentDir();
    cb(null, TEMP_DOCUMENT_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const uploadDocument = multer({
  storage,
  limits: {
    fileSize: MAX_DOCUMENT_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext && !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
      const err = new Error('Unsupported document format. Allowed: .pdf, .docx, .txt.');
      err.statusCode = 400;
      err.code = 'UNSUPPORTED_DOCUMENT_TYPE';
      return cb(err, false);
    }
    return cb(null, true);
  },
});

function handleDocumentUploadMiddleware(req, res, next) {
  uploadDocument.single('document')(req, res, async (err) => {
    if (!err) return next();
    if (req.file?.path) {
      await cleanupTempDocument(req.file.path);
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          success: false,
          code: 'DOCUMENT_TOO_LARGE',
          message: `Uploaded document exceeds the ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))} MB limit.`,
        });
      }
      return res.status(400).json({
        success: false,
        code: err.code || 'DOCUMENT_UPLOAD_ERROR',
        message: err.message,
      });
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code || 'INVALID_DOCUMENT_UPLOAD',
      message: err.message || 'Invalid document upload.',
    });
  });
}

const docMutationLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many document upload requests. Please slow down briefly.',
});

const docReadLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many document history requests. Please slow down briefly.',
});

const docOcrLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many OCR processing requests. Please wait a minute before trying again.',
});

const docSummaryLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many document summarization requests. Please wait a minute before trying again.',
});

const docQaLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 25,
  message: 'Too many document question requests. Please wait a minute before trying again.',
});

const docExtractionLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many structured extraction requests. Please wait a minute before trying again.',
});

router.use(protect);

router.post('/upload', docMutationLimiter, handleDocumentUploadMiddleware, uploadAndExtractDocument);
router.get('/', docReadLimiter, listDocuments);
router.get('/:id', docReadLimiter, getDocumentById);
router.delete('/:id', docMutationLimiter, deleteDocument);
router.post('/:id/ocr', docOcrLimiter, runDocumentOcr);
router.get('/:id/ocr', docReadLimiter, getDocumentOcrStatus);
router.post('/:id/ocr/retry', docOcrLimiter, retryDocumentOcr);
router.post('/:id/summarize', docSummaryLimiter, summarizeDocument);
router.get('/:id/summary', docReadLimiter, getDocumentSummary);
router.post('/:id/ask', docQaLimiter, askDocumentQuestion);
router.get('/:id/qa/history', docReadLimiter, getDocumentQaHistory);
router.delete('/:id/qa/history', docMutationLimiter, clearDocumentQaHistory);
router.post('/:id/extract', docExtractionLimiter, extractStructuredDocument);
router.get('/:id/extraction', docReadLimiter, getDocumentExtraction);
router.delete('/:id/extraction', docMutationLimiter, clearDocumentExtraction);

export default router;
