import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TEMP_VISION_DIR = path.resolve(__dirname, '../tmp/vision');
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function ensureTempVisionDir() {
  if (!fsSync.existsSync(TEMP_VISION_DIR)) {
    fsSync.mkdirSync(TEMP_VISION_DIR, { recursive: true });
  }
}

export function sanitizeImageFilename(originalName = 'image') {
  const base = path.basename(String(originalName || 'image')).replace(/\0/g, '');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
  return cleaned || 'upload_image';
}

/**
 * Verifies real image format via binary magic bytes rather than trusting extension or Content-Type.
 */
export function detectImageMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

/**
 * Validates size, declared MIME type, and authentic binary magic-byte signature.
 */
export function validateAndPrepareImage({
  buffer,
  originalName = 'image',
  declaredMimeType = '',
} = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded image file is empty.');
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`Image size exceeds maximum limit of ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`);
  }

  const normalizedDeclared = String(declaredMimeType || '').trim().toLowerCase();
  if (normalizedDeclared && !ALLOWED_IMAGE_MIME_TYPES.has(normalizedDeclared)) {
    throw new Error(
      `Unsupported image MIME type "${normalizedDeclared}". Allowed: JPEG, JPG, PNG, WEBP.`
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime) {
    throw new Error(
      'Invalid or corrupted image file content. Only genuine JPEG, JPG, PNG, and WEBP images are allowed.'
    );
  }

  // Guard against disguised extensions / mismatched declared MIME vs actual magic header
  const declaredCanonical = normalizedDeclared === 'image/jpg' ? 'image/jpeg' : normalizedDeclared;
  if (declaredCanonical && declaredCanonical !== detectedMime) {
    throw new Error(
      `Image content (${detectedMime}) does not match declared file type (${declaredCanonical}).`
    );
  }

  const fileName = sanitizeImageFilename(originalName);
  const imageHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const base64Data = buffer.toString('base64');

  return {
    fileName,
    mimeType: detectedMime,
    fileSizeBytes: buffer.length,
    imageHash,
    base64Data,
  };
}

export async function cleanupTempFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn('[ImageProcessing] Failed to clean temp file:', filePath, err?.message);
    }
  }
}
