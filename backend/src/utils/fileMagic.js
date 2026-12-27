import sharp from 'sharp';
import { AppError, ERROR_CODES } from './errors.js';

sharp.cache(false);
sharp.concurrency(1);

const utf8StrictDecoder = new TextDecoder('utf-8', { fatal: true });

function isValidPlainUtf8Text(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  // Reject NUL bytes and non-whitespace ASCII control characters
  for (let i = 0; i < buffer.length; i += 1) {
    const b = buffer[i];
    if (b === 0x00 || (b >= 0x01 && b <= 0x08) || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f)) {
      return false;
    }
  }
  try {
    utf8StrictDecoder.decode(buffer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects a file's actual MIME type by inspecting its magic bytes (never trusting client headers
 * or extensions alone). Returns null when the content does not match a recognized safe type.
 */
export function detectMimeFromBuffer(buffer, claimedMime = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;

  // PDF: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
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
    buffer.length >= 12 &&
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

  // OOXML ZIP container: PK\x03\x04
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    const ascii = buffer.toString('latin1');
    if (ascii.includes('word/') || ascii.includes('[Content_Types].xml')) {
      if (claimedMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && ascii.includes('xl/')) {
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      }
      if (ascii.includes('word/')) {
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      }
      if (ascii.includes('xl/')) {
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      }
    }
    return null;
  }

  // Plain text / Markdown (strict UTF-8, no control/binary bytes, not HTML or executable)
  if (claimedMime === 'text/plain' || claimedMime === 'text/markdown') {
    if (isValidPlainUtf8Text(buffer)) {
      const head = buffer.subarray(0, 64).toString('utf8').trimStart();
      if (/^<!doctype\s+html\b|^<html\b|^<script\b|^<svg\b/i.test(head)) {
        return null;
      }
      return claimedMime;
    }
    return null;
  }

  return null;
}

/**
 * Re-encodes uploaded raster images (JPEG/PNG/WebP) through sharp to strip EXIF metadata,
 * drop trailing polyglot bytes, and reject corrupted/spoofed image payloads.
 */
export async function reencodeSafeImage(buffer, detectedMime) {
  try {
    let pipeline = sharp(buffer, { limitInputPixels: 25_000_000 }).rotate();
    if (detectedMime === 'image/jpeg') {
      pipeline = pipeline.jpeg({ quality: 88, mozjpeg: false });
    } else if (detectedMime === 'image/png') {
      pipeline = pipeline.png({ compressionLevel: 6 });
    } else if (detectedMime === 'image/webp') {
      pipeline = pipeline.webp({ quality: 85 });
    } else {
      return buffer;
    }
    const clean = await pipeline.toBuffer();
    if (!clean || clean.length === 0) {
      throw new Error('Empty image output');
    }
    return clean;
  } catch {
    throw new AppError(
      415,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      'Uploaded image is invalid or corrupted. Please upload a valid JPEG, PNG, or WebP file.'
    );
  }
}

/**
 * Sanitizes a filename for use inside a Content-Disposition header (prevents header injection).
 */
export function sanitizeDownloadFilename(name, fallback = 'file') {
  const raw = String(name || '');
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const ch = raw[i];
    if (code <= 0x1f || code === 0x7f || ch === '"' || ch === '\\' || ch === '/') {
      out += '_';
    } else {
      out += ch;
    }
  }
  const cleaned = out.replace(/\s+/g, ' ').trim().slice(0, 120);
  return cleaned || fallback;
}
