import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TEMP_DOCUMENT_DIR = path.resolve(__dirname, '../tmp/documents');
export const MAX_DOCUMENT_BYTES =
  Number(process.env.MAX_DOCUMENT_BYTES) > 0
    ? Number(process.env.MAX_DOCUMENT_BYTES)
    : 15 * 1024 * 1024; // 15 MB default

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.docx', '.txt']);

const LOW_TEXT_OCR_THRESHOLD = 35;
export const MAX_PDF_PAGES =
  Number(process.env.MAX_PDF_PAGES) > 0 ? Number(process.env.MAX_PDF_PAGES) : 200;
export const MAX_DOCX_ZIP_ENTRIES = 500;
export const MAX_DOCX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024; // 40 MB ZIP-bomb ceiling

async function verifySafeDocxArchive(zip) {
  const entryNames = Object.keys(zip.files || {});
  if (entryNames.length === 0 || entryNames.length > MAX_DOCX_ZIP_ENTRIES) {
    throw new Error(
      `DOCX archive entry count (${entryNames.length}) exceeds safe limit of ${MAX_DOCX_ZIP_ENTRIES}.`
    );
  }

  let totalUncompressedBytes = 0;
  for (const name of entryNames) {
    // Reject archive path-traversal entries
    const normalized = String(name).replace(/\\/g, '/');
    if (
      normalized.startsWith('/') ||
      normalized.split('/').includes('..') ||
      normalized.includes('\0')
    ) {
      throw new Error(`Unsafe path entry detected inside DOCX archive: "${name}".`);
    }

    const entry = zip.files[name];
    if (!entry || entry.dir) continue;

    const declaredUncompressed = entry._data?.uncompressedSize;
    if (typeof declaredUncompressed === 'number' && declaredUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new Error('DOCX archive exceeds safe uncompressed size limit.');
    }

    const lowerName = normalized.toLowerCase();
    const isCoreXml =
      lowerName === 'word/document.xml' ||
      lowerName === '[content_types].xml' ||
      lowerName.endsWith('.xml') ||
      lowerName.endsWith('.rels');

    if (isCoreXml) {
      const contentBytes = await entry.async('uint8array');
      totalUncompressedBytes += contentBytes.byteLength;
      if (totalUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
        throw new Error('DOCX archive exceeds safe decompressed XML size limit (possible ZIP bomb).');
      }

      const xmlPreview = Buffer.from(
        contentBytes.buffer,
        contentBytes.byteOffset,
        Math.min(contentBytes.byteLength, 65536)
      ).toString('utf8');
      if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlPreview)) {
        throw new Error('Unsafe XML DTD/ENTITY declarations are forbidden inside DOCX files.');
      }
    } else if (typeof declaredUncompressed === 'number' && declaredUncompressed > 0) {
      totalUncompressedBytes += declaredUncompressed;
      if (totalUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
        throw new Error('DOCX archive exceeds safe total uncompressed size limit.');
      }
    }
  }
}

export function ensureTempDocumentDir() {
  if (!fsSync.existsSync(TEMP_DOCUMENT_DIR)) {
    fsSync.mkdirSync(TEMP_DOCUMENT_DIR, { recursive: true });
  }
}

export function sanitizeDocumentFilename(originalName = 'document') {
  const base = path.basename(String(originalName || 'document')).replace(/\0/g, '');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
  return cleaned || 'uploaded_document';
}

export async function cleanupTempDocument(filePath) {
  if (!filePath || typeof filePath !== 'string') return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn('[DocumentProcessing] Failed to clean temp file:', filePath, err?.message);
    }
  }
}

function looksLikePdf(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function looksLikeZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  );
}

function validateStrictUtf8Text(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  // Block NUL bytes (binary executable/archive masquerading as .txt)
  if (buffer.includes(0x00)) return null;

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(buffer);
  } catch {
    return null;
  }
}

/**
 * Validates size, extension, declared MIME, and authentic file signature/content.
 */
export async function validateDocumentFile({
  buffer,
  originalName = 'document',
  declaredMimeType = '',
} = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded document is empty.');
  }

  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new Error(
      `Document exceeds the maximum upload size of ${Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024))} MB.`
    );
  }

  const fileName = sanitizeDocumentFilename(originalName);
  const ext = path.extname(fileName).toLowerCase();
  const normalizedMime = String(declaredMimeType || '').trim().toLowerCase();

  if (ext && !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension "${ext}". Allowed: .pdf, .docx, .txt.`);
  }

  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    !ALLOWED_DOCUMENT_MIME_TYPES.has(normalizedMime)
  ) {
    throw new Error(`Unsupported document MIME type "${normalizedMime}". Allowed: PDF, DOCX, TXT.`);
  }

  let detectedType = null;
  let canonicalMime = '';

  if (looksLikePdf(buffer)) {
    detectedType = 'PDF';
    canonicalMime = 'application/pdf';
  } else if (looksLikeZip(buffer)) {
    // Verify genuine DOCX OOXML archive contains word/document.xml and passes ZIP-bomb / XXE guards
    let zip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      zip = null;
    }

    if (zip && zip.file('word/document.xml')) {
      await verifySafeDocxArchive(zip);
      detectedType = 'DOCX';
      canonicalMime =
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
  } else {
    const decodedText = validateStrictUtf8Text(buffer);
    if (decodedText !== null) {
      detectedType = 'TXT';
      canonicalMime = 'text/plain';
    }
  }

  if (!detectedType) {
    throw new Error(
      'Invalid or corrupted document signature. Only valid PDF, DOCX, and UTF-8 TXT files are permitted.'
    );
  }

  const expectedExt = `.${detectedType.toLowerCase()}`;
  if (ext && ext !== expectedExt) {
    throw new Error(
      `Document content (${detectedType}) does not match file extension (${ext}).`
    );
  }

  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    normalizedMime !== canonicalMime
  ) {
    throw new Error(
      `Document content (${canonicalMime}) does not match declared MIME type (${normalizedMime}).`
    );
  }

  const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    fileName,
    fileType: detectedType,
    mimeType: canonicalMime,
    fileSizeBytes: buffer.length,
    fileHash,
  };
}

function decodeHtmlEntitiesMinimal(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripTags(html = '') {
  return decodeHtmlEntitiesMinimal(String(html).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts structured headings, paragraphs, and tables from Mammoth HTML output cleanly.
 */
function parseDocxHtmlStructure(html = '') {
  const sections = [];
  const tables = [];

  const headingRegex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hMatch;
  while ((hMatch = headingRegex.exec(html)) !== null) {
    const level = Number(hMatch[1]);
    const text = stripTags(hMatch[2]);
    if (text) {
      sections.push({ level, heading: text.slice(0, 300), pageNumber: 1 });
    }
  }

  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let tMatch;
  while ((tMatch = tableRegex.exec(html)) !== null) {
    const tableInner = tMatch[1];
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const rawRows = [];
    let rMatch;

    while ((rMatch = rowRegex.exec(tableInner)) !== null) {
      const cellRegex = /<(t[hd])[^>]*>([\s\S]*?)<\/\1>/gi;
      const cells = [];
      let cMatch;
      while ((cMatch = cellRegex.exec(rMatch[1])) !== null) {
        cells.push({
          isHeader: cMatch[1].toLowerCase() === 'th',
          text: stripTags(cMatch[2]),
        });
      }
      if (cells.length > 0) {
        rawRows.push(cells);
      }
    }

    if (rawRows.length > 0) {
      const headers = rawRows[0].map((c) => c.text);
      const dataRows = rawRows.slice(1).map((row) => row.map((c) => c.text));
      tables.push({
        pageNumber: 1,
        caption: `Table ${tables.length + 1}`,
        headers,
        rows: dataRows,
      });
    }
  }

  return { sections, tables };
}

/**
 * Reconstructs readable line text from PDF.js text items preserving Y-line breaks.
 */
function reconstructPdfPageText(items = []) {
  if (!Array.isArray(items) || items.length === 0) return '';

  const lines = [];
  let currentLine = [];
  let lastY = null;

  for (const item of items) {
    if (!item || typeof item.str !== 'string') continue;
    const text = item.str;
    const y = Array.isArray(item.transform) ? item.transform[5] : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
      if (currentLine.length > 0) {
        lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
        currentLine = [];
      }
    }

    if (text.trim()) {
      currentLine.push(text.trim());
    }
    if (y !== null) {
      lastY = y;
    }
    if (item.hasEOL && currentLine.length > 0) {
      lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
      currentLine = [];
      lastY = null;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
  }

  return lines.filter(Boolean).join('\n').trim();
}

export async function extractPdfDocument(buffer) {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableWorker: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;

  try {
    const metaResult = await pdfDoc.getMetadata().catch(() => ({}));
    const info = metaResult?.info || {};
    const numPages = pdfDoc.numPages || 1;

    if (numPages > MAX_PDF_PAGES) {
      throw new Error(
        `PDF page count (${numPages}) exceeds the maximum supported limit of ${MAX_PDF_PAGES} pages.`
      );
    }

    const pages = [];
    const ocrPageNumbers = [];
    const pageTextChunks = [];

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = reconstructPdfPageText(textContent?.items || []);
      const nonWhitespaceLen = pageText.replace(/\s+/g, '').length;
      const needsOcr = nonWhitespaceLen < LOW_TEXT_OCR_THRESHOLD;

      if (needsOcr) {
        ocrPageNumbers.push(pageNum);
      }

      pages.push({
        pageNumber: pageNum,
        text: pageText,
        extractionMethod: nonWhitespaceLen > 0 ? 'TEXT' : 'NONE',
        charCount: pageText.length,
        needsOcr,
      });

      if (pageText) {
        pageTextChunks.push(`[Page ${pageNum}]\n${pageText}`);
      }
    }

    const extractedText = pageTextChunks.join('\n\n').trim();
    const totalWords = extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0;

    return {
      pageCount: numPages,
      pages,
      sections: [],
      tables: [],
      ocrPageNumbers,
      extractedText,
      processingStatus: ocrPageNumbers.length > 0 ? 'NEEDS_OCR' : 'EXTRACTED',
      extractionStatus: ocrPageNumbers.length > 0 ? 'PARTIAL_OCR_NEEDED' : 'COMPLETE',
      metadata: {
        title: typeof info.Title === 'string' ? info.Title : '',
        author: typeof info.Author === 'string' ? info.Author : '',
        subject: typeof info.Subject === 'string' ? info.Subject : '',
        creator: typeof info.Creator === 'string' ? info.Creator : '',
        wordCount: totalWords,
        charCount: extractedText.length,
      },
    };
  } finally {
    if (typeof pdfDoc?.cleanup === 'function') {
      await pdfDoc.cleanup().catch(() => {});
    }
    if (typeof pdfDoc?.destroy === 'function') {
      await pdfDoc.destroy().catch(() => {});
    } else if (typeof loadingTask?.destroy === 'function') {
      await loadingTask.destroy().catch(() => {});
    }
  }
}

export async function extractDocxDocument(buffer) {
  const [htmlResult, rawResult] = await Promise.all([
    mammoth.convertToHtml({ buffer }),
    mammoth.extractRawText({ buffer }),
  ]);

  const { sections, tables } = parseDocxHtmlStructure(htmlResult?.value || '');
  const rawText = String(rawResult?.value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const words = rawText ? rawText.split(/\s+/).filter(Boolean).length : 0;

  return {
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
        text: rawText,
        extractionMethod: 'TEXT',
        charCount: rawText.length,
        needsOcr: false,
      },
    ],
    sections,
    tables,
    ocrPageNumbers: [],
    extractedText: rawText,
    processingStatus: 'EXTRACTED',
    extractionStatus: 'COMPLETE',
    metadata: {
      wordCount: words,
      charCount: rawText.length,
      paragraphCount: rawText ? rawText.split(/\n+/).length : 0,
      tableCount: tables.length,
      sectionCount: sections.length,
      conversionWarnings: Array.isArray(htmlResult?.messages)
        ? htmlResult.messages.slice(0, 5).map((m) => m.message)
        : [],
    },
  };
}

export async function extractTxtDocument(buffer) {
  const decoded = validateStrictUtf8Text(buffer);
  if (decoded === null) {
    throw new Error('Text file must be valid UTF-8 without binary NUL bytes.');
  }

  const normalized = decoded.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  const lines = normalized ? normalized.split('\n') : [];
  const words = normalized ? normalized.split(/\s+/).filter(Boolean).length : 0;

  // Detect Markdown-style headings if present in TXT
  const sections = [];
  for (const line of lines) {
    const mdMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (mdMatch) {
      sections.push({
        level: mdMatch[1].length,
        heading: mdMatch[2].trim().slice(0, 300),
        pageNumber: 1,
      });
    }
  }

  return {
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
        text: normalized,
        extractionMethod: 'TEXT',
        charCount: normalized.length,
        needsOcr: false,
      },
    ],
    sections,
    tables: [],
    ocrPageNumbers: [],
    extractedText: normalized,
    processingStatus: 'EXTRACTED',
    extractionStatus: 'COMPLETE',
    metadata: {
      lineCount: lines.length,
      wordCount: words,
      charCount: normalized.length,
    },
  };
}

/**
 * Extracts normalized text, pages, metadata, headings, and tables according to validated fileType.
 */
export async function extractDocumentContent(buffer, fileType) {
  if (fileType === 'PDF') return extractPdfDocument(buffer);
  if (fileType === 'DOCX') return extractDocxDocument(buffer);
  if (fileType === 'TXT') return extractTxtDocument(buffer);
  throw new Error(`Unsupported document type "${fileType}".`);
}
