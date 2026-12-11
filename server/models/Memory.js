import mongoose from 'mongoose';

export const MEMORY_CATEGORIES = [
  'PERSONAL',
  'PREFERENCES',
  'WORK',
  'EDUCATION',
  'PROJECTS',
  'GOALS',
  'GENERAL',
];

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'am',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'from',
  'as',
  'and',
  'or',
  'but',
  'that',
  'this',
  'it',
  'its',
  'my',
  'me',
  'i',
  'user',
  'currently',
]);

/**
 * Normalize memory text for exact/near-duplicate comparisons.
 */
export function normalizeMemoryText(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenize memory text into meaningful lowercase keywords.
 */
export function tokenizeMemoryText(text = '') {
  const normalized = normalizeMemoryText(text);
  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

/**
 * Compute normalized similarity between two memory strings in [0, 1].
 */
export function computeMemorySimilarity(textA = '', textB = '') {
  const normA = normalizeMemoryText(textA);
  const normB = normalizeMemoryText(textB);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const tokensA = new Set(tokenizeMemoryText(normA));
  const tokensB = new Set(tokenizeMemoryText(normB));

  if (tokensA.size === 0 || tokensB.size === 0) {
    return normA.includes(normB) || normB.includes(normA) ? 0.85 : 0;
  }

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection += 1;
  }

  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // Boost when one normalized statement essentially contains the other
  if ((normA.includes(normB) || normB.includes(normA)) && Math.min(tokensA.size, tokensB.size) >= 2) {
    return Math.max(jaccard, 0.85);
  }

  return jaccard;
}

const memorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: [true, 'Memory content is required'],
      trim: true,
      minlength: [2, 'Memory content must be at least 2 characters'],
      maxlength: [500, 'Memory content must be 500 characters or fewer'],
    },
    normalizedContent: {
      type: String,
      trim: true,
      index: true,
    },
    category: {
      type: String,
      enum: MEMORY_CATEGORIES,
      default: 'GENERAL',
      uppercase: true,
    },
    sourceConversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    importance: {
      type: Number,
      min: 1,
      max: 10,
      default: 5,
    },
    confidence: {
      type: Number,
      min: 0,
      max: 1,
      default: 0.85,
    },
    tags: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= 10,
        message: 'A memory can have at most 10 tags',
      },
    },
    lastAccessedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

memorySchema.index({ user: 1, isActive: 1, category: 1, updatedAt: -1 });
memorySchema.index({ user: 1, normalizedContent: 1 });
memorySchema.index({ user: 1, expiresAt: 1 });

memorySchema.pre('validate', async function () {
  if (typeof this.content === 'string') {
    this.content = this.content.replace(/\s+/g, ' ').trim();
    this.normalizedContent = normalizeMemoryText(this.content);
  }

  if (typeof this.category === 'string') {
    const upper = this.category.trim().toUpperCase();
    this.category = MEMORY_CATEGORIES.includes(upper) ? upper : 'GENERAL';
  }

  if (Array.isArray(this.tags)) {
    const cleaned = [];
    const seen = new Set();
    for (const tag of this.tags) {
      if (typeof tag !== 'string') continue;
      const norm = tag.trim().toLowerCase().slice(0, 32);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        cleaned.push(norm);
      }
      if (cleaned.length >= 10) break;
    }
    this.tags = cleaned;
  }

  if (typeof this.importance === 'number' && !Number.isNaN(this.importance)) {
    this.importance = Math.min(10, Math.max(1, Math.round(this.importance)));
  } else {
    this.importance = 5;
  }

  if (typeof this.confidence === 'number' && !Number.isNaN(this.confidence)) {
    this.confidence = Math.min(1, Math.max(0, Number(this.confidence.toFixed(2))));
  } else {
    this.confidence = 0.85;
  }
});

memorySchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    content: this.content,
    category: this.category,
    sourceConversation: this.sourceConversation ? this.sourceConversation.toString() : null,
    importance: this.importance,
    confidence: this.confidence,
    tags: Array.isArray(this.tags) ? this.tags : [],
    lastAccessedAt: this.lastAccessedAt,
    expiresAt: this.expiresAt,
    isActive: this.isActive,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Memory = mongoose.model('Memory', memorySchema);

export default Memory;
