import mongoose from 'mongoose';

export const CHAT_ATTACHMENT_KINDS = [
  'IMAGE',
  'SCREEN',
  'CAMERA_SNAPSHOT',
  'DOCUMENT',
  'VISION_HISTORY',
  'CAMERA_CONTEXT',
];

export const ATTACHMENT_FRESHNESS_STATUSES = [
  'FRESH',
  'RECENT',
  'STALE',
  'EXPIRED',
  'NO_RECENT_FRAME',
  'NONE',
];

export const CONVERSATION_ACTIVE_MODES = [
  'GENERAL',
  'DOCUMENT',
  'IMAGE',
  'VISION',
  'CAMERA',
];

export const MAX_ACTIVE_CAMERA_OBSERVATIONS = 3;

export const MAX_MESSAGE_ATTACHMENTS = 5;

const attachmentFreshnessSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ATTACHMENT_FRESHNESS_STATUSES,
      default: 'NONE',
    },
    ageMs: { type: Number, min: 0, default: undefined },
    lastObservationAt: { type: Date, default: undefined },
    isStale: { type: Boolean, default: undefined },
    isExpired: { type: Boolean, default: undefined },
    observationCount: { type: Number, min: 0, default: undefined },
  },
  { _id: false }
);

const attachmentSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: CHAT_ATTACHMENT_KINDS,
      required: true,
    },
    label: { type: String, trim: true, maxlength: 200, default: '' },
    mimeType: { type: String, trim: true, maxlength: 100, default: '' },
    fileSizeBytes: { type: Number, min: 0, default: undefined },
    imageHash: { type: String, trim: true, maxlength: 128, default: '' },
    visionHistoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VisionHistory',
      default: undefined,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DocumentRecord',
      default: undefined,
    },
    sourceType: { type: String, trim: true, maxlength: 50, default: '' },
    pageCount: { type: Number, min: 0, default: undefined },
    retrievedPages: { type: [Number], default: undefined },
    freshness: { type: attachmentFreshnessSchema, default: undefined },
    summaryPreview: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: [true, 'Message role is required'],
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      trim: true,
      maxlength: [20000, 'Message content exceeds maximum length'],
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    attachments: {
      type: [attachmentSchema],
      default: undefined,
      validate: {
        validator: (arr) => !Array.isArray(arr) || arr.length <= MAX_MESSAGE_ATTACHMENTS,
        message: `A message cannot exceed ${MAX_MESSAGE_ATTACHMENTS} multimodal attachments.`,
      },
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
  },
  { _id: true }
);

const boundedCameraObsSchema = new mongoose.Schema(
  {
    timestamp: { type: String, trim: true, maxlength: 60, default: '' },
    description: { type: String, trim: true, maxlength: 450, default: '' },
    objects: { type: [String], default: undefined },
    sceneChanges: { type: String, trim: true, maxlength: 280, default: '' },
    visibleText: { type: String, trim: true, maxlength: 280, default: '' },
    limitations: { type: [String], default: undefined },
  },
  { _id: false }
);

const activeContextSchema = new mongoose.Schema(
  {
    activeMode: {
      type: String,
      enum: CONVERSATION_ACTIVE_MODES,
      default: 'GENERAL',
    },
    document: {
      documentId: { type: mongoose.Schema.Types.ObjectId, ref: 'DocumentRecord', default: undefined },
      label: { type: String, trim: true, maxlength: 200, default: '' },
      fileType: { type: String, trim: true, maxlength: 30, default: '' },
      pageCount: { type: Number, min: 0, default: undefined },
      attachedAt: { type: Date, default: undefined },
    },
    visionRecord: {
      visionHistoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'VisionHistory', default: undefined },
      label: { type: String, trim: true, maxlength: 200, default: '' },
      sourceType: { type: String, trim: true, maxlength: 50, default: '' },
      mimeType: { type: String, trim: true, maxlength: 100, default: '' },
      summaryPreview: { type: String, trim: true, maxlength: 500, default: '' },
      attachedAt: { type: Date, default: undefined },
      expiresAt: { type: Date, default: undefined },
    },
    recentImageSummary: {
      kind: { type: String, trim: true, maxlength: 40, default: '' },
      label: { type: String, trim: true, maxlength: 200, default: '' },
      mimeType: { type: String, trim: true, maxlength: 100, default: '' },
      imageHash: { type: String, trim: true, maxlength: 128, default: '' },
      assistantSummary: { type: String, trim: true, maxlength: 700, default: '' },
      attachedAt: { type: Date, default: undefined },
      expiresAt: { type: Date, default: undefined },
    },
    cameraSession: {
      monitorState: { type: String, trim: true, maxlength: 40, default: '' },
      lastObservationAt: { type: Date, default: undefined },
      isStale: { type: Boolean, default: undefined },
      isExpired: { type: Boolean, default: undefined },
      freshnessStatus: {
        type: String,
        enum: ATTACHMENT_FRESHNESS_STATUSES,
        default: 'NONE',
      },
      observationCount: { type: Number, min: 0, default: undefined },
      summaryPreview: { type: String, trim: true, maxlength: 400, default: '' },
      observations: {
        type: [boundedCameraObsSchema],
        default: undefined,
        validate: {
          validator: (arr) => !Array.isArray(arr) || arr.length <= MAX_ACTIVE_CAMERA_OBSERVATIONS,
          message: `Active camera context cannot exceed ${MAX_ACTIVE_CAMERA_OBSERVATIONS} observations.`,
        },
      },
      updatedAt: { type: Date, default: undefined },
    },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Conversation title is required'],
      trim: true,
      minlength: [1, 'Title cannot be empty'],
      maxlength: [120, 'Title must not exceed 120 characters'],
      default: 'New Conversation',
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    activeContext: {
      type: activeContextSchema,
      default: undefined,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

conversationSchema.index({ user: 1, updatedAt: -1 });

conversationSchema.methods.toSummary = function () {
  const lastMsg =
    this.messages && this.messages.length > 0
      ? this.messages[this.messages.length - 1]
      : null;

  return {
    id: this._id.toString(),
    title: this.title,
    messageCount: this.messages ? this.messages.length : 0,
    lastMessagePreview: lastMsg
      ? lastMsg.content.slice(0, 140)
      : '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

function serializeActiveContext(rawCtx) {
  if (!rawCtx) return undefined;
  const ctx = typeof rawCtx.toObject === 'function' ? rawCtx.toObject() : rawCtx;
  const result = {
    activeMode: ctx.activeMode || 'GENERAL',
  };
  if (ctx.document?.documentId) {
    result.document = {
      documentId: ctx.document.documentId.toString(),
      label: ctx.document.label || '',
      fileType: ctx.document.fileType || '',
      pageCount: ctx.document.pageCount,
      attachedAt: ctx.document.attachedAt,
    };
  }
  if (ctx.visionRecord?.visionHistoryId) {
    result.visionRecord = {
      visionHistoryId: ctx.visionRecord.visionHistoryId.toString(),
      label: ctx.visionRecord.label || '',
      sourceType: ctx.visionRecord.sourceType || '',
      mimeType: ctx.visionRecord.mimeType || '',
      summaryPreview: ctx.visionRecord.summaryPreview || '',
      attachedAt: ctx.visionRecord.attachedAt,
      expiresAt: ctx.visionRecord.expiresAt,
    };
  }
  if (ctx.recentImageSummary?.label) {
    result.recentImageSummary = {
      kind: ctx.recentImageSummary.kind || 'IMAGE',
      label: ctx.recentImageSummary.label,
      mimeType: ctx.recentImageSummary.mimeType || '',
      imageHash: ctx.recentImageSummary.imageHash || '',
      assistantSummary: ctx.recentImageSummary.assistantSummary || '',
      attachedAt: ctx.recentImageSummary.attachedAt,
      expiresAt: ctx.recentImageSummary.expiresAt,
    };
  }
  if (ctx.cameraSession?.freshnessStatus && ctx.cameraSession.freshnessStatus !== 'NONE') {
    result.cameraSession = {
      monitorState: ctx.cameraSession.monitorState || 'IDLE',
      lastObservationAt: ctx.cameraSession.lastObservationAt,
      isStale: ctx.cameraSession.isStale,
      isExpired: ctx.cameraSession.isExpired,
      freshnessStatus: ctx.cameraSession.freshnessStatus,
      observationCount: ctx.cameraSession.observationCount,
      summaryPreview: ctx.cameraSession.summaryPreview || '',
      observations: ctx.cameraSession.observations || undefined,
      updatedAt: ctx.cameraSession.updatedAt,
    };
  }
  return result;
}

conversationSchema.methods.toDetail = function () {
  return {
    id: this._id.toString(),
    title: this.title,
    messageCount: this.messages ? this.messages.length : 0,
    messages: (this.messages || []).map((m) => ({
      id: m._id.toString(),
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
      attachments: Array.isArray(m.attachments) && m.attachments.length > 0 ? m.attachments : undefined,
      metadata: m.metadata || undefined,
    })),
    activeContext: serializeActiveContext(this.activeContext),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Conversation = mongoose.model('Conversation', conversationSchema);

export default Conversation;
