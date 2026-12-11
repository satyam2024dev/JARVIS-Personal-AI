import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorker } from 'tesseract.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TESSDATA_CACHE_DIR = path.resolve(__dirname, '../tessdata');
export const TEMP_OCR_RENDER_DIR = path.resolve(__dirname, '../tmp/ocr-frames');
export const SUPPORTED_OCR_LANGUAGES = new Set(['eng']);
export const MAX_CONCURRENT_OCR_JOBS = 2;

let activeOcrJobs = 0;

function ensureOcrDirs() {
  if (!fsSync.existsSync(TESSDATA_CACHE_DIR)) {
    fsSync.mkdirSync(TESSDATA_CACHE_DIR, { recursive: true });
  }
  if (!fsSync.existsSync(TEMP_OCR_RENDER_DIR)) {
    fsSync.mkdirSync(TEMP_OCR_RENDER_DIR, { recursive: true });
  }
}

export function validateOcrLanguage(language = 'eng') {
  const normalized = String(language || 'eng').trim().toLowerCase();
  if (!SUPPORTED_OCR_LANGUAGES.has(normalized)) {
    throw new Error(
      `Unsupported OCR language "${normalized}". Supported: ${Array.from(SUPPORTED_OCR_LANGUAGES).join(', ')}.`
    );
  }
  return normalized;
}

export function getActiveOcrJobCount() {
  return activeOcrJobs;
}

/**
 * Runs a single OCR worker session cleanly over a list of page images or callback provider,
 * guaranteeing temporary frame cleanup and Tesseract worker shutdown.
 */
export async function runWithOcrWorker(language = 'eng', taskFn) {
  const safeLang = validateOcrLanguage(language);

  if (activeOcrJobs >= MAX_CONCURRENT_OCR_JOBS) {
    const busyErr = new Error(
      'OCR engine is currently at capacity with concurrent jobs. Please try again shortly.'
    );
    busyErr.statusCode = 429;
    busyErr.code = 'OCR_ENGINE_BUSY';
    throw busyErr;
  }

  ensureOcrDirs();
  activeOcrJobs += 1;

  let worker = null;
  try {
    worker = await createWorker(safeLang, 1, {
      cachePath: TESSDATA_CACHE_DIR,
    });

    const recognizeBuffer = async ({ pageNumber, imageBuffer }) => {
      const startedMs = Date.now();
      let tempFramePath = null;

      try {
        if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
          throw new Error(`Rendered image buffer for page ${pageNumber} is empty.`);
        }

        // Write temp PNG safely and clean immediately in finally
        tempFramePath = path.join(
          TEMP_OCR_RENDER_DIR,
          `page-${pageNumber}-${crypto.randomUUID().slice(0, 8)}.png`
        );
        await fs.writeFile(tempFramePath, imageBuffer);

        const result = await worker.recognize(tempFramePath);
        const rawText = typeof result?.data?.text === 'string' ? result.data.text : '';
        const cleanedText = rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

        const rawConf = result?.data?.confidence;
        const confidence =
          cleanedText.length > 0 &&
          typeof rawConf === 'number' &&
          Number.isFinite(rawConf)
            ? Number(Math.min(100, Math.max(0, rawConf)).toFixed(2))
            : null;

        return {
          pageNumber,
          status: 'COMPLETED',
          text: cleanedText,
          confidence,
          durationMs: Date.now() - startedMs,
          error: null,
          completedAt: new Date(),
        };
      } catch (err) {
        return {
          pageNumber,
          status: 'FAILED',
          text: '',
          confidence: null,
          durationMs: Date.now() - startedMs,
          error: err?.message || 'OCR failed on page.',
          completedAt: null,
        };
      } finally {
        if (tempFramePath) {
          await fs.unlink(tempFramePath).catch(() => {});
        }
      }
    };

    return await taskFn(recognizeBuffer);
  } finally {
    if (worker) {
      await worker.terminate().catch(() => {});
    }
    activeOcrJobs = Math.max(0, activeOcrJobs - 1);
  }
}
