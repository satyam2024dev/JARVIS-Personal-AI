import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TEMP_OCR_STAGING_DIR = path.resolve(__dirname, '../tmp/ocr-staging');
export const DEFAULT_OCR_RENDER_SCALE = 2.0;
export const MIN_OCR_RENDER_SCALE = 1.0;
export const MAX_OCR_RENDER_SCALE = 3.0;
export const MAX_RENDER_DIMENSION_PX = 3200;
export const MAX_OCR_PAGES_PER_JOB =
  Number(process.env.MAX_OCR_PAGES_PER_JOB) > 0
    ? Number(process.env.MAX_OCR_PAGES_PER_JOB)
    : 20;

export function ensureOcrStagingDir() {
  if (!fsSync.existsSync(TEMP_OCR_STAGING_DIR)) {
    fsSync.mkdirSync(TEMP_OCR_STAGING_DIR, { recursive: true });
  }
}

export function getOcrStagingPath(documentId) {
  const safeId = String(documentId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) throw new Error('Invalid document ID for staging');
  return path.join(TEMP_OCR_STAGING_DIR, `${safeId}.pdf`);
}

export async function stagePdfForOcr(documentId, pdfBuffer) {
  ensureOcrStagingDir();
  const targetPath = getOcrStagingPath(documentId);
  await fs.writeFile(targetPath, pdfBuffer);
}

export async function readStagedPdfForOcr(documentId) {
  const targetPath = getOcrStagingPath(documentId);
  return fs.readFile(targetPath);
}

export async function cleanupOcrStaging(documentId) {
  try {
    const targetPath = getOcrStagingPath(documentId);
    await fs.unlink(targetPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn('[PdfRenderer] Failed to clean OCR staging file:', err?.message);
    }
  }
}

export function validatePdfHeaderBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) {
    throw new Error('PDF buffer is empty or truncated.');
  }
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Invalid PDF signature; refusing to render non-PDF content.');
  }
}

export function normalizeRenderScale(rawScale) {
  if (rawScale === undefined || rawScale === null || rawScale === '') {
    return DEFAULT_OCR_RENDER_SCALE;
  }
  const num = Number(rawScale);
  if (!Number.isFinite(num)) {
    throw new Error('Render scale must be a finite number.');
  }
  return Math.min(MAX_OCR_RENDER_SCALE, Math.max(MIN_OCR_RENDER_SCALE, num));
}

/**
 * Renders ONLY the requested 1-based page numbers from a validated PDF buffer into PNG buffers,
 * enforcing page limits, dimension bounds, and immediate canvas disposal.
 */
export async function renderSelectedPdfPages({
  pdfBuffer,
  pageNumbers = [],
  scale = DEFAULT_OCR_RENDER_SCALE,
  maxDimension = MAX_RENDER_DIMENSION_PX,
  signal = null,
  onPageRendered = null,
} = {}) {
  validatePdfHeaderBuffer(pdfBuffer);

  const safeScale = normalizeRenderScale(scale);
  const uniqueSortedPages = Array.from(
    new Set(
      (Array.isArray(pageNumbers) ? pageNumbers : [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1)
    )
  ).sort((a, b) => a - b);

  if (uniqueSortedPages.length === 0) {
    return [];
  }

  if (uniqueSortedPages.length > MAX_OCR_PAGES_PER_JOB) {
    throw new Error(
      `OCR request selects ${uniqueSortedPages.length} pages, exceeding the limit of ${MAX_OCR_PAGES_PER_JOB} pages per job.`
    );
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    useSystemFonts: true,
    disableWorker: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;

  try {
    const numPages = pdfDoc.numPages || 1;
    for (const pageNum of uniqueSortedPages) {
      if (pageNum > numPages) {
        throw new Error(
          `Requested page ${pageNum} exceeds document page count (${numPages}).`
        );
      }
    }

    const canvasFactory = pdfDoc.canvasFactory;
    const rendered = [];

    for (const pageNum of uniqueSortedPages) {
      if (signal?.aborted) {
        const abortErr = new Error('PDF rendering cancelled.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });

      // Bound maximum rendered pixel dimensions to protect server memory
      const desiredScale = safeScale;
      const maxRatio = Math.max(
        (baseViewport.width * desiredScale) / maxDimension,
        (baseViewport.height * desiredScale) / maxDimension,
        1
      );
      const effectiveScale = desiredScale / maxRatio;
      const viewport = page.getViewport({ scale: effectiveScale });
      const width = Math.max(1, Math.floor(viewport.width));
      const height = Math.max(1, Math.floor(viewport.height));

      const canvasAndContext = canvasFactory.create(width, height);
      try {
        // Fill opaque white background so transparent PDFs are legible to Tesseract
        canvasAndContext.context.fillStyle = '#ffffff';
        canvasAndContext.context.fillRect(0, 0, width, height);

        await page.render({
          canvas: canvasAndContext.canvas,
          canvasContext: canvasAndContext.context,
          viewport,
        }).promise;

        const pngBuffer = canvasAndContext.canvas.toBuffer('image/png');
        const entry = {
          pageNumber: pageNum,
          buffer: pngBuffer,
          width,
          height,
          scale: Number(effectiveScale.toFixed(2)),
        };

        if (typeof onPageRendered === 'function') {
          await onPageRendered(entry);
        } else {
          rendered.push(entry);
        }
      } finally {
        canvasFactory.destroy(canvasAndContext);
        if (typeof page.cleanup === 'function') {
          page.cleanup();
        }
      }
    }

    return rendered;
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
