import { getEnv } from '../../config/env.js';
import { cookieOptions } from '../../services/sessionService.js';
import { maskIpAddress, parseBrowserOs, safeWriteAudit } from '../../services/auditService.js';
import {
  extractLocationHint,
  revokeSessionByToken,
  revokeUserSessionById,
} from '../../services/userSessionService.js';
import {
  listDevUsers,
  performDevLogin,
  performGoogleSignIn,
  getCurrentSessionUser,
} from './service.js';

export async function getDevUsers(_req, res, next) {
  try {
    const users = await listDevUsers();
    res.status(200).json(users);
  } catch (err) {
    next(err);
  }
}

export async function devLogin(req, res, next) {
  try {
    const env = getEnv();
    const requestMeta = {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || '',
      locationHint: extractLocationHint(req),
    };
    const { token, maxAgeMs, sessionUser } = await performDevLogin(req.body.email, { requestMeta });
    res.cookie(env.SESSION_COOKIE_NAME, token, cookieOptions({ env, maxAgeMs }));
    res.status(200).json(sessionUser);
  } catch (err) {
    next(err);
  }
}

export async function signInWithGoogle(req, res, next) {
  try {
    const env = getEnv();
    const requestMeta = {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || '',
      locationHint: extractLocationHint(req),
    };
    const { token, maxAgeMs, sessionUser } = await performGoogleSignIn(req.body.idToken, { requestMeta });
    res.cookie(env.SESSION_COOKIE_NAME, token, cookieOptions({ env, maxAgeMs }));
    res.status(200).json(sessionUser);
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const env = getEnv();
    if (req.auth?.userId) {
      if (req.auth.sessionId) {
        await revokeUserSessionById(req.auth.userId, req.auth.sessionId, 'Signed out').catch(() => {});
      } else {
        await revokeSessionByToken(
          req.auth.userId,
          req.cookies?.[env.SESSION_COOKIE_NAME],
          'Signed out'
        ).catch(() => {});
      }
      const maskedIp = maskIpAddress(req.ip);
      await safeWriteAudit({
        actorId: req.auth.userId,
        actorRoleCode: req.auth.primaryRoleCode,
        collegeId: req.auth.primaryAssignment?.college_id ?? req.auth.student?.college_id ?? null,
        action: 'AUTH_SIGN_OUT',
        entityType: 'AUTH_SESSION',
        entityId: req.auth.userId,
        detail: {
          outcome: 'SUCCESS',
          browserSummary: parseBrowserOs(req.get('user-agent') || ''),
          ...(maskedIp ? { maskedIp } : {}),
        },
      });
    }
    res.clearCookie(env.SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/',
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function getMe(req, res, next) {
  try {
    const sessionUser = await getCurrentSessionUser(req.auth);
    res.status(200).json(sessionUser);
  } catch (err) {
    next(err);
  }
}
