import { AppError, ERROR_CODES } from '../utils/errors.js';

/**
 * Lightweight sliding-window rate limiter per IP for /auth and /public routes.
 */
export function createRateLimiter({ windowMs = 60_000, max = 30, keyFn = null } = {}) {
  const buckets = new Map();

  return (req, _res, next) => {
    const key =
      (typeof keyFn === 'function' ? keyFn(req) : null) ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;

    const timestamps = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (timestamps.length >= max) {
      return next(
        new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests. Please try again shortly.')
      );
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    return next();
  };
}
