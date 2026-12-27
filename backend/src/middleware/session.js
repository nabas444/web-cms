import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  verifySessionToken,
  signSessionToken,
  cookieOptions,
  getInactivityMinutes,
  validateResolvedRoleIntegrity,
  resolveActingAssignment,
} from '../services/sessionService.js';
import { getEffectivePermissionsForRole } from '../services/permissionService.js';
import { recordSessionExpiredAudit } from '../services/auditService.js';
import {
  extractLocationHint,
  validateAndSlideUserSession,
} from '../services/userSessionService.js';
import { findUserSessionById } from '../modules/auth/repo.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

/**
 * Reads `aau_session` cookie, verifies JWT, loads user + active assignments,
 * slides expiry on activity (BR-003), and populates `req.auth`.
 */
export function createSessionMiddleware({
  env = getEnv(),
  loadSessionById = findUserSessionById,
  resolvePermissions = getEffectivePermissionsForRole,
} = {}) {
  return async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[env.SESSION_COOKIE_NAME];
      let decoded;
      try {
        decoded = verifySessionToken(rawToken, { env });
      } catch (verifyErr) {
        if (verifyErr?.code === ERROR_CODES.SESSION_EXPIRED && rawToken) {
          try {
            const verifiedExpired = jwt.verify(rawToken, env.SESSION_JWT_SECRET, {
              ignoreExpiration: true,
            });
            await recordSessionExpiredAudit({
              userId: verifiedExpired?.sub,
              roleCode: verifiedExpired?.role || null,
              ipAddress: req.ip,
              userAgent: req.get('user-agent') || '',
            });
          } catch {
            // Ignore tampered tokens
          }
        }
        throw verifyErr;
      }
      const record = await loadSessionById(decoded.userId);

      if (!record) {
        throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Sign in required.');
      }
      if (record.user.status === 'REMOVED' || record.user.removed_at) {
        res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
        throw Errors.forbidden(
          ERROR_CODES.ACCOUNT_REMOVED,
          'This account has been removed and can no longer access the system. Contact the System Administrator if you believe this is an error.'
        );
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

      if (record.user.sessions_revoked_before && typeof decoded.iat === 'number') {
        const revokedBeforeMs = new Date(record.user.sessions_revoked_before).getTime();
        if (Number.isFinite(revokedBeforeMs) && decoded.iat * 1000 < revokedBeforeMs) {
          res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
          throw Errors.unauthenticated(
            ERROR_CODES.SESSION_REVOKED,
            'Your role or account permissions were updated. Please sign in again.'
          );
        }
      }

      let primary;
      try {
        primary = validateResolvedRoleIntegrity(record);
      } catch (roleErr) {
        res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
        throw roleErr;
      }

      const requestedAssignmentHeader = req.get('x-acting-assignment');
      const isAuthMeBootstrap =
        req.method === 'GET' && /^\/api\/v1\/auth\/me(?:\?|$)/.test(req.originalUrl || '');
      const acting = resolveActingAssignment(record.assignments, requestedAssignmentHeader, {
        allowFallback: isAuthMeBootstrap,
      }) || primary;

      const inactivityMinutes = await getInactivityMinutes();
      const { token, maxAgeMs, expiresAt } = signSessionToken(
        { userId: record.user.user_id, roleCode: acting.role_code },
        { env, inactivityMinutes }
      );

      let sessionId = null;
      let shouldSetCookie = true;
      try {
        const tracked = await validateAndSlideUserSession({
          userId: record.user.user_id,
          rawToken,
          nextToken: token,
          nextExpiresAt: expiresAt,
          userAgent: req.get('user-agent') || '',
          ipAddress: req.ip,
          locationHint: extractLocationHint(req),
        });
        sessionId = tracked?.sessionId ?? null;
        shouldSetCookie = tracked?.shouldSetCookie !== false;
      } catch (sessionErr) {
        res.clearCookie(env.SESSION_COOKIE_NAME, { path: '/' });
        throw sessionErr;
      }

      if (shouldSetCookie) {
        res.cookie(env.SESSION_COOKIE_NAME, token, cookieOptions({ env, maxAgeMs }));
      }

      let effectivePermissions = [];
      try {
        effectivePermissions = await resolvePermissions(acting.role_code);
      } catch (permErr) {
        if (env.NODE_ENV !== 'test') {
          logger.warn('Failed to load effective permissions for session', {
            roleCode: acting.role_code,
            message: permErr?.message || 'Unknown error',
          });
        }
        effectivePermissions = [];
      }

      req.auth = {
        userId: Number(record.user.user_id),
        sessionId,
        user: record.user,
        assignments: record.assignments,
        primaryAssignment: acting,
        primaryRoleCode: acting.role_code,
        actingRoleCode: acting.role_code,
        actingAssignmentId: acting.assignment_id ? Number(acting.assignment_id) : null,
        roleCodes: [...new Set(record.assignments.map((a) => a.role_code))],
        effectivePermissions,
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
