import Memory, {
  computeMemorySimilarity,
  normalizeMemoryText,
  tokenizeMemoryText,
} from '../models/Memory.js';

const DEFAULT_RETRIEVAL_LIMIT = 6;
const MIN_RELEVANCE_THRESHOLD = 0.16;

const CATEGORY_INTENT_HINTS = {
  PREFERENCES: [
    'prefer',
    'style',
    'concise',
    'detailed',
    'short',
    'brief',
    'format',
    'tone',
    'explain',
    'answer',
    'language',
    'example',
    'voice',
  ],
  PROJECTS: [
    'project',
    'jarvis',
    'app',
    'build',
    'code',
    'react',
    'node',
    'mongodb',
    'express',
    'backend',
    'frontend',
    'api',
    'feature',
    'stack',
    'repo',
    'architecture',
  ],
  WORK: [
    'work',
    'job',
    'company',
    'role',
    'team',
    'client',
    'internship',
    'interview',
    'resume',
    'office',
    'career',
  ],
  EDUCATION: [
    'college',
    'university',
    'degree',
    'semester',
    'exam',
    'study',
    'course',
    'dsa',
    'assignment',
    'gpa',
    'subject',
    'syllabus',
  ],
  GOALS: [
    'goal',
    'plan',
    'target',
    'deadline',
    'future',
    'learn',
    'roadmap',
    'improve',
    'prepare',
  ],
  PERSONAL: [
    'name',
    'who',
    'me',
    'about',
    'live',
    'city',
    'location',
    'timezone',
    'birthday',
    'hobby',
    'interest',
  ],
};

const GENERAL_RECALL_PATTERNS = [
  /\bwhat do you know about me\b/i,
  /\bwhat do you remember\b/i,
  /\btell me about myself\b/i,
  /\bwho am i\b/i,
  /\bmy preferences\b/i,
  /\bmy projects?\b/i,
  /\bmy goals?\b/i,
  /\bmy background\b/i,
];

/**
 * Builds the MongoDB filter enforcing active, non-expired, user-owned memories.
 */
export function buildActiveMemoryFilter(userId, now = new Date()) {
  return {
    user: userId,
    isActive: true,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
}

/**
 * Scores how relevant a stored memory is to the user's current query.
 */
export function scoreMemoryRelevance(memory, query = '', now = new Date()) {
  const normQuery = normalizeMemoryText(query);
  const queryTokens = tokenizeMemoryText(query);
  const memTokens = new Set(tokenizeMemoryText(memory.content));
  const memTags = Array.isArray(memory.tags) ? memory.tags : [];

  const importanceScore = Math.min(1, Math.max(0.1, (memory.importance || 5) / 10));
  const confidenceScore = Math.min(1, Math.max(0.1, memory.confidence ?? 0.85));

  const updatedMs = memory.updatedAt ? new Date(memory.updatedAt).getTime() : now.getTime();
  const ageDays = Math.max(0, (now.getTime() - updatedMs) / (1000 * 60 * 60 * 24));
  const recencyScore = 1 / (1 + ageDays / 30);

  const isGeneralRecall = GENERAL_RECALL_PATTERNS.some((p) => p.test(query));

  let keywordCoverage = 0;
  let tagScore = 0;
  let categoryBoost = 0;
  let similarityScore = 0;

  if (queryTokens.length > 0) {
    let matchedCount = 0;
    for (const token of queryTokens) {
      if (memTokens.has(token)) {
        matchedCount += 1;
      } else {
        // Partial prefix match for stemmed words (e.g., react/reactjs, project/projects)
        for (const mt of memTokens) {
          if (mt.length >= 4 && token.length >= 4 && (mt.startsWith(token) || token.startsWith(mt))) {
            matchedCount += 0.65;
            break;
          }
        }
      }
    }
    keywordCoverage = Math.min(1, matchedCount / queryTokens.length);

    let tagHits = 0;
    for (const tag of memTags) {
      if (normQuery.includes(tag)) {
        tagHits += 1;
      }
    }
    tagScore = memTags.length > 0 ? Math.min(1, tagHits / Math.max(1, Math.min(2, memTags.length))) : 0;

    similarityScore = computeMemorySimilarity(memory.content, query);

    const hints = CATEGORY_INTENT_HINTS[memory.category] || [];
    const queryWords = new Set(normQuery ? normQuery.split(' ') : []);
    for (const hint of hints) {
      if (queryTokens.includes(hint) || queryWords.has(hint)) {
        categoryBoost = Math.min(0.45, categoryBoost + 0.2);
      }
    }
  }

  // High-importance user preferences (such as response style/formatting) softly apply across answers
  const preferenceBaseline =
    memory.category === 'PREFERENCES' && (memory.importance || 5) >= 6 ? 0.22 : 0;

  const lexicalRelevance = Math.max(
    keywordCoverage * 0.65 + tagScore * 0.25 + similarityScore * 0.35 + categoryBoost,
    preferenceBaseline
  );

  if (isGeneralRecall) {
    const recallScore = 0.55 + importanceScore * 0.25 + recencyScore * 0.1 + lexicalRelevance * 0.2;
    return {
      totalScore: Number(recallScore.toFixed(4)),
      lexicalRelevance,
      matched: true,
    };
  }

  // Require real lexical/category relevance before injecting domain memories
  if (lexicalRelevance < MIN_RELEVANCE_THRESHOLD) {
    return {
      totalScore: 0,
      lexicalRelevance,
      matched: false,
    };
  }

  const totalScore =
    lexicalRelevance * 0.62 +
    importanceScore * 0.23 +
    confidenceScore * 0.08 +
    recencyScore * 0.07;

  return {
    totalScore: Number(totalScore.toFixed(4)),
    lexicalRelevance,
    matched: true,
  };
}

/**
 * Retrieves top relevant active memories strictly scoped to `userId`.
 */
export async function retrieveRelevantMemories({
  userId,
  query = '',
  limit = DEFAULT_RETRIEVAL_LIMIT,
} = {}) {
  if (!userId) return [];

  const now = new Date();
  const safeLimit = Math.min(12, Math.max(1, Number(limit) || DEFAULT_RETRIEVAL_LIMIT));

  const activeMemories = await Memory.find(buildActiveMemoryFilter(userId, now))
    .sort({ importance: -1, updatedAt: -1 })
    .limit(100);

  if (!activeMemories.length) {
    return [];
  }

  const scored = activeMemories
    .map((mem) => {
      const scoreInfo = scoreMemoryRelevance(mem, query, now);
      return {
        memory: mem,
        ...scoreInfo,
      };
    })
    .filter((entry) => entry.matched && entry.totalScore > 0)
    .sort((a, b) => b.totalScore - a.totalScore)
    .slice(0, safeLimit);

  if (scored.length === 0) {
    return [];
  }

  const selectedIds = scored.map((entry) => entry.memory._id);
  await Memory.updateMany(
    { _id: { $in: selectedIds }, user: userId },
    { $set: { lastAccessedAt: now } }
  );

  return scored.map((entry) => ({
    ...entry.memory.toSafeJSON(),
    relevanceScore: entry.totalScore,
  }));
}
