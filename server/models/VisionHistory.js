import mongoose from 'mongoose';

export const VISION_SOURCE_TYPES = [
  'IMAGE_UPLOAD',
  'SCREEN',
  'SCREEN_CAPTURE',
  'DOCUMENT',
  'CAMERA',
];

export const VISION_CATEGORIES = [
  'SCREENSHOT',
  'UI_ERROR',
  'DIAGRAM',
  'CHART',
  'DOCUMENT_IMAGE',
  'PHOTO',
  'GENERAL',
];

const exchangeEntrySchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 12000,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const visionHistorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sourceType: {
      type: String,
      enum: VISION_SOURCE_TYPES,
      default: 'IMAGE_UPLOAD',
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    imageHash: {
      type: String,
      trim: true,
      default: '',
    },
    imageBase64: {
      type: String,
      select: false,
      default: '',
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    analysis: {
      category: {
        type: String,
        enum: VISION_CATEGORIES,
        default: 'GENERAL',
      },
      summary: { type: String, default: '' },
      description: { type: String, default: '' },
      detectedApplication: { type: String, default: '' },
      objectsDetected: { type: [String], default: [] },
      visibleText: { type: String, default: '' },
      errorsAndWarnings: { type: [String], default: [] },
      uiOrTechnicalFindings: { type: String, default: '' },
      suggestedFixes: { type: [String], default: [] },
      recommendedNextSteps: { type: [String], default: [] },
      limitations: { type: [String], default: [] },
      suggestedFollowUps: { type: [String], default: [] },
      confidence: { type: String, default: 'MEDIUM' },
      answer: { type: String, default: '' },
    },
    exchanges: {
      type: [exchangeEntrySchema],
      default: [],
    },
    lastInteractionId: {
      type: String,
      default: null,
    },
    model: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

visionHistorySchema.index({ user: 1, createdAt: -1 });
visionHistorySchema.index({ user: 1, sourceType: 1, createdAt: -1 });

visionHistorySchema.methods.toSummaryJSON = function () {
  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    sourceType: this.sourceType,
    fileName: this.fileName,
    mimeType: this.mimeType,
    fileSizeBytes: this.fileSizeBytes,
    prompt: this.prompt,
    analysis: {
      category: this.analysis?.category || 'GENERAL',
      summary: this.analysis?.summary || '',
    },
    exchangeCount: Array.isArray(this.exchanges) ? this.exchanges.length : 0,
    model: this.model || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

visionHistorySchema.methods.toDetailJSON = function ({ includePreview = false } = {}) {
  const detail = {
    id: this._id.toString(),
    userId: this.user.toString(),
    sourceType: this.sourceType,
    fileName: this.fileName,
    mimeType: this.mimeType,
    fileSizeBytes: this.fileSizeBytes,
    prompt: this.prompt,
    analysis: {
      category: this.analysis?.category || 'GENERAL',
      summary: this.analysis?.summary || '',
      description: this.analysis?.description || '',
      detectedApplication: this.analysis?.detectedApplication || '',
      objectsDetected: Array.isArray(this.analysis?.objectsDetected)
        ? this.analysis.objectsDetected
        : [],
      visibleText: this.analysis?.visibleText || '',
      errorsAndWarnings: Array.isArray(this.analysis?.errorsAndWarnings)
        ? this.analysis.errorsAndWarnings
        : [],
      uiOrTechnicalFindings: this.analysis?.uiOrTechnicalFindings || '',
      suggestedFixes: Array.isArray(this.analysis?.suggestedFixes)
        ? this.analysis.suggestedFixes
        : [],
      recommendedNextSteps: Array.isArray(this.analysis?.recommendedNextSteps)
        ? this.analysis.recommendedNextSteps
        : [],
      limitations: Array.isArray(this.analysis?.limitations)
        ? this.analysis.limitations
        : [],
      suggestedFollowUps: Array.isArray(this.analysis?.suggestedFollowUps)
        ? this.analysis.suggestedFollowUps
        : [],
      confidence: this.analysis?.confidence || 'MEDIUM',
      answer: this.analysis?.answer || '',
    },
    exchanges: Array.isArray(this.exchanges) ? this.exchanges : [],
    model: this.model || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };

  if (includePreview && this.imageBase64 && this.mimeType) {
    detail.previewDataUrl = `data:${this.mimeType};base64,${this.imageBase64}`;
  }

  return detail;
};

const VisionHistory = mongoose.model('VisionHistory', visionHistorySchema);

export default VisionHistory;
