import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import {
  analyzeCameraMonitorFrame,
  analyzeCameraSnapshot,
  analyzeImage,
  analyzeScreen,
  askAboutImage,
  askCameraScene,
  deleteVisionHistory,
  evaluateCameraTemporalIntelligence,
  getVisionHistory,
  getVisionHistoryById,
} from '../controllers/visionController.js';
import { createRateLimiter, protect } from '../middleware/authMiddleware.js';
import documentRoutes from './documentRoutes.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  TEMP_VISION_DIR,
  cleanupTempFile,
  ensureTempVisionDir,
} from '../services/imageProcessingService.js';

const router = express.Router();

ensureTempVisionDir();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempVisionDir();
    cb(null, TEMP_VISION_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const uploadImage = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
      const err = new Error('Unsupported file type. Only JPEG, JPG, PNG, and WEBP images are allowed.');
      err.statusCode = 400;
      err.code = 'UNSUPPORTED_MIME_TYPE';
      return cb(err, false);
    }
    return cb(null, true);
  },
});

function handleImageUploadMiddleware(req, res, next) {
  uploadImage.single('image')(req, res, async (err) => {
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
      message: err.message || 'Invalid image upload.',
    });
  });
}

const visionAiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many image analysis requests. Please wait a minute before trying again.',
});

const cameraVisionAiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many camera snapshot requests. Please wait a minute before trying again.',
});

const cameraMonitorLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 25,
  message: 'Too many camera monitoring requests. Increase your sampling interval or wait a minute.',
});

const visionHistoryLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many vision history requests. Please slow down briefly.',
});

router.use('/document', documentRoutes);

router.use(protect);

router.post('/analyze', visionAiLimiter, handleImageUploadMiddleware, analyzeImage);
router.post('/screen/analyze', visionAiLimiter, handleImageUploadMiddleware, analyzeScreen);
router.post('/camera/analyze', cameraVisionAiLimiter, handleImageUploadMiddleware, analyzeCameraSnapshot);
router.post('/camera/monitor/frame', cameraMonitorLimiter, handleImageUploadMiddleware, analyzeCameraMonitorFrame);
router.post('/camera/monitor/intelligence', cameraMonitorLimiter, evaluateCameraTemporalIntelligence);
router.post('/camera/question', cameraMonitorLimiter, askCameraScene);
router.post('/ask', visionAiLimiter, askAboutImage);
router.get('/history', visionHistoryLimiter, getVisionHistory);
router.get('/history/:id', visionHistoryLimiter, getVisionHistoryById);
router.delete('/history/:id', visionHistoryLimiter, deleteVisionHistory);

export default router;
