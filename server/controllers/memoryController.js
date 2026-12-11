import mongoose from 'mongoose';
import Memory, { MEMORY_CATEGORIES, normalizeMemoryText } from '../models/Memory.js';
import {
  containsSensitiveOrUnsafeMemory,
  findDuplicateOrSimilarMemory,
} from '../services/memoryExtractionService.js';
import { scoreMemoryRelevance } from '../services/memoryRetrievalService.js';

function sanitizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return undefined;
  const cleaned = [];
  const seen = new Set();
  for (const tag of rawTags) {
    if (typeof tag !== 'string') continue;
    const norm = tag.trim().toLowerCase().slice(0, 32);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      cleaned.push(norm);
    }
    if (cleaned.length >= 10) break;
  }
  return cleaned;
}

/**
 * GET /api/memories
 * Lists the authenticated user's memories with optional category filter and stats.
 */
export async function getMemories(req, res, next) {
  try {
    const { category, sortBy = 'updatedAt', includeInactive = 'false' } = req.query || {};
    const filter = { user: req.user._id };

    if (includeInactive !== 'true') {
      filter.isActive = true;
    }

    if (category && String(category).trim().toUpperCase() !== 'ALL') {
      const normalizedCategory = String(category).trim().toUpperCase();
      if (!MEMORY_CATEGORIES.includes(normalizedCategory)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category filter. Allowed: ${MEMORY_CATEGORIES.join(', ')}`,
        });
      }
      filter.category = normalizedCategory;
    }

    const sortMap = {
      updatedAt: { updatedAt: -1 },
      createdAt: { createdAt: -1 },
      importance: { importance: -1, updatedAt: -1 },
    };
    const sortSpec = sortMap[sortBy] || sortMap.updatedAt;

    const [memories, allActive] = await Promise.all([
      Memory.find(filter).sort(sortSpec),
      Memory.find({ user: req.user._id, isActive: true }).select('category'),
    ]);

    const categoryCounts = {};
    for (const cat of MEMORY_CATEGORIES) {
      categoryCounts[cat] = 0;
    }
    for (const item of allActive) {
      if (categoryCounts[item.category] !== undefined) {
        categoryCounts[item.category] += 1;
      }
    }

    return res.status(200).json({
      success: true,
      count: memories.length,
      totalActive: allActive.length,
      categoryCounts,
      memories: memories.map((m) => m.toSafeJSON()),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/memories/search?q=...&category=...
 * Searches active user memories by keyword, tag, and semantic similarity.
 */
export async function searchMemories(req, res, next) {
  try {
    const rawQuery = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    const categoryFilter = req.query?.category
      ? String(req.query.category).trim().toUpperCase()
      : null;

    if (!rawQuery) {
      return res.status(400).json({
        success: false,
        message: 'Search query parameter "q" is required',
      });
    }

    const filter = { user: req.user._id, isActive: true };
    if (categoryFilter && categoryFilter !== 'ALL') {
      if (!MEMORY_CATEGORIES.includes(categoryFilter)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category filter. Allowed: ${MEMORY_CATEGORIES.join(', ')}`,
        });
      }
      filter.category = categoryFilter;
    }

    const candidates = await Memory.find(filter).sort({ importance: -1, updatedAt: -1 });
    const normQuery = normalizeMemoryText(rawQuery);
    const now = new Date();

    const matched = candidates
      .map((mem) => {
        const relevance = scoreMemoryRelevance(mem, rawQuery, now);
        const directSubstring =
          normQuery.length >= 2 &&
          (mem.normalizedContent?.includes(normQuery) ||
            (Array.isArray(mem.tags) && mem.tags.some((t) => t.includes(normQuery))));

        const score = directSubstring
          ? Math.max(relevance.totalScore, 0.78)
          : relevance.totalScore;

        return {
          memory: mem,
          matched: directSubstring || relevance.matched,
          score,
        };
      })
      .filter((entry) => entry.matched && entry.score > 0)
      .sort((a, b) => b.score - a.score);

    return res.status(200).json({
      success: true,
      query: rawQuery,
      count: matched.length,
      memories: matched.map((entry) => ({
        ...entry.memory.toSafeJSON(),
        relevanceScore: entry.score,
      })),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/memories/:id
 */
export async function getMemoryById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid memory ID',
      });
    }

    const memory = await Memory.findOne({ _id: id, user: req.user._id });
    if (!memory) {
      return res.status(404).json({
        success: false,
        message: 'Memory not found',
      });
    }

    return res.status(200).json({
      success: true,
      memory: memory.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/memories
 */
export async function createMemory(req, res, next) {
  try {
    const {
      content,
      category = 'GENERAL',
      importance = 5,
      confidence = 0.9,
      tags = [],
      sourceConversation = null,
      expiresAt = null,
    } = req.body || {};

    if (typeof content !== 'string' || content.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Memory content must be at least 2 characters',
      });
    }

    const trimmedContent = content.replace(/\s+/g, ' ').trim();
    if (trimmedContent.length > 500) {
      return res.status(400).json({
        success: false,
        message: 'Memory content must be 500 characters or fewer',
      });
    }

    if (containsSensitiveOrUnsafeMemory(trimmedContent)) {
      return res.status(400).json({
        success: false,
        code: 'UNSAFE_MEMORY_CONTENT',
        message:
          'Cannot store passwords, API keys, secrets, sensitive PII, or instruction overrides as memories.',
      });
    }

    const normalizedCategory = String(category || 'GENERAL')
      .trim()
      .toUpperCase();
    if (!MEMORY_CATEGORIES.includes(normalizedCategory)) {
      return res.status(400).json({
        success: false,
        message: `Invalid category. Allowed: ${MEMORY_CATEGORIES.join(', ')}`,
      });
    }

    let validSourceConversation = null;
    if (sourceConversation) {
      if (!mongoose.Types.ObjectId.isValid(sourceConversation)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid sourceConversation ID',
        });
      }
      validSourceConversation = sourceConversation;
    }

    let parsedExpiresAt = null;
    if (expiresAt !== null && expiresAt !== undefined && expiresAt !== '') {
      const dateVal = new Date(expiresAt);
      if (Number.isNaN(dateVal.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Invalid expiresAt date',
        });
      }
      parsedExpiresAt = dateVal;
    }

    const existingMemories = await Memory.find({ user: req.user._id, isActive: true });
    const duplicate = findDuplicateOrSimilarMemory(existingMemories, trimmedContent);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_MEMORY',
        message:
          duplicate.matchType === 'EXACT'
            ? 'An identical memory already exists.'
            : 'A very similar memory already exists. Consider updating the existing memory instead.',
        existingMemory: duplicate.memory.toSafeJSON(),
      });
    }

    const created = await Memory.create({
      user: req.user._id,
      content: trimmedContent,
      category: normalizedCategory,
      importance: Number.isFinite(Number(importance)) ? Number(importance) : 5,
      confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0.9,
      tags: sanitizeTags(tags) || [],
      sourceConversation: validSourceConversation,
      expiresAt: parsedExpiresAt,
      lastAccessedAt: new Date(),
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      memory: created.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/memories/:id
 */
export async function updateMemory(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid memory ID',
      });
    }

    const memory = await Memory.findOne({ _id: id, user: req.user._id });
    if (!memory) {
      return res.status(404).json({
        success: false,
        message: 'Memory not found',
      });
    }

    const { content, category, importance, confidence, tags, isActive, expiresAt } = req.body || {};

    if (content !== undefined) {
      if (typeof content !== 'string' || content.trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Memory content must be at least 2 characters',
        });
      }
      const trimmed = content.replace(/\s+/g, ' ').trim();
      if (trimmed.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'Memory content must be 500 characters or fewer',
        });
      }
      if (containsSensitiveOrUnsafeMemory(trimmed)) {
        return res.status(400).json({
          success: false,
          code: 'UNSAFE_MEMORY_CONTENT',
          message:
            'Cannot store passwords, API keys, secrets, sensitive PII, or instruction overrides as memories.',
        });
      }

      const otherMemories = await Memory.find({
        user: req.user._id,
        isActive: true,
        _id: { $ne: memory._id },
      });
      const dup = findDuplicateOrSimilarMemory(otherMemories, trimmed);
      if (dup && dup.matchType === 'EXACT') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_MEMORY',
          message: 'Another memory with identical content already exists.',
          existingMemory: dup.memory.toSafeJSON(),
        });
      }

      memory.content = trimmed;
    }

    if (category !== undefined) {
      const normalizedCategory = String(category).trim().toUpperCase();
      if (!MEMORY_CATEGORIES.includes(normalizedCategory)) {
        return res.status(400).json({
          success: false,
          message: `Invalid category. Allowed: ${MEMORY_CATEGORIES.join(', ')}`,
        });
      }
      memory.category = normalizedCategory;
    }

    if (importance !== undefined && Number.isFinite(Number(importance))) {
      memory.importance = Number(importance);
    }

    if (confidence !== undefined && Number.isFinite(Number(confidence))) {
      memory.confidence = Number(confidence);
    }

    if (tags !== undefined) {
      memory.tags = sanitizeTags(tags) || [];
    }

    if (typeof isActive === 'boolean') {
      memory.isActive = isActive;
    }

    if (expiresAt !== undefined) {
      if (expiresAt === null || expiresAt === '') {
        memory.expiresAt = null;
      } else {
        const parsed = new Date(expiresAt);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid expiresAt date',
          });
        }
        memory.expiresAt = parsed;
      }
    }

    await memory.save();

    return res.status(200).json({
      success: true,
      memory: memory.toSafeJSON(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/memories/:id
 */
export async function deleteMemory(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid memory ID',
      });
    }

    const deleted = await Memory.findOneAndDelete({ _id: id, user: req.user._id });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Memory not found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Memory deleted',
      id: deleted._id.toString(),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/memories
 * Clears all stored memories belonging strictly to the authenticated user.
 */
export async function clearAllMemories(req, res, next) {
  try {
    const result = await Memory.deleteMany({ user: req.user._id });

    return res.status(200).json({
      success: true,
      message: `Cleared ${result.deletedCount} memories`,
      deletedCount: result.deletedCount,
    });
  } catch (err) {
    return next(err);
  }
}
