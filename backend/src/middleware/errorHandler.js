import { AppError, ERROR_CODES } from '../utils/errors.js';
import { logger } from '../config/logger.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({
    error: {
      code: ERROR_CODES.NOT_FOUND,
      message: 'Not found.',
      details: [],
    },
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json(err.toEnvelope());
  }

  if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: {
          code: ERROR_CODES.FILE_TOO_LARGE,
          message: 'Uploaded file exceeds the maximum allowed size.',
          details: [],
        },
      });
    }
    return res.status(422).json({
      error: {
        code: ERROR_CODES.VALIDATION_FAILED,
        message: err.message || 'Invalid file upload.',
        details: [],
      },
    });
  }

  if (
    err?.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400) && 'body' in err)
  ) {
    return res.status(400).json({
      error: {
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'Malformed JSON request body.',
        details: [],
      },
    });
  }

  if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
    return res.status(413).json({
      error: {
        code: ERROR_CODES.FILE_TOO_LARGE,
        message: 'Request body exceeds the maximum allowed size.',
        details: [],
      },
    });
  }

  logger.error('Unhandled request error', { name: err?.name, code: err?.code });
  return res.status(500).json({
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
      details: [],
    },
  });
}
