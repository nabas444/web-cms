import { getPool } from './pool.js';
import { logger } from '../config/logger.js';

const RETRYABLE_CODES = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const AFTER_COMMIT_HOOKS = Symbol('afterCommitHooks');
const AFTER_COMMIT_POOL = Symbol('afterCommitPool');

/**
 * Returns true if `db` is an active transaction connection managed by `withTransaction`.
 */
export function isTransactionConnection(db) {
  return Boolean(db && Array.isArray(db[AFTER_COMMIT_HOOKS]));
}

/**
 * Returns the underlying pool associated with a transaction connection, or null.
 */
export function getTransactionPool(db) {
  return (db && db[AFTER_COMMIT_POOL]) || null;
}

/**
 * Registers a callback to run AFTER the enclosing transaction commits and its connection
 * is released. Discarded automatically if the transaction rolls back or retries.
 * Returns true if registered on an active transaction, false otherwise.
 */
export function registerAfterCommit(db, fn) {
  if (!isTransactionConnection(db) || typeof fn !== 'function') {
    return false;
  }
  db[AFTER_COMMIT_HOOKS].push(fn);
  return true;
}

/**
 * Runs an async callback inside a MySQL transaction with automatic retry on deadlock.
 * After-commit hooks execute only after COMMIT succeeds and the DB connection is released.
 */
export async function withTransaction(fn, { pool = getPool(), maxRetries = 3 } = {}) {
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const conn = await pool.getConnection();
    const afterCommitHooks = [];
    let committed = false;
    let result;
    try {
      conn[AFTER_COMMIT_HOOKS] = afterCommitHooks;
      conn[AFTER_COMMIT_POOL] = pool;
      await conn.beginTransaction();
      result = await fn(conn);
      await conn.commit();
      committed = true;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (RETRYABLE_CODES.has(err?.code) && attempt < maxRetries) {
        continue;
      }
      throw err;
    } finally {
      delete conn[AFTER_COMMIT_HOOKS];
      delete conn[AFTER_COMMIT_POOL];
      conn.release();
    }

    if (committed) {
      for (const hook of afterCommitHooks) {
        try {
          await hook();
        } catch (hookErr) {
          logger.warn('After-commit hook failed', {
            message: hookErr?.message || String(hookErr),
            code: hookErr?.code || null,
          });
        }
      }
      return result;
    }
  }
  throw new Error('Transaction exceeded maximum retries');
}
