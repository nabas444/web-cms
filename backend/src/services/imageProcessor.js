import sharp from 'sharp';
import { AppError, ERROR_CODES } from '../utils/errors.js';

// Keep libvips memory usage tight for Railway's 0.5 GB RAM budget
sharp.cache(false);
sharp.concurrency(1);

export const MAX_PHOTO_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB raw upload cap
export const MAX_PROCESSED_PHOTO_BYTES = 300 * 1024; // < 300 KB compressed output
export const PHOTO_MAX_DIMENSION_PX = 512;

export const ALLOWED_PHOTO_MIMES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

/**
 * Inspects real file magic bytes (not the client-supplied MIME header or file extension).
 * Supports JPEG (FF D8 FF), PNG (89 50 4E 47 0D 0A 1A 0A), and WebP (RIFF....WEBP).
 */
export function detectImageMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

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

  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x50 &&
    buffer[11] === 0x42
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Validates magic bytes & size, strips EXIF, and resizes/compresses to max 512x512 WebP (< 300 KB).
 */
export async function processProfilePhoto(
  buffer,
  { maxUploadBytes = MAX_PHOTO_UPLOAD_BYTES, maxOutputBytes = MAX_PROCESSED_PHOTO_BYTES } = {}
) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(422, ERROR_CODES.VALIDATION_FAILED, 'Profile photo file is required.', [
      { field: 'file', message: 'Required.' },
    ]);
  }

  if (buffer.length > maxUploadBytes) {
    throw new AppError(
      413,
      ERROR_CODES.FILE_TOO_LARGE,
      'Photo exceeds the 2 MB maximum upload size.'
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime || !ALLOWED_PHOTO_MIMES.includes(detectedMime)) {
    throw new AppError(
      415,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      'Unsupported image file. Please upload a valid JPEG, PNG, or WebP photo.'
    );
  }

  try {
    const qualities = [82, 70, 58, 45];
    let output = null;
    for (const quality of qualities) {
      output = await sharp(buffer, { limitInputPixels: 25_000_000 })
        .rotate()
        .resize(PHOTO_MAX_DIMENSION_PX, PHOTO_MAX_DIMENSION_PX, {
          fit: 'cover',
          position: 'centre',
          withoutEnlargement: true,
        })
        .webp({ quality })
        .toBuffer();

      if (output.length <= maxOutputBytes) {
        break;
      }
    }

    if (!output || output.length === 0) {
      throw new AppError(415, ERROR_CODES.UNSUPPORTED_FILE_TYPE, 'Could not process image file.');
    }

    return {
      buffer: output,
      mimeType: 'image/webp',
      extension: 'webp',
      sizeBytes: output.length,
      detectedInputMime: detectedMime,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      415,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      'Invalid or corrupted image file. Please upload a valid JPEG, PNG, or WebP photo.'
    );
  }
}
