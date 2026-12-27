import { Errors } from '../utils/errors.js';

/**
 * Registers Express router.param guards that reject non-positive-integer path parameters
 * with 404 NOT_FOUND before handlers convert them with Number(...) and pass NaN to MySQL.
 */
export function registerPositiveIntParams(router, paramNames = []) {
  for (const name of paramNames) {
    router.param(name, (_req, _res, next, rawVal) => {
      const str = String(rawVal ?? '');
      const n = Number(str);
      if (!/^\d+$/.test(str) || !Number.isSafeInteger(n) || n <= 0) {
        return next(Errors.notFound());
      }
      return next();
    });
  }
}
