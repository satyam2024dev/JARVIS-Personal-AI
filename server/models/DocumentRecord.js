import mongoose from 'mongoose';

export const DOCUMENT_FILE_TYPES = ['PDF', 'DOCX', 'TXT'];

export const DOCUMENT_PROCESSING_STATUSES = [
  'PROCESSING',
  'EXTRACTED',
  'NEEDS_OCR',
  'READY',
  'FAILED',
];

export const DOCUMENT_EXTRACTION_STATUSES = [
  'COMPLETE',
  'PARTIAL_OCR_NEEDED',
  'FAILED',
];

export const DOCUMENT_OCR_STATUSES = [
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'SKIPPED',
];

export const DOCUMENT_OCR_JOB_STATUSES = [
  'IDLE',
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
];

export const DOCUMENT_SUMMARY_STATUSES = [
  'IDLE',
  'PROCESSING',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
];

export const DOCUMENT_SUMMARY_TYPES = [
  'SHORT',
  'DETAILED',
  'SECTION_WISE',
  'KEY_POINTS',
];

export const DOCUMENT_EXTRACTION_JOB_STATUSES = [
  'IDLE',
  'PROCESSING',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
];

export const DOCUMENT_EXTRACTION_CATEGORIES = [
  'ENTITIES',
  'DATES',
  'METRICS',
  'DEFINITIONS',
  'ACTION_ITEMS',
  'TABLES',
  'KEY_VALUE',
];

export const EXTRACTION_CONFIDENCE_LEVELS = ['HIGH', 'MEDIUM', 'LOW'];

const documentPageSchema = new mongoose.Schema(
  {
    pageNumber: { type: Number, required: true, min: 1 },
    text: { type: String, default: '' },
    extractionMethod: {
      type: String,
      enum: ['TEXT', 'OCR', 'NONE'],
      default: 'TEXT',
    },
    charCount: { type: Number, default: 0, min: 0 },
    needsOcr: { type: Boolean, default: false },
    ocrStatus: {
      type: String,
      enum: DOCUMENT_OCR_STATUSES,
      default: 'SKIPPED',
    },
    ocrText: { type: String, default: '' },
    ocrConfidence: { type: Number, min: 0, max: 100, default: null },
    ocrDurationMs: { type: Number, min: 0, default: null },
    ocrError: { type: String, default: null },
    ocrCompletedAt: { type: Date, default: null },
  },
  { _id: false }
);

const documentSectionSchema = new mongoose.Schema(
  {
    level: { type: Number, default: 1, min: 1, max: 6 },
    heading: { type: String, required: true, trim: true, maxlength: 300 },
    pageNumber: { type: Number, default: 1, min: 1 },
  },
  { _id: false }
);

const documentTableSchema = new mongoose.Schema(
  {
    pageNumber: { type: Number, default: null },
    caption: { type: String, trim: true, default: '' },
    headers: { type: [String], default: [] },
    rows: { type: [[String]], default: [] },
  },
  { _id: false }
);

export const MAX_QA_HISTORY_ITEMS = 25;

const documentQaEntrySchema = new mongoose.Schema(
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
    citedPages: { type: [Number], default: [] },
    excerpts: { type: [String], default: [] },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const extractedEntityItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePages: { type: [Number], default: [] },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedDateItemSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, trim: true, maxlength: 120 },
    kind: {
      type: String,
      enum: ['DATE', 'EVENT', 'DEADLINE', 'MILESTONE'],
      default: 'DATE',
    },
    event: { type: String, trim: true, maxlength: 300, default: '' },
    deadline: { type: String, trim: true, maxlength: 200, default: '' },
    milestone: { type: String, trim: true, maxlength: 300, default: '' },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePage: { type: Number, required: true, min: 1 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedMetricItemSchema = new mongoose.Schema(
  {
    metricName: { type: String, required: true, trim: true, maxlength: 200 },
    value: { type: String, required: true, trim: true, maxlength: 120 },
    numericValue: { type: Number, default: null },
    unit: { type: String, trim: true, maxlength: 60, default: '' },
    currency: { type: String, trim: true, maxlength: 30, default: '' },
    period: { type: String, trim: true, maxlength: 120, default: '' },
    context: { type: String, trim: true, maxlength: 400, default: '' },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePage: { type: Number, required: true, min: 1 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedDefinitionItemSchema = new mongoose.Schema(
  {
    term: { type: String, required: true, trim: true, maxlength: 180 },
    definition: { type: String, required: true, trim: true, maxlength: 1000 },
    category: { type: String, trim: true, maxlength: 100, default: '' },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePage: { type: Number, required: true, min: 1 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedActionItemSchema = new mongoose.Schema(
  {
    task: { type: String, required: true, trim: true, maxlength: 500 },
    responsiblePerson: { type: String, trim: true, maxlength: 150, default: null },
    deadline: { type: String, trim: true, maxlength: 120, default: null },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT', null],
      default: null,
    },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePage: { type: Number, required: true, min: 1 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedTableItemSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 250, default: '' },
    headers: { type: [String], default: [] },
    rows: { type: [[String]], default: [] },
    sourcePageReferences: { type: [Number], default: [] },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const extractedKeyValueItemSchema = new mongoose.Schema(
  {
    fieldName: { type: String, required: true, trim: true, maxlength: 180 },
    value: { type: String, required: true, trim: true, maxlength: 800 },
    evidence: { type: String, required: true, trim: true, maxlength: 600 },
    sourcePage: { type: Number, required: true, min: 1 },
    confidence: {
      type: String,
      enum: EXTRACTION_CONFIDENCE_LEVELS,
      default: 'MEDIUM',
    },
  },
  { _id: false }
);

const documentQaRecordSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1500,
    },
    answer: {
      type: String,
      required: true,
      trim: true,
      maxlength: 12000,
    },
    sourcePageReferences: { type: [Number], default: [] },
    supportingEvidence: {
      type: [
        {
          page: { type: Number, required: true, min: 1 },
          excerpt: { type: String, required: true, trim: true, maxlength: 1000 },
        },
      ],
      default: [],
    },
    confidence: {
      type: String,
      enum: ['HIGH', 'MEDIUM', 'LOW'],
      default: 'MEDIUM',
    },
    insufficientInformation: {
      type: Boolean,
      default: false,
    },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const documentRecordSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    fileType: {
      type: String,
      enum: DOCUMENT_FILE_TYPES,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    fileHash: {
      type: String,
      trim: true,
      default: '',
    },
    processingStatus: {
      type: String,
      enum: DOCUMENT_PROCESSING_STATUSES,
      default: 'PROCESSING',
    },
    extractionStatus: {
      type: String,
      enum: DOCUMENT_EXTRACTION_STATUSES,
      default: 'COMPLETE',
    },
    pageCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    pages: {
      type: [documentPageSchema],
      default: [],
    },
    sections: {
      type: [documentSectionSchema],
      default: [],
    },
    tables: {
      type: [documentTableSchema],
      default: [],
    },
    extractedText: {
      type: String,
      select: false,
      default: '',
    },
    ocrPageNumbers: {
      type: [Number],
      default: [],
    },
    ocrJob: {
      status: {
        type: String,
        enum: DOCUMENT_OCR_JOB_STATUSES,
        default: 'IDLE',
      },
      language: { type: String, default: 'eng' },
      scale: { type: Number, default: 2.0 },
      totalTargetPages: { type: Number, default: 0 },
      completedPages: { type: Number, default: 0 },
      failedPages: { type: Number, default: 0 },
      startedAt: { type: Date, default: null },
      completedAt: { type: Date, default: null },
      errorMessage: { type: String, default: null },
    },
    summary: {
      status: {
        type: String,
        enum: DOCUMENT_SUMMARY_STATUSES,
        default: 'IDLE',
      },
      summaryType: {
        type: String,
        enum: DOCUMENT_SUMMARY_TYPES,
        default: 'DETAILED',
      },
      shortSummary: { type: String, default: '' },
      detailedSummary: { type: String, default: '' },
      sections: {
        type: [
          {
            section: { type: String, default: '' },
            summary: { type: String, default: '' },
            pages: { type: [Number], default: [] },
          },
        ],
        default: [],
      },
      keyPoints: { type: [String], default: [] },
      importantDates: { type: [String], default: [] },
      definitions: {
        type: [
          {
            term: { type: String, default: '' },
            definition: { type: String, default: '' },
          },
        ],
        default: [],
      },
      actionItems: { type: [String], default: [] },
      technicalConcepts: { type: [String], default: [] },
      conclusions: { type: [String], default: [] },
      entities: { type: [String], default: [] },
      model: { type: String, default: '' },
      sourcePageReferences: { type: [Number], default: [] },
      processedPageRange: { type: String, default: '' },
      chunkCount: { type: Number, default: 0 },
      errorMessage: { type: String, default: null },
      startedAt: { type: Date, default: null },
      generatedAt: { type: Date, default: null },
    },
    structuredExtraction: {
      status: {
        type: String,
        enum: DOCUMENT_EXTRACTION_JOB_STATUSES,
        default: 'IDLE',
      },
      categories: {
        type: [
          {
            type: String,
            enum: DOCUMENT_EXTRACTION_CATEGORIES,
          },
        ],
        default: [],
      },
      entities: {
        people: { type: [extractedEntityItemSchema], default: [] },
        organizations: { type: [extractedEntityItemSchema], default: [] },
        companies: { type: [extractedEntityItemSchema], default: [] },
        locations: { type: [extractedEntityItemSchema], default: [] },
        products: { type: [extractedEntityItemSchema], default: [] },
        technologies: { type: [extractedEntityItemSchema], default: [] },
        departments: { type: [extractedEntityItemSchema], default: [] },
      },
      dates: { type: [extractedDateItemSchema], default: [] },
      metrics: { type: [extractedMetricItemSchema], default: [] },
      definitions: { type: [extractedDefinitionItemSchema], default: [] },
      actionItems: { type: [extractedActionItemSchema], default: [] },
      tables: { type: [extractedTableItemSchema], default: [] },
      keyValues: { type: [extractedKeyValueItemSchema], default: [] },
      sourcePageReferences: { type: [Number], default: [] },
      processedPageRange: { type: String, default: '' },
      chunkCount: { type: Number, default: 0 },
      model: { type: String, default: '' },
      errorMessage: { type: String, default: null },
      startedAt: { type: Date, default: null },
      extractedAt: { type: Date, default: null },
    },
    qaExchanges: {
      type: [documentQaEntrySchema],
      default: [],
    },
    qaHistory: {
      type: [documentQaRecordSchema],
      default: [],
    },
    errorMessage: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

documentRecordSchema.index({ user: 1, createdAt: -1 });
documentRecordSchema.index({ user: 1, fileType: 1, createdAt: -1 });

documentRecordSchema.methods.toSummaryJSON = function () {
  return {
    id: this._id.toString(),
    userId: this.user.toString(),
    fileName: this.fileName,
    fileType: this.fileType,
    mimeType: this.mimeType,
    fileSizeBytes: this.fileSizeBytes,
    processingStatus: this.processingStatus,
    extractionStatus: this.extractionStatus,
    pageCount: this.pageCount,
    tableCount: Array.isArray(this.tables) ? this.tables.length : 0,
    sectionCount: Array.isArray(this.sections) ? this.sections.length : 0,
    ocrPageNumbers: Array.isArray(this.ocrPageNumbers) ? this.ocrPageNumbers : [],
    ocrJob: this.ocrJob || { status: 'IDLE' },
    summaryStatus: this.summary?.status || 'IDLE',
    shortSummary: this.summary?.shortSummary || '',
    structuredExtractionStatus: this.structuredExtraction?.status || 'IDLE',
    qaCount: Array.isArray(this.qaHistory) && this.qaHistory.length > 0
      ? this.qaHistory.length
      : Array.isArray(this.qaExchanges)
        ? this.qaExchanges.length
        : 0,
    metadata: this.metadata || {},
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

documentRecordSchema.methods.toDetailJSON = function ({ includeExtractedText = false } = {}) {
  const detail = {
    id: this._id.toString(),
    userId: this.user.toString(),
    fileName: this.fileName,
    fileType: this.fileType,
    mimeType: this.mimeType,
    fileSizeBytes: this.fileSizeBytes,
    processingStatus: this.processingStatus,
    extractionStatus: this.extractionStatus,
    pageCount: this.pageCount,
    metadata: this.metadata || {},
    pages: Array.isArray(this.pages)
      ? this.pages.map((p) => ({
          pageNumber: p.pageNumber,
          charCount: p.charCount,
          extractionMethod: p.extractionMethod,
          needsOcr: Boolean(p.needsOcr),
          ocrStatus: p.ocrStatus || (p.needsOcr ? 'PENDING' : 'SKIPPED'),
          ocrConfidence: p.ocrConfidence ?? null,
          ocrDurationMs: p.ocrDurationMs ?? null,
          ocrError: p.ocrError || null,
          ocrCompletedAt: p.ocrCompletedAt || null,
          textPreview: (p.text || '').slice(0, 600),
          text: includeExtractedText ? p.text || '' : undefined,
        }))
      : [],
    sections: Array.isArray(this.sections) ? this.sections : [],
    tables: Array.isArray(this.tables) ? this.tables : [],
    ocrPageNumbers: Array.isArray(this.ocrPageNumbers) ? this.ocrPageNumbers : [],
    ocrJob: this.ocrJob || { status: 'IDLE' },
    summary: this.summary || {},
    structuredExtraction: this.structuredExtraction || {},
    qaExchanges: Array.isArray(this.qaExchanges) ? this.qaExchanges : [],
    qaHistory: Array.isArray(this.qaHistory) ? this.qaHistory : [],
    errorMessage: this.errorMessage || null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };

  if (includeExtractedText) {
    detail.extractedText = this.extractedText || '';
  }

  return detail;
};

const DocumentRecord = mongoose.model('DocumentRecord', documentRecordSchema);

export default DocumentRecord;
