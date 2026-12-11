import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import {
  clearConversationContext,
  deleteConversation,
  getConversationById,
  getConversations,
  renameConversation,
  sendMessage,
} from '../controllers/chatController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  TEMP_VISION_DIR,
  cleanupTempFile,
  ensureTempVisionDir,
} from '../services/imageProcessingService.js';

const router = Router();

ensureTempVisionDir();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempVisionDir();
    cb(null, TEMP_VISION_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    cb(null, `chat-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const uploadChatImage = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
    fields: 12,
    fieldSize: 32 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
      const err = new Error('Unsupported image format. Allowed: JPEG, JPG, PNG, and WEBP.');
      err.statusCode = 400;
      err.code = 'UNSUPPORTED_MIME_TYPE';
      return cb(err, false);
    }
    return cb(null, true);
  },
});

function optionalChatImageUploadMiddleware(req, res, next) {
  if (!req.is('multipart/form-data')) {
    return next();
  }
  uploadChatImage.single('image')(req, res, async (err) => {
    if (!err) return next();
    if (req.file?.path) {
      await cleanupTempFile(req.file.path);
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          success: false,
          code: 'IMAGE_TOO_LARGE',
          message: `Uploaded image exceeds the ${MAX_IMAGE_BYTES / (1024 * 1024)} MB limit.`,
        });
      }
      return res.status(400).json({
        success: false,
        code: err.code || 'UPLOAD_ERROR',
        message: err.message,
      });
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code || 'INVALID_UPLOAD',
      message: err.message || 'Invalid image attachment.',
    });
  });
}

const chatMessageLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many chat requests. Please wait a moment before sending more messages.',
});

router.use(protect);

router.post('/message', chatMessageLimiter, optionalChatImageUploadMiddleware, sendMessage);
router.get('/conversations', getConversations);
router.get('/conversations/:id', getConversationById);
router.patch('/conversations/:id', renameConversation);
router.delete('/conversations/:id/context', clearConversationContext);
router.delete('/conversations/:id', deleteConversation);

export default router;
