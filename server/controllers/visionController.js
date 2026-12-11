import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import VisionHistory from '../models/VisionHistory.js';
import {
  cleanupTempFile,
  validateAndPrepareImage,
} from '../services/imageProcessingService.js';
import {
  analyzeTemporalScene,
  buildDeterministicTemporalSummary,
  detectVisualEvents,
  evaluateWatchConditions,
} from '../services/cameraSceneIntelligenceService.js';
import {
  analyzeCameraMonitorFrameWithGemini,
  analyzeCameraSnapshotWithGemini,
  analyzeImageWithGemini,
  analyzeScreenWithGemini,
  answerCameraSceneQuestion,
  askFollowUpAboutImage,
} from '../services/visionService.js';

const MAX_PROMPT_CHARS = 2000;

/**
 * Shared upload, magic-byte validation, Gemini multimodal execution, persistence,
 * and unconditional temp-file cleanup pipeline for Phase 7A (images) & 7B (screen).
 */
async function handleVisualUpload({ req, res, next, sourceType, defaultPrompt, analyzerFn }) {
  const tempPath = req.file?.path || null;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'An image file (JPEG, JPG, PNG, or WEBP) is required in field "image".',
      });
    }

    const rawPrompt =
      typeof req.body?.prompt === 'string' && req.body.prompt.trim()
        ? req.body.prompt.trim()
        : defaultPrompt;

    if (rawPrompt.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({
        success: false,
        message: `Prompt must not exceed ${MAX_PROMPT_CHARS} characters.`,
      });
    }

    const fileBuffer = req.file.buffer || (await fs.readFile(req.file.path));

    let prepared;
    try {
      prepared = validateAndPrepareImage({
        buffer: fileBuffer,
        originalName: req.file.originalname,
        declaredMimeType: req.file.mimetype,
      });
    } catch (validationErr) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_IMAGE_FILE',
        message: validationErr.message,
      });
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const visionResult = await analyzerFn({
      base64Data: prepared.base64Data,
      mimeType: prepared.mimeType,
      prompt: rawPrompt,
      userName: req.user?.name || '',
      signal: abortController.signal,
    });

    const record = await VisionHistory.create({
      user: req.user._id,
      sourceType,
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      fileSizeBytes: prepared.fileSizeBytes,
      imageHash: prepared.imageHash,
      imageBase64: prepared.base64Data,
      prompt: rawPrompt,
      analysis: visionResult.analysis,
      exchanges: [
        { role: 'user', content: rawPrompt, timestamp: new Date() },
        {
          role: 'assistant',
          content: visionResult.analysis.answer || visionResult.analysis.description,
          timestamp: new Date(),
        },
      ],
      lastInteractionId: visionResult.interactionId,
      model: visionResult.model,
    });

    return res.status(201).json({
      success: true,
      analysisId: record._id.toString(),
      record: record.toDetailJSON({ includePreview: true }),
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'VISION_ANALYSIS_ERROR',
        message: err.message,
      });
    }
    return next(err);
  } finally {
    if (tempPath) {
      await cleanupTempFile(tempPath);
    }
  }
}

/**
 * POST /api/vision/analyze
 */
export async function analyzeImage(req, res, next) {
  return handleVisualUpload({
    req,
    res,
    next,
    sourceType: 'IMAGE_UPLOAD',
    defaultPrompt:
      'Analyze this image thoroughly. Describe visible objects, text, diagrams, or UI issues.',
    analyzerFn: analyzeImageWithGemini,
  });
}

/**
 * POST /api/vision/screen/analyze
 * Analyzes an explicitly user-confirmed browser screen capture screenshot.
 */
export async function analyzeScreen(req, res, next) {
  return handleVisualUpload({
    req,
    res,
    next,
    sourceType: 'SCREEN',
    defaultPrompt:
      'Analyze this screen capture, identify visible applications, errors, UI elements, and recommend troubleshooting steps.',
    analyzerFn: analyzeScreenWithGemini,
  });
}

/**
 * POST /api/vision/camera/analyze
 * Analyzes an explicitly user-confirmed browser camera snapshot frame.
 */
export async function analyzeCameraSnapshot(req, res, next) {
  return handleVisualUpload({
    req,
    res,
    next,
    sourceType: 'CAMERA',
    defaultPrompt:
      'Describe this captured camera snapshot, list visible objects, relevant visual details, readable text, and any visual uncertainties.',
    analyzerFn: analyzeCameraSnapshotWithGemini,
  });
}

/**
 * POST /api/vision/camera/monitor/frame
 * Analyzes an ephemeral sampled camera frame WITHOUT persisting raw images to VisionHistory.
 * Unconditionally deletes temporary upload files after processing.
 */
export async function analyzeCameraMonitorFrame(req, res, next) {
  const tempPath = req.file?.path || null;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'A camera frame image (JPEG, JPG, PNG, or WEBP) is required in field "image".',
      });
    }

    const fileBuffer = req.file.buffer || (await fs.readFile(req.file.path));

    let prepared;
    try {
      prepared = validateAndPrepareImage({
        buffer: fileBuffer,
        originalName: req.file.originalname,
        declaredMimeType: req.file.mimetype,
      });
    } catch (validationErr) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_IMAGE_FILE',
        message: validationErr.message,
      });
    }

    let previousObservation = null;
    if (req.body?.previousObservation) {
      try {
        const parsedPrev =
          typeof req.body.previousObservation === 'string'
            ? JSON.parse(req.body.previousObservation)
            : req.body.previousObservation;
        if (parsedPrev && typeof parsedPrev === 'object') {
          previousObservation = {
            timestamp: typeof parsedPrev.timestamp === 'string' ? parsedPrev.timestamp.slice(0, 60) : '',
            description:
              typeof parsedPrev.description === 'string' ? parsedPrev.description.slice(0, 600) : '',
            objects: Array.isArray(parsedPrev.objects)
              ? parsedPrev.objects.map((o) => String(o).slice(0, 120)).slice(0, 20)
              : [],
          };
        }
      } catch {
        previousObservation = null;
      }
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await analyzeCameraMonitorFrameWithGemini({
      base64Data: prepared.base64Data,
      mimeType: prepared.mimeType,
      previousObservation,
      userName: req.user?.name || '',
      signal: abortController.signal,
    });

    const nowIso = new Date().toISOString();
    const observation = {
      timestamp: nowIso,
      status: 'COMPLETED',
      summary: result.analysis.summary,
      description: result.analysis.description,
      objects: result.analysis.objectsDetected,
      persistentObjects: result.diff.persistentObjects,
      newlyObservedObjects: result.diff.newlyObservedObjects,
      disappearedObjects: result.diff.disappearedObjects,
      hasPreviousBaseline: result.diff.hasPreviousBaseline,
      sceneChanges: result.analysis.uiOrTechnicalFindings || '',
      visibleText: result.analysis.visibleText || '',
      limitations: result.analysis.limitations || [],
      confidence: result.analysis.confidence || 'MEDIUM',
      model: result.model,
    };

    const safeJsonParse = (raw, fallback) => {
      if (!raw) return fallback;
      if (typeof raw !== 'string') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    };

    const priorRecent = safeJsonParse(req.body?.recentObservations, null);
    const watchConditionsRaw = safeJsonParse(req.body?.watchConditions, []);
    const previousAlertState = safeJsonParse(req.body?.previousAlertState, {});

    const combinedSeries = Array.isArray(priorRecent)
      ? [...priorRecent, observation]
      : previousObservation
        ? [previousObservation, observation]
        : [observation];

    const temporalSummary = buildDeterministicTemporalSummary(combinedSeries);
    const { events } = detectVisualEvents(combinedSeries);
    let watchEvaluation = { triggeredAlerts: [], suppressedCount: 0, nextAlertState: previousAlertState || {} };
    if (Array.isArray(watchConditionsRaw) && watchConditionsRaw.length > 0) {
      watchEvaluation = evaluateWatchConditions({
        conditions: watchConditionsRaw,
        events,
        latestObservation: observation,
        previousAlertState,
      });
    }

    return res.status(200).json({
      success: true,
      observation,
      temporalSummary,
      events,
      ...watchEvaluation,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'CAMERA_MONITOR_ERROR',
        message: err.message,
      });
    }
    return next(err);
  } finally {
    if (tempPath) {
      await cleanupTempFile(tempPath);
    }
  }
}

/**
 * POST /api/vision/camera/question
 * Answers a question about the current monitored scene grounded in bounded recent session observations.
 */
export async function askCameraScene(req, res, next) {
  try {
    const { question, recentObservations, staleThresholdMs } = req.body || {};
    if (typeof question !== 'string' || !question.trim()) {
      return res.status(400).json({
        success: false,
        message: 'A non-empty camera scene question is required.',
      });
    }

    if (question.trim().length > MAX_PROMPT_CHARS) {
      return res.status(400).json({
        success: false,
        message: `Question must not exceed ${MAX_PROMPT_CHARS} characters.`,
      });
    }

    if (recentObservations !== undefined && !Array.isArray(recentObservations)) {
      return res.status(400).json({
        success: false,
        message: 'recentObservations must be an array of observation records.',
      });
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await answerCameraSceneQuestion({
      question: question.trim(),
      recentObservations: recentObservations || [],
      userName: req.user?.name || '',
      staleThresholdMs,
      signal: abortController.signal,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'CAMERA_QUESTION_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * POST /api/vision/camera/monitor/intelligence
 * Evaluates temporal scene intelligence, visual events, and watch conditions over bounded session observations.
 */
export async function evaluateCameraTemporalIntelligence(req, res, next) {
  try {
    const {
      recentObservations = [],
      watchConditions = [],
      previousAlertState = {},
      useGemini = false,
      staleThresholdMs = 60000,
    } = req.body || {};

    if (!Array.isArray(recentObservations)) {
      return res.status(400).json({
        success: false,
        message: 'recentObservations must be an array.',
      });
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await analyzeTemporalScene({
      recentObservations,
      watchConditions,
      previousAlertState,
      useGemini: Boolean(useGemini),
      staleThresholdMs,
      userName: req.user?.name || '',
      signal: abortController.signal,
    });

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'CAMERA_TEMPORAL_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * POST /api/vision/ask
 * Answers a follow-up question about a previously analyzed user-owned image.
 */
export async function askAboutImage(req, res, next) {
  try {
    const { historyId, question } = req.body || {};

    if (!historyId || !mongoose.Types.ObjectId.isValid(historyId)) {
      return res.status(400).json({
        success: false,
        message: 'Valid historyId is required.',
      });
    }

    if (typeof question !== 'string' || !question.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Follow-up question text is required.',
      });
    }

    const trimmedQuestion = question.trim();
    if (trimmedQuestion.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({
        success: false,
        message: `Question must not exceed ${MAX_PROMPT_CHARS} characters.`,
      });
    }

    const record = await VisionHistory.findOne({
      _id: historyId,
      user: req.user._id,
    }).select('+imageBase64');

    if (!record) {
      return res.status(404).json({
        success: false,
        message: 'Vision analysis record not found.',
      });
    }

    if (!record.imageBase64) {
      return res.status(400).json({
        success: false,
        message: 'Original image data is unavailable for follow-up analysis. Please re-upload the image.',
      });
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const result = await askFollowUpAboutImage({
      base64Data: record.imageBase64,
      mimeType: record.mimeType,
      priorExchanges: record.exchanges || [],
      question: trimmedQuestion,
      userName: req.user?.name || '',
      signal: abortController.signal,
    });

    record.exchanges.push(
      { role: 'user', content: trimmedQuestion, timestamp: new Date() },
      { role: 'assistant', content: result.answer, timestamp: new Date() }
    );
    record.lastInteractionId = result.interactionId || record.lastInteractionId;
    await record.save();

    return res.status(200).json({
      success: true,
      answer: result.answer,
      record: record.toDetailJSON({ includePreview: false }),
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'VISION_FOLLOWUP_ERROR',
        message: err.message,
      });
    }
    return next(err);
  }
}

/**
 * GET /api/vision/history
 */
export async function getVisionHistory(req, res, next) {
  try {
    const { limit = '30', sourceType } = req.query || {};
    const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 30));
    const filter = { user: req.user._id };

    if (sourceType && String(sourceType).trim().toUpperCase() !== 'ALL') {
      filter.sourceType = String(sourceType).trim().toUpperCase();
    }

    const records = await VisionHistory.find(filter)
      .sort({ createdAt: -1 })
      .limit(safeLimit);

    return res.status(200).json({
      success: true,
      count: records.length,
      history: records.map((r) => r.toSummaryJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/vision/history/:id
 */
export async function getVisionHistoryById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid vision history ID.' });
    }

    const record = await VisionHistory.findOne({ _id: id, user: req.user._id }).select(
      '+imageBase64'
    );
    if (!record) {
      return res.status(404).json({ success: false, message: 'Vision record not found.' });
    }

    return res.status(200).json({
      success: true,
      record: record.toDetailJSON({ includePreview: true }),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/vision/history/:id
 */
export async function deleteVisionHistory(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid vision history ID.' });
    }

    const deleted = await VisionHistory.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Vision record not found.' });
    }

    return res.status(200).json({
      success: true,
      id: deleted._id.toString(),
      message: 'Vision analysis record deleted.',
    });
  } catch (err) {
    return next(err);
  }
}
