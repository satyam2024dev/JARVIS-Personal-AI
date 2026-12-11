export const DEFAULT_CHUNK_MAX_CHARS = 4500;
export const DEFAULT_CHUNK_OVERLAP_CHARS = 300;
export const MAX_CHUNKS_PER_DOCUMENT = 40;

/**
 * Formats a compact readable Markdown block for any extracted table mapped to a page.
 */
function formatTableForChunk(table) {
  const lines = [];
  if (table.caption) lines.push(`[${table.caption}]`);
  if (Array.isArray(table.headers) && table.headers.length > 0) {
    lines.push(`| ${table.headers.join(' | ')} |`);
    lines.push(`| ${table.headers.map(() => '---').join(' | ')} |`);
  }
  if (Array.isArray(table.rows)) {
    for (const row of table.rows.slice(0, 40)) {
      lines.push(`| ${row.join(' | ')} |`);
    }
  }
  return lines.join('\n');
}

/**
 * Splits oversized single-page text along paragraph and sentence boundaries cleanly,
 * applying optional overlap without cutting mid-word where avoidable.
 */
export function splitLongTextPreservingBoundaries(
  text = '',
  {
    maxChars = DEFAULT_CHUNK_MAX_CHARS,
    overlapChars = DEFAULT_CHUNK_OVERLAP_CHARS,
  } = {}
) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const paragraphs = clean.split(/\n{2,}/);
  const segments = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      segments.push(para);
      continue;
    }

    // Split overly long paragraphs along sentence boundaries
    const sentences = para.split(/(?<=[.!?])\s+/);
    let current = '';
    for (const sent of sentences) {
      if (sent.length > maxChars) {
        if (current) {
          segments.push(current.trim());
          current = '';
        }
        // Hard slice fallback only for giant unbroken tokens
        for (let i = 0; i < sent.length; i += maxChars) {
          segments.push(sent.slice(i, i + maxChars).trim());
        }
        continue;
      }

      const candidate = current ? `${current} ${sent}` : sent;
      if (candidate.length > maxChars) {
        segments.push(current.trim());
        current = sent;
      } else {
        current = candidate;
      }
    }
    if (current.trim()) {
      segments.push(current.trim());
    }
  }

  const slices = [];
  let buffer = '';

  for (const seg of segments) {
    const joined = buffer ? `${buffer}\n\n${seg}` : seg;
    if (joined.length <= maxChars) {
      buffer = joined;
    } else {
      if (buffer) {
        slices.push(buffer);
      }
      if (overlapChars > 0 && buffer) {
        const tail = buffer.slice(-overlapChars).trim();
        const overlapCandidate = tail && tail.length + seg.length + 2 <= maxChars
          ? `${tail}\n\n${seg}`
          : seg;
        buffer = overlapCandidate;
      } else {
        buffer = seg;
      }
    }
  }

  if (buffer) {
    slices.push(buffer);
  }

  return slices;
}

/**
 * Formats contiguous or discrete page numbers cleanly (e.g. [1,2,3,5] -> "1-3, 5").
 */
export function formatPageRange(pageNumbers = []) {
  const unique = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1))
  ).sort((a, b) => a - b);

  if (unique.length === 0) return '';

  const ranges = [];
  let start = unique[0];
  let prev = unique[0];

  for (let i = 1; i < unique.length; i += 1) {
    const cur = unique[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

/**
 * Builds page-aware, section-preserving bounded chunks from extracted DocumentRecord data.
 * Handles empty pages, OCR-derived pages, DOCX headings/tables, and multi-page documents.
 */
export function buildDocumentChunks(
  doc = {},
  {
    maxChars = DEFAULT_CHUNK_MAX_CHARS,
    overlapChars = DEFAULT_CHUNK_OVERLAP_CHARS,
    maxChunks = MAX_CHUNKS_PER_DOCUMENT,
  } = {}
) {
  const rawPages = Array.isArray(doc.pages) && doc.pages.length > 0
    ? [...doc.pages].sort((a, b) => a.pageNumber - b.pageNumber)
    : doc.extractedText
      ? [{ pageNumber: 1, text: String(doc.extractedText), extractionMethod: 'TEXT' }]
      : [];

  const allSections = Array.isArray(doc.sections) ? doc.sections : [];
  const allTables = Array.isArray(doc.tables) ? doc.tables : [];

  const emptyPageNumbers = [];
  const processedPageNumbers = [];
  const ocrPageNumbersIncluded = [];
  const pageBlocks = [];

  for (const page of rawPages) {
    const pageNum = Number(page.pageNumber) || 1;
    const rawText = (page.text || '').trim();
    const pageTables = allTables.filter((t) => (t.pageNumber || 1) === pageNum);

    if (!rawText && pageTables.length === 0) {
      emptyPageNumbers.push(pageNum);
      continue;
    }

    processedPageNumbers.push(pageNum);
    const isOcr = page.extractionMethod === 'OCR' || page.ocrStatus === 'COMPLETED';
    if (isOcr) {
      ocrPageNumbersIncluded.push(pageNum);
    }

    const pageSections = allSections
      .filter((s) => (s.pageNumber || 1) === pageNum && typeof s.heading === 'string')
      .map((s) => s.heading.trim())
      .filter(Boolean);

    // Also inspect lightweight Markdown/numbered headings if sections metadata isn't populated
    if (pageSections.length === 0 && rawText) {
      for (const line of rawText.split('\n').slice(0, 20)) {
        const mdHeading = line.match(/^#{1,4}\s+(.+)$/);
        if (mdHeading) {
          pageSections.push(mdHeading[1].trim().slice(0, 200));
        }
      }
    }

    const headerLabel = isOcr ? `[Page ${pageNum} · OCR]` : `[Page ${pageNum}]`;
    const tableBlocks = pageTables.map(formatTableForChunk).filter(Boolean);
    const fullPageBody = [rawText, ...tableBlocks].filter(Boolean).join('\n\n').trim();

    pageBlocks.push({
      pageNumber: pageNum,
      headerLabel,
      body: fullPageBody,
      isOcr,
      extractionMethod: isOcr ? 'OCR' : page.extractionMethod || 'TEXT',
      headings: Array.from(new Set(pageSections)),
    });
  }

  const chunks = [];
  let currentGroup = null;

  const flushGroup = () => {
    if (!currentGroup || chunks.length >= maxChunks) return;
    const combinedText = currentGroup.texts.join('\n\n').trim();
    const uniquePages = Array.from(new Set(currentGroup.pageNumbers)).sort((a, b) => a - b);
    chunks.push({
      chunkIndex: chunks.length,
      startPage: uniquePages[0],
      endPage: uniquePages[uniquePages.length - 1],
      pageNumbers: uniquePages,
      sectionHeadings: Array.from(new Set(currentGroup.headings)),
      extractionMethods: Array.from(new Set(currentGroup.methods)),
      hasOcrText: currentGroup.hasOcrText,
      charCount: combinedText.length,
      estimatedTokens: Math.ceil(combinedText.length / 4),
      text: combinedText,
    });
    currentGroup = null;
  };

  for (const block of pageBlocks) {
    if (chunks.length >= maxChunks) break;

    const labeledBlock = `${block.headerLabel}\n${block.body}`;

    // Single page exceeds maxChars: flush prior group and split this page cleanly along boundaries
    if (labeledBlock.length > maxChars) {
      flushGroup();
      const bodyBudget = Math.max(400, maxChars - block.headerLabel.length - 16);
      const splits = splitLongTextPreservingBoundaries(block.body, {
        maxChars: bodyBudget,
        overlapChars: Math.min(overlapChars, Math.floor(bodyBudget / 4)),
      });

      for (let i = 0; i < splits.length; i += 1) {
        if (chunks.length >= maxChunks) break;
        const partTag = splits.length > 1
          ? `[Page ${block.pageNumber}${block.isOcr ? ' · OCR' : ''} · Part ${i + 1}/${splits.length}]`
          : block.headerLabel;
        const chunkText = `${partTag}\n${splits[i]}`;
        chunks.push({
          chunkIndex: chunks.length,
          startPage: block.pageNumber,
          endPage: block.pageNumber,
          pageNumbers: [block.pageNumber],
          sectionHeadings: i === 0 ? block.headings : [],
          extractionMethods: [block.extractionMethod],
          hasOcrText: block.isOcr,
          charCount: chunkText.length,
          estimatedTokens: Math.ceil(chunkText.length / 4),
          text: chunkText,
        });
      }
      continue;
    }

    if (!currentGroup) {
      currentGroup = {
        texts: [labeledBlock],
        pageNumbers: [block.pageNumber],
        headings: [...block.headings],
        methods: [block.extractionMethod],
        hasOcrText: block.isOcr,
        totalChars: labeledBlock.length,
      };
      continue;
    }

    // Avoid merging a brand-new major section if the current chunk is already substantially filled
    const shouldBreakForSection =
      block.headings.length > 0 && currentGroup.totalChars >= Math.floor(maxChars * 0.6);

    if (
      !shouldBreakForSection &&
      currentGroup.totalChars + 2 + labeledBlock.length <= maxChars
    ) {
      currentGroup.texts.push(labeledBlock);
      currentGroup.pageNumbers.push(block.pageNumber);
      currentGroup.headings.push(...block.headings);
      currentGroup.methods.push(block.extractionMethod);
      currentGroup.hasOcrText = currentGroup.hasOcrText || block.isOcr;
      currentGroup.totalChars += 2 + labeledBlock.length;
    } else {
      flushGroup();
      currentGroup = {
        texts: [labeledBlock],
        pageNumbers: [block.pageNumber],
        headings: [...block.headings],
        methods: [block.extractionMethod],
        hasOcrText: block.isOcr,
        totalChars: labeledBlock.length,
      };
    }
  }

  flushGroup();

  const totalChars = chunks.reduce((acc, c) => acc + c.charCount, 0);

  return {
    chunks,
    stats: {
      totalPages: rawPages.length,
      nonEmptyPages: processedPageNumbers.length,
      processedPageNumbers,
      emptyPageNumbers,
      ocrPageNumbersIncluded: Array.from(new Set(ocrPageNumbersIncluded)).sort((a, b) => a - b),
      totalChunks: chunks.length,
      totalChars,
      processedPageRange: formatPageRange(processedPageNumbers),
    },
  };
}

/**
 * Validates and sanitizes structured summary payloads before saving to DocumentRecord.
 * Strips invented/out-of-range page numbers so summaries only cite actually processed pages.
 */
export function validateSummaryPayload(raw = {}, { validPageNumbers = [] } = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Summary payload must be a JSON object.');
  }

  const validPageSet = new Set(
    (Array.isArray(validPageNumbers) ? validPageNumbers : [])
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1)
  );

  const filterValidPages = (pages) => {
    if (!Array.isArray(pages)) return [];
    const cleaned = [];
    for (const p of pages) {
      const n = Number(p);
      if (Number.isInteger(n) && n >= 1 && (validPageSet.size === 0 || validPageSet.has(n))) {
        if (!cleaned.includes(n)) cleaned.push(n);
      }
    }
    return cleaned.sort((a, b) => a - b);
  };

  const cleanStrArr = (arr, maxItems = 25, maxLen = 500) => {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => typeof x === 'string' && x.trim())
      .map((x) => x.trim().slice(0, maxLen))
      .slice(0, maxItems);
  };

  const shortSummary =
    typeof raw.shortSummary === 'string' ? raw.shortSummary.trim().slice(0, 1200) : '';
  const detailedSummary =
    typeof raw.detailedSummary === 'string' ? raw.detailedSummary.trim().slice(0, 8000) : '';

  const sections = Array.isArray(raw.sections)
    ? raw.sections
        .filter((s) => s && typeof s.section === 'string' && s.section.trim() && typeof s.summary === 'string' && s.summary.trim())
        .slice(0, 30)
        .map((s) => ({
          section: s.section.trim().slice(0, 250),
          summary: s.summary.trim().slice(0, 2000),
          pages: filterValidPages(s.pages),
        }))
    : [];

  const definitions = Array.isArray(raw.definitions)
    ? raw.definitions
        .filter((d) => d && typeof d.term === 'string' && d.term.trim() && typeof d.definition === 'string' && d.definition.trim())
        .slice(0, 30)
        .map((d) => ({
          term: d.term.trim().slice(0, 150),
          definition: d.definition.trim().slice(0, 800),
        }))
    : [];

  return {
    shortSummary,
    detailedSummary,
    sections,
    keyPoints: cleanStrArr(raw.keyPoints, 25, 400),
    importantDates: cleanStrArr(raw.importantDates, 20, 250),
    definitions,
    actionItems: cleanStrArr(raw.actionItems, 20, 400),
    technicalConcepts: cleanStrArr(raw.technicalConcepts, 25, 250),
    conclusions: cleanStrArr(raw.conclusions, 15, 500),
    entities: cleanStrArr(raw.entities, 30, 150),
    sourcePageReferences: filterValidPages(raw.sourcePageReferences),
  };
}
