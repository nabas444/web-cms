import { getEnv } from '../config/env.js';
import {
  verifySessionToken,
  signSessionToken,
  cookieOptions,
  getInactivityMinutes,
  pickPrimaryAssignment,
} from '../services/sessionService.js';
import { findUserSessionById } from '../modules/auth/repo.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

/**
 * Reads `aau_session` cookie, verifies JWT, loads user + active assignments,
 * slides expiry on activity (BR-003), and populates `req.auth`.
 */
export function createSessionMiddleware({
  env = getEnv(),
  loadSessionById = findUserSessionById,
} = {}) {
  return async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[env.SESSION_COOKIE_NAME];
      const decoded = verifySessionToken(rawToken, { env });
      const record = await loadSessionById(decoded.userId);

      if (!record) {
        throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Sign in required.');
      }
      if (record.user.status === 'SUSPENDED') {
        res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
        throw Errors.forbidden(
          ERROR_CODES.ACCOUNT_SUSPENDED,
          'This account has been suspended. Contact the System Administrator.'
        );
      }
      if (record.user.status === 'INACTIVE') {
        res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
        throw Errors.forbidden(ERROR_CODES.ACCOUNT_INACTIVE, 'This account is inactive.');
      }

      const primary = pickPrimaryAssignment(record.assignments);
      if (!primary) {
        throw Errors.forbidden(ERROR_CODES.NO_ROLE, 'No role is assigned to this account.');
      }

      const inactivityMinutes = await getInactivityMinutes();
      const { token, maxAgeMs, expiresAt } = signSessionToken(
        { userId: record.user.user_id, roleCode: primary.role_code },
        { env, inactivityMinutes }
      );
      res.cookie(env.SESSION_COOKIE_NAME, token, cookieOptions({ env, maxAgeMs }));

      req.auth = {
        userId: Number(record.user.user_id),
        user: record.user,
        assignments: record.assignments,
        primaryAssignment: primary,
        primaryRoleCode: primary.role_code,
        roleCodes: [...new Set(record.assignments.map((a) => a.role_code))],
        student: record.student,
        unreadNotifications: record.unreadNotifications,
        expiresAt,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const requireSession = createSessionMiddleware();
