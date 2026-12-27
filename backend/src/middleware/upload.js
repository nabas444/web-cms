import multer from 'multer';
import { configService } from '../services/configService.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';

/**
 * Validates file size and MIME type against platform settings (`upload.max_mb`, `upload.allowed_mime`).
 * Returns 413 FILE_TOO_LARGE or 415 UNSUPPORTED_FILE_TYPE per 04_openapi.yaml (BR-025, FR-099).
 */
export function validateUploadedFile(file, { allowedMime, maxMb }) {
  if (!file) {
    throw new AppError(422, ERROR_CODES.VALIDATION_FAILED, 'File is required.', [
      { field: 'file', message: 'Required.' },
    ]);
  }
  const maxBytes = Number(maxMb) * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new AppError(
      413,
      ERROR_CODES.FILE_TOO_LARGE,
      `File exceeds the maximum allowed size of ${maxMb} MB.`
    );
  }
  if (!allowedMime.includes(file.mimetype)) {
    throw new AppError(
      415,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      `Unsupported file type. Allowed types: ${allowedMime.join(', ')}.`
    );
  }
}

export function createUploadMiddleware({
  fieldName = 'file',
  mimeConfigKey = 'upload.allowed_mime',
  maxMbConfigKey = 'upload.max_mb',
} = {}) {
  return async (req, res, next) => {
    let allowedMime;
    let maxMb;
    try {
      // Read the size limit BEFORE parsing so multer rejects oversized uploads early without buffering them.
      [allowedMime, maxMb] = await Promise.all([
        configService.get(mimeConfigKey),
        configService.get(maxMbConfigKey),
      ]);
    } catch (err) {
      return next(err);
    }
    const effectiveMaxMb = Math.max(1, Number(maxMb) || 5);

    const memoryUpload = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: effectiveMaxMb * 1024 * 1024,
        files: 1,
        fields: 20,
        fieldSize: 64 * 1024,
      },
    }).single(fieldName);

    return memoryUpload(req, res, (multerErr) => {
      if (multerErr) {
        if (multerErr.code === 'LIMIT_FILE_SIZE') {
          return next(
            new AppError(
              413,
              ERROR_CODES.FILE_TOO_LARGE,
              `File exceeds the maximum allowed size of ${effectiveMaxMb} MB.`
            )
          );
        }
        return next(new AppError(422, ERROR_CODES.VALIDATION_FAILED, multerErr.message));
      }
      try {
        validateUploadedFile(req.file, {
          allowedMime: Array.isArray(allowedMime)
            ? allowedMime
            : ['image/jpeg', 'image/png', 'application/pdf'],
          maxMb: effectiveMaxMb,
        });
        return next();
      } catch (err) {
        return next(err);
      }
    });
  };
}
