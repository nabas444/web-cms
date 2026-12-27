import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { verifyGoogleIdToken } from '../../services/googleVerifier.js';
import { resolveRoleTitles } from '../../services/displayTitles.js';
import { getEffectivePermissionsForRole } from '../../services/permissionService.js';
import { sendFirstTimeWelcomeEmail } from '../../services/welcomeEmailService.js';
import {
  maskIpAddress,
  parseBrowserOs,
  recordFailedSignInAudit,
  safeWriteAudit,
} from '../../services/auditService.js';
import {
  validateResolvedRoleIntegrity,
  getInactivityMinutes,
  signSessionToken,
  buildSessionUser,
} from '../../services/sessionService.js';
import { createUserSession } from '../../services/userSessionService.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import { findSeededUsers, findUserSessionByEmail, markSignIn } from './repo.js';

export async function listDevUsers() {
  const rows = await findSeededUsers();
  return rows.map((r) => ({
    email: r.email,
    fullName: r.fullName,
    roleTitle: r.roleTitle,
    collegeCode: r.collegeCode ?? null,
  }));
}

async function issueSessionForRecord(
  record,
  {
    googleSubject = null,
    requestMeta = {},
    deps = {},
  } = {}
) {
  const writeAuditFn = deps.safeWriteAudit || safeWriteAudit;
  const recordFailedFn = deps.recordFailedSignInAudit || recordFailedSignInAudit;
  const userCollegeId =
    record.assignments?.[0]?.college_id ?? record.student?.college_id ?? null;

  if (record.user.status === 'REMOVED' || record.user.removed_at) {
    await recordFailedFn({
      actorId: Number(record.user.user_id),
      collegeId: userCollegeId,
      reasonCode: ERROR_CODES.ACCOUNT_REMOVED,
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.forbidden(
      ERROR_CODES.ACCOUNT_REMOVED,
      'This account has been removed and can no longer access the system. Contact the System Administrator if you believe this is an error.'
    );
  }
  if (record.user.status === 'SUSPENDED') {
    await recordFailedFn({
      actorId: Number(record.user.user_id),
      collegeId: userCollegeId,
      reasonCode: ERROR_CODES.ACCOUNT_SUSPENDED,
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.forbidden(
      ERROR_CODES.ACCOUNT_SUSPENDED,
      'This account has been suspended. Contact the System Administrator.'
    );
  }
  if (record.user.status === 'INACTIVE') {
    await recordFailedFn({
      actorId: Number(record.user.user_id),
      collegeId: userCollegeId,
      reasonCode: ERROR_CODES.ACCOUNT_INACTIVE,
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.forbidden(ERROR_CODES.ACCOUNT_INACTIVE, 'This account is inactive.');
  }

  let primary;
  try {
    primary = validateResolvedRoleIntegrity(record);
  } catch (roleErr) {
    await recordFailedFn({
      actorId: Number(record.user.user_id),
      collegeId: userCollegeId,
      reasonCode: roleErr?.code || ERROR_CODES.NO_ROLE,
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw roleErr;
  }

  const markSignInFn = deps.markSignIn || markSignIn;
  const getInactivityMinutesFn = deps.getInactivityMinutes || getInactivityMinutes;
  const resolveRoleTitlesFn = deps.resolveRoleTitles || resolveRoleTitles;
  const sendWelcomeEmailFn = deps.sendWelcomeEmail || sendFirstTimeWelcomeEmail;
  const env = deps.env || getEnv();

  const signInState = await markSignInFn(record.user.user_id, { googleSubject });

  // Non-blocking sign-in audit record (never fails or blocks sign-in)
  const maskedIp = maskIpAddress(requestMeta.ipAddress);
  const browserSummary = parseBrowserOs(requestMeta.userAgent);
  await writeAuditFn({
    actorId: Number(record.user.user_id),
    actorRoleCode: primary.role_code,
    collegeId: primary.college_id ?? record.student?.college_id ?? null,
    action: signInState?.isFirstSignIn ? 'AUTH_FIRST_SIGN_IN' : 'AUTH_SIGN_IN',
    entityType: 'AUTH_SESSION',
    entityId: Number(record.user.user_id),
    detail: {
      outcome: 'SUCCESS',
      firstSignIn: Boolean(signInState?.isFirstSignIn),
      browserSummary,
      ...(maskedIp ? { maskedIp } : {}),
    },
  });

  const inactivityMinutes = await getInactivityMinutesFn();
  const { token, maxAgeMs, expiresAt } = signSessionToken(
    { userId: record.user.user_id, roleCode: primary.role_code },
    { env, inactivityMinutes }
  );

  const createSessionFn = deps.createUserSession || createUserSession;
  await createSessionFn({
    userId: record.user.user_id,
    token,
    expiresAt,
    userAgent: requestMeta.userAgent || '',
    ipAddress: requestMeta.ipAddress || null,
    locationHint: requestMeta.locationHint || null,
  });

  let roleTitles = new Map();
  try {
    roleTitles = await resolveRoleTitlesFn({
      collegeId: primary.college_id ?? record.student?.college_id ?? null,
      language: record.user.language || 'en',
    });
  } catch {
    roleTitles = new Map();
  }

  const resolvePermsFn = deps.getEffectivePermissionsForRole || getEffectivePermissionsForRole;
  let effectivePermissions = [];
  try {
    effectivePermissions = await resolvePermsFn(primary.role_code);
  } catch {
    effectivePermissions = [];
  }

  const sessionUser = buildSessionUser({
    user: record.user,
    assignments: record.assignments,
    student: record.student,
    unreadNotifications: record.unreadNotifications,
    expiresAt,
    roleTitles,
    effectivePermissions,
  });

  // Trigger role-based welcome email asynchronously ONLY when this request won
  // the atomic first-time sign-in claim. Never blocks or fails authentication.
  let welcomeEmailPromise = null;
  if (signInState?.welcomeClaimed) {
    welcomeEmailPromise = Promise.resolve()
      .then(() =>
        sendWelcomeEmailFn(
          {
            user: record.user,
            primaryAssignment: primary,
            student: record.student,
            roleTitles,
          },
          { env }
        )
      )
      .catch((err) => {
        logger.warn('Unexpected error dispatching first-time welcome email', {
          userId: Number(record.user.user_id),
          roleCode: primary.role_code,
          code: err?.code || null,
        });
        return { sent: false, errorCode: err?.code || 'UNEXPECTED_ERROR' };
      });
  }

  return { token, maxAgeMs, sessionUser, welcomeEmailPromise };
}

export async function performDevLogin(email, { requestMeta = {}, deps = {} } = {}) {
  const findByEmail = deps.findUserSessionByEmail || findUserSessionByEmail;
  const recordFailedFn = deps.recordFailedSignInAudit || recordFailedSignInAudit;
  const record = await findByEmail(email);
  if (!record) {
    await recordFailedFn({
      actorId: null,
      email,
      reasonCode: 'USER_NOT_FOUND',
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.notFound('Seeded user not found.');
  }
  return issueSessionForRecord(record, { requestMeta, deps });
}

export async function performGoogleSignIn(
  idToken,
  { verifyFn = null, requestMeta = {}, deps = {} } = {}
) {
  const env = deps.env || getEnv();
  const recordFailedFn = deps.recordFailedSignInAudit || recordFailedSignInAudit;
  let verified;
  try {
    verified = await verifyGoogleIdToken(idToken, { env, verifyFn });
  } catch (err) {
    await recordFailedFn({
      actorId: null,
      emailDomain: err?.attemptedDomain || null,
      reasonCode: err?.code || ERROR_CODES.UNAUTHENTICATED,
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw err;
  }

  const findByEmail = deps.findUserSessionByEmail || findUserSessionByEmail;
  const record = await findByEmail(verified.email);
  if (!record) {
    await recordFailedFn({
      actorId: null,
      email: verified.email,
      reasonCode: 'USER_NOT_FOUND',
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.forbidden(ERROR_CODES.NO_ROLE, 'No role is assigned to this account.');
  }

  // Enforce Google subject binding for existing accounts (prevents email-reuse takeover)
  if (record.user.google_subject && record.user.google_subject !== verified.googleSubject) {
    await recordFailedFn({
      actorId: Number(record.user.user_id),
      collegeId: record.assignments?.[0]?.college_id ?? record.student?.college_id ?? null,
      reasonCode: 'GOOGLE_SUBJECT_MISMATCH',
      ipAddress: requestMeta.ipAddress,
      userAgent: requestMeta.userAgent,
    });
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Google account identity does not match the registered AAU account. Contact the System Administrator.'
    );
  }

  return issueSessionForRecord(record, {
    googleSubject: verified.googleSubject,
    requestMeta,
    deps,
  });
}

export async function getCurrentSessionUser(auth) {
  let roleTitles = new Map();
  try {
    roleTitles = await resolveRoleTitles({
      collegeId: auth.primaryAssignment?.college_id ?? auth.student?.college_id ?? null,
      language: auth.user.language || 'en',
    });
  } catch {
    roleTitles = new Map();
  }

  let effectivePermissions = Array.isArray(auth.effectivePermissions)
    ? auth.effectivePermissions
    : null;
  if (!effectivePermissions) {
    try {
      effectivePermissions = await getEffectivePermissionsForRole(
        auth.actingRoleCode || auth.primaryRoleCode
      );
    } catch {
      effectivePermissions = [];
    }
  }

  return buildSessionUser({
    user: auth.user,
    assignments: auth.assignments,
    student: auth.student,
    unreadNotifications: auth.unreadNotifications,
    expiresAt: auth.expiresAt,
    roleTitles,
    effectivePermissions,
    actingAssignment: auth.primaryAssignment || null,
  });
}
