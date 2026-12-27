import { getPool } from '../db/pool.js';
import { getEnv } from '../config/env.js';
import { toMysqlDatetime } from '../utils/dates.js';
import { AppError, ERROR_CODES } from '../utils/errors.js';

const MAX_MEMORY_BUCKETS = 10_000;
const DB_FALLBACK_CODES = new Set([
  'ER_NO_SUCH_TABLE',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'PROTOCOL_CONNECTION_LOST',
]);

function pruneMemoryBuckets(buckets, cutoff) {
  for (const [k, list] of buckets) {
    const fresh = list.filter((t) => t > cutoff);
    if (fresh.length === 0) buckets.delete(k);
    else buckets.set(k, fresh);
  }
  while (buckets.size > MAX_MEMORY_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

/**
 * Sliding/fixed-window rate limiter for /auth, /public, /me/photo, /admin invites, and /ai routes.
 * - Uses MySQL `rate_limit_bucket` when `persist` is enabled (default in non-test environments when
 *   a `namespace` is provided) so limits survive restarts and work across instances without Redis.
 * - Falls back safely to a bounded, auto-pruned in-memory Map when DB is unavailable (unit tests).
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 30,
  keyFn = null,
  namespace = 'default',
  persist = undefined,
  db = null,
} = {}) {
  const buckets = new Map();
  let calls = 0;

  return async (req, res, next) => {
    const rawKey =
      (typeof keyFn === 'function' ? keyFn(req) : null) ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = `${namespace}:${String(rawKey)}`.slice(0, 180);
    const now = Date.now();
    calls += 1;

    const shouldPersist =
      persist !== undefined
        ? Boolean(persist)
        : Boolean(namespace && namespace !== 'default' && getEnv().NODE_ENV !== 'test');

    if (shouldPersist) {
      try {
        const pool = db || getPool();
        const windowStart = Math.floor(now / windowMs) * windowMs;
        const expiresAt = toMysqlDatetime(new Date(windowStart + windowMs + 5_000));

        const [upsertRes] = await pool.query(
          `INSERT INTO rate_limit_bucket (bucket_key, window_start, hit_count, expires_at)
           VALUES (?, ?, LAST_INSERT_ID(1), ?)
           ON DUPLICATE KEY UPDATE hit_count = LAST_INSERT_ID(hit_count + 1)`,
          [key, windowStart, expiresAt]
        );
        const hitCount = Number(upsertRes?.insertId ?? 1);

        if (calls % 50 === 0) {
          pool
            .query('DELETE FROM rate_limit_bucket WHERE expires_at < UTC_TIMESTAMP(3) LIMIT 500')
            .catch(() => {});
        }

        if (hitCount > max) {
          const retrySec = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
          if (typeof res?.setHeader === 'function') {
            res.setHeader('Retry-After', String(retrySec));
          }
          return next(
            new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests. Please try again shortly.')
          );
        }
        return next();
      } catch (err) {
        if (!DB_FALLBACK_CODES.has(err?.code)) {
          // Fall through to bounded in-memory limiter rather than breaking the request on transient DB errors
        }
      }
    }

    const cutoff = now - windowMs;
    if (calls % 200 === 0 || buckets.size >= MAX_MEMORY_BUCKETS) {
      pruneMemoryBuckets(buckets, cutoff);
    }

    const timestamps = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (timestamps.length >= max) {
      const oldest = timestamps[0] || now;
      const retrySec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Retry-After', String(retrySec));
      }
      return next(
        new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests. Please try again shortly.')
      );
    }

    timestamps.push(now);
    buckets.set(key, timestamps);
    return next();
  };
}
