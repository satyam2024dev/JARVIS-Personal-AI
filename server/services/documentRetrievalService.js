import { buildDocumentChunks } from './documentChunkingService.js';

export const DEFAULT_MAX_RETRIEVED_CHUNKS = 5;
export const DEFAULT_MAX_CONTEXT_CHARS = 12000;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'and',
  'or', 'but', 'that', 'this', 'these', 'those', 'it', 'its', 'what', 'which',
  'who', 'whom', 'where', 'when', 'why', 'how', 'does', 'do', 'did', 'can',
  'could', 'would', 'should', 'will', 'about', 'into', 'between', 'from',
  'me', 'my', 'our', 'your', 'please', 'tell', 'explain', 'give', 'find',
  'show', 'list', 'document', 'report', 'file', 'text',
]);

const BROAD_DOCUMENT_QUERY_PATTERN =
  /\b(summarize|summary|overview|main\s+conclusions?|key\s+points?|overall|main\s+idea|what\s+is\s+this)\b/i;

function normalizeText(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeKeywords(text = '') {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((tok) => tok.length > 1 && !STOP_WORDS.has(tok));
}

function buildBigrams(tokens = []) {
  const bigrams = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    bigrams.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return bigrams;
}

function extractExplicitPageAndSectionCues(question = '') {
  const pageMatches = [];
  const pageRegex = /\b(?:page|pg|p\.?)\s*(\d{1,4})\b/gi;
  let m;
  while ((m = pageRegex.exec(question)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 1) pageMatches.push(n);
  }

  const sectionCues = [];
  const secRegex = /\b(?:chapter|section|part|appendix)\s+([a-z0-9.\-]+)\b/gi;
  while ((m = secRegex.exec(question)) !== null) {
    sectionCues.push(m[0].toLowerCase(), m[1].toLowerCase());
  }

  const wantsTable = /\b(table|rows?|columns?|metrics?|values?|budget|comparison|compare)\b/i.test(
    question
  );

  return {
    explicitPages: Array.from(new Set(pageMatches)),
    sectionCues: Array.from(new Set(sectionCues)),
    wantsTable,
  };
}

/**
 * Ranks chunk passages using multi-signal hybrid lexical retrieval:
 * - IDF-weighted token coverage + prefix stem matching
 * - Exact bigram phrase matching
 * - Section heading alignment & chapter/section cues
 * - Explicit page citation targeting ("page 5")
 * - Markdown table structure boost
 */
export function rankDocumentChunks(chunks = [], question = '') {
  if (!Array.isArray(chunks) || chunks.length === 0) return [];

  const qTokens = tokenizeKeywords(question);
  const qTokenSet = new Set(qTokens);
  const qBigrams = buildBigrams(qTokens);
  const qNorm = normalizeText(question);
  const cues = extractExplicitPageAndSectionCues(question);
  const isBroadQuery = BROAD_DOCUMENT_QUERY_PATTERN.test(question);

  // Compute IDF across chunks for discriminative weighting
  const chunkTokensList = chunks.map((c) => new Set(tokenizeKeywords(c.text)));
  const docFreq = new Map();
  for (const tokSet of chunkTokensList) {
    for (const tok of tokSet) {
      docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
    }
  }
  const N = chunks.length;

  const scored = chunks.map((chunk, idx) => {
    const chunkNorm = normalizeText(chunk.text);
    const chunkTokens = chunkTokensList[idx];
    const headingsNorm = (chunk.sectionHeadings || []).map((h) => normalizeText(h)).join(' ');
    const hasTable = /\|[^\n]+\|\n\|\s*---/.test(chunk.text || '');

    let idfHitSum = 0;
    let maxPossibleIdf = 0;
    let exactTokenHits = 0;

    for (const qt of qTokenSet) {
      const df = docFreq.get(qt) || 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      maxPossibleIdf += idf;

      if (chunkTokens.has(qt)) {
        exactTokenHits += 1;
        idfHitSum += idf;
      } else if (qt.length >= 4) {
        for (const ct of chunkTokens) {
          if (ct.length >= 4 && (ct.startsWith(qt) || qt.startsWith(ct))) {
            exactTokenHits += 0.65;
            idfHitSum += idf * 0.7;
            break;
          }
        }
      }
    }

    const tokenCoverage =
      maxPossibleIdf > 0 ? Math.min(1, idfHitSum / maxPossibleIdf) : 0;

    // Bigram phrase bonus
    let bigramHits = 0;
    for (const bg of qBigrams) {
      if (chunkNorm.includes(bg)) bigramHits += 1;
    }
    const bigramScore = qBigrams.length > 0 ? Math.min(0.4, (bigramHits / qBigrams.length) * 0.4) : 0;

    // Section / chapter heading boost
    let headingScore = 0;
    if (headingsNorm) {
      for (const qt of qTokenSet) {
        if (headingsNorm.includes(qt)) headingScore += 0.12;
      }
      for (const cue of cues.sectionCues) {
        if (headingsNorm.includes(cue) || chunkNorm.includes(cue)) {
          headingScore += 0.35;
        }
      }
    } else {
      for (const cue of cues.sectionCues) {
        if (chunkNorm.includes(cue)) headingScore += 0.3;
      }
    }

    // Explicit page reference boost ("on page 5")
    let pageBoost = 0;
    if (cues.explicitPages.length > 0) {
      const chunkPageSet = new Set(chunk.pageNumbers || []);
      for (const targetPage of cues.explicitPages) {
        if (chunkPageSet.has(targetPage)) {
          pageBoost += 0.65;
        }
      }
    }

    // Table alignment boost
    const tableBoost = cues.wantsTable && hasTable ? 0.25 : 0;

    // Exact multi-word substring boost
    const phraseBoost =
      qNorm.length >= 10 && chunkNorm.includes(qNorm) ? 0.3 : 0;

    let totalScore =
      tokenCoverage * 0.65 +
      bigramScore +
      Math.min(0.45, headingScore) +
      pageBoost +
      tableBoost +
      phraseBoost;

    if (isBroadQuery && totalScore === 0) {
      // Slightly prefer earlier/intro and concluding chunks on broad overview queries
      totalScore = idx === 0 || idx === chunks.length - 1 ? 0.2 : 0.1;
    }

    return {
      ...chunk,
      relevanceScore: Number(totalScore.toFixed(4)),
      exactTokenHits,
      matchedExplicitPage: pageBoost > 0,
    };
  });

  return scored.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    return a.chunkIndex - b.chunkIndex;
  });
}

/**
 * Retrieves top relevant, deduplicated chunks for a user question across extracted PDF/OCR/DOCX/TXT pages.
 */
export function retrieveRelevantDocumentChunks({
  doc,
  question,
  maxChunks = DEFAULT_MAX_RETRIEVED_CHUNKS,
  maxChars = DEFAULT_MAX_CONTEXT_CHARS,
} = {}) {
  const { chunks, stats } = buildDocumentChunks(doc, {
    maxChars: 2400,
    overlapChars: 200,
    maxChunks: 60,
  });

  if (chunks.length === 0) {
    return {
      retrievedChunks: [],
      contextText: '',
      retrievedPageNumbers: [],
      stats,
      hasMatchedEvidence: false,
    };
  }

  const ranked = rankDocumentChunks(chunks, question);
  const safeMaxChunks = Math.min(10, Math.max(1, Number(maxChunks) || DEFAULT_MAX_RETRIEVED_CHUNKS));

  const seenFingerprints = new Set();
  const selected = [];
  let charSum = 0;

  for (const chunk of ranked) {
    if (selected.length >= safeMaxChunks) break;

    const fingerprint = normalizeText(chunk.text).slice(0, 160);
    if (seenFingerprints.has(fingerprint)) continue;

    if (charSum + chunk.charCount > maxChars && selected.length > 0) {
      continue;
    }

    seenFingerprints.add(fingerprint);
    selected.push(chunk);
    charSum += chunk.charCount;
  }

  // Re-order selected passages in natural reading order for clearer LLM comprehension
  selected.sort((a, b) => a.chunkIndex - b.chunkIndex);

  const built = buildDocumentContext(selected, { maxChars });
  const hasMatchedEvidence = selected.some((c) => c.relevanceScore > 0.05);

  return {
    retrievedChunks: selected,
    contextText: built.contextText,
    retrievedPageNumbers: built.retrievedPageNumbers,
    stats,
    hasMatchedEvidence,
  };
}

/**
 * Formats retrieved passages into a bounded, page-labeled untrusted evidence block.
 */
export function buildDocumentContext(chunks = [], { maxChars = DEFAULT_MAX_CONTEXT_CHARS } = {}) {
  const sections = [];
  const pageSet = new Set();
  let runningLen = 0;

  for (const chunk of chunks) {
    const pages = Array.isArray(chunk.pageNumbers) ? chunk.pageNumbers : [];
    const headingNote =
      Array.isArray(chunk.sectionHeadings) && chunk.sectionHeadings.length > 0
        ? ` | Headings: ${chunk.sectionHeadings.join(', ')}`
        : '';
    const ocrNote = chunk.hasOcrText ? ' | Contains OCR text' : '';
    const block = `--- Passage (Pages: ${pages.join(', ')}${headingNote}${ocrNote}) ---\n${chunk.text}`;

    if (runningLen + block.length > maxChars && sections.length > 0) {
      break;
    }

    sections.push(block);
    runningLen += block.length;
    for (const p of pages) {
      if (Number.isInteger(p) && p >= 1) pageSet.add(p);
    }
  }

  return {
    contextText: sections.join('\n\n'),
    retrievedPageNumbers: Array.from(pageSet).sort((a, b) => a - b),
    totalChars: runningLen,
  };
}

/**
 * Validates and sanitizes Gemini Q&A output, stripping fabricated page references
 * and verifying confidence / evidence schema strictly.
 */
export function validateDocumentAnswer(raw = {}, { validPageNumbers = [] } = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Document Q&A output must be a JSON object.');
  }

  const validPageSet = new Set(
    (Array.isArray(validPageNumbers) ? validPageNumbers : [])
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1)
  );

  const answer = typeof raw.answer === 'string' ? raw.answer.trim().slice(0, 12000) : '';
  if (!answer) {
    throw new Error('Document Q&A response did not include an answer.');
  }

  const insufficientInformation = Boolean(raw.insufficientInformation);

  const rawConf = typeof raw.confidence === 'string' ? raw.confidence.trim().toUpperCase() : '';
  const confidence = ['HIGH', 'MEDIUM', 'LOW'].includes(rawConf)
    ? insufficientInformation && rawConf === 'HIGH'
      ? 'LOW'
      : rawConf
    : insufficientInformation
      ? 'LOW'
      : 'MEDIUM';

  const sourcePageReferences = [];
  if (Array.isArray(raw.sourcePageReferences)) {
    for (const p of raw.sourcePageReferences) {
      const n = Number(p);
      if (Number.isInteger(n) && n >= 1 && (validPageSet.size === 0 || validPageSet.has(n))) {
        if (!sourcePageReferences.includes(n)) sourcePageReferences.push(n);
      }
    }
  }
  sourcePageReferences.sort((a, b) => a - b);

  const supportingEvidence = [];
  if (Array.isArray(raw.supportingEvidence)) {
    for (const ev of raw.supportingEvidence.slice(0, 10)) {
      if (!ev || typeof ev.excerpt !== 'string' || !ev.excerpt.trim()) continue;
      const p = Number(ev.page);
      if (!Number.isInteger(p) || p < 1) continue;
      if (validPageSet.size > 0 && !validPageSet.has(p)) continue;

      supportingEvidence.push({
        page: p,
        excerpt: ev.excerpt.trim().slice(0, 1000),
      });
      if (!sourcePageReferences.includes(p)) {
        sourcePageReferences.push(p);
      }
    }
  }
  sourcePageReferences.sort((a, b) => a - b);

  // If answer admits missing info, never return contradictory fabricated evidence pages unless verified
  return {
    answer,
    sourcePageReferences: insufficientInformation ? [] : sourcePageReferences,
    supportingEvidence: insufficientInformation ? [] : supportingEvidence,
    confidence,
    insufficientInformation,
  };
}
