import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { verifyGoogleIdToken } from '../../services/googleVerifier.js';
import { resolveRoleTitles } from '../../services/displayTitles.js';
import { sendFirstTimeWelcomeEmail } from '../../services/welcomeEmailService.js';
import {
  pickPrimaryAssignment,
  getInactivityMinutes,
  signSessionToken,
  buildSessionUser,
} from '../../services/sessionService.js';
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
    deps = {},
  } = {}
) {
  if (record.user.status === 'SUSPENDED') {
    throw Errors.forbidden(
      ERROR_CODES.ACCOUNT_SUSPENDED,
      'This account has been suspended. Contact the System Administrator.'
    );
  }
  if (record.user.status === 'INACTIVE') {
    throw Errors.forbidden(ERROR_CODES.ACCOUNT_INACTIVE, 'This account is inactive.');
  }

  const primary = pickPrimaryAssignment(record.assignments);
  if (!primary) {
    throw Errors.forbidden(ERROR_CODES.NO_ROLE, 'No role is assigned to this account.');
  }

  const markSignInFn = deps.markSignIn || markSignIn;
  const getInactivityMinutesFn = deps.getInactivityMinutes || getInactivityMinutes;
  const resolveRoleTitlesFn = deps.resolveRoleTitles || resolveRoleTitles;
  const sendWelcomeEmailFn = deps.sendWelcomeEmail || sendFirstTimeWelcomeEmail;
  const env = deps.env || getEnv();

  const signInState = await markSignInFn(record.user.user_id, { googleSubject });

  const inactivityMinutes = await getInactivityMinutesFn();
  const { token, maxAgeMs, expiresAt } = signSessionToken(
    { userId: record.user.user_id, roleCode: primary.role_code },
    { env, inactivityMinutes }
  );

  let roleTitles = new Map();
  try {
    roleTitles = await resolveRoleTitlesFn({
      collegeId: primary.college_id ?? record.student?.college_id ?? null,
      language: record.user.language || 'en',
    });
  } catch {
    roleTitles = new Map();
  }

  const sessionUser = buildSessionUser({
    user: record.user,
    assignments: record.assignments,
    student: record.student,
    unreadNotifications: record.unreadNotifications,
    expiresAt,
    roleTitles,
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

export async function performDevLogin(email, { deps = {} } = {}) {
  const findByEmail = deps.findUserSessionByEmail || findUserSessionByEmail;
  const record = await findByEmail(email);
  if (!record) {
    throw Errors.notFound('Seeded user not found.');
  }
  return issueSessionForRecord(record, { deps });
}

export async function performGoogleSignIn(idToken, { verifyFn = null, deps = {} } = {}) {
  const env = deps.env || getEnv();
  const verified = await verifyGoogleIdToken(idToken, { env, verifyFn });
  const findByEmail = deps.findUserSessionByEmail || findUserSessionByEmail;
  const record = await findByEmail(verified.email);
  if (!record) {
    throw Errors.forbidden(ERROR_CODES.NO_ROLE, 'No role is assigned to this account.');
  }

  // Enforce Google subject binding for existing accounts (prevents email-reuse takeover)
  if (record.user.google_subject && record.user.google_subject !== verified.googleSubject) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Google account identity does not match the registered AAU account. Contact the System Administrator.'
    );
  }

  return issueSessionForRecord(record, { googleSubject: verified.googleSubject, deps });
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

  return buildSessionUser({
    user: auth.user,
    assignments: auth.assignments,
    student: auth.student,
    unreadNotifications: auth.unreadNotifications,
    expiresAt: auth.expiresAt,
    roleTitles,
  });
}
