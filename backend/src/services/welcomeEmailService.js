import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { homePathForRole } from '../config/constants.js';
import { sendEmail, isTransientEmailError } from './emailAdapter.js';
import { checkRecipientDeliverability, recordEmailDeliveryLog } from './emailDeliveryService.js';
import { safeWriteAudit } from './auditService.js';
import { buildRoleWelcomeEmail } from './welcomeEmailTemplates.js';

const DEFAULT_RETRY_DELAYS_MS = Object.freeze([1000, 3000]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPermanentEmailError(err) {
  if (!err) return false;
  if (err.code === 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED') return true;
  if (err.code === 'EMAIL_CONFIG_MISSING' || err.code === 'EMAIL_CONFIG_INVALID') return true;
  if (isTransientEmailError(err)) return false;
  const code = Number(err.statusCode ?? err.responseCode);
  if (Number.isInteger(code) && code >= 400 && code < 500 && code !== 429) return true;
  if (Number.isInteger(code) && code >= 500 && code < 600) return false;
  return true;
}

/**
 * Extracts only real, backend-verified personalization fields from the authenticated
 * user record, primary role assignment, and student profile.
 */
export function buildWelcomePersonalization({
  user,
  primaryAssignment,
  student = null,
  roleTitles = new Map(),
  env = getEnv(),
}) {
  const roleCode = primaryAssignment?.role_code;
  const roleTitle = roleTitles.get(roleCode) || primaryAssignment?.default_title || null;
  const collegeName = primaryAssignment?.college_name || student?.college_name || null;
  const campus = primaryAssignment?.college_campus || student?.college_campus || null;
  const departmentName =
    student?.department_name || primaryAssignment?.office_department_name || null;
  const programName = student?.program_name || null;
  const officeTitle = primaryAssignment?.office_title || null;
  const studentNumber = student?.student_number || null;
  const dashboardPath = homePathForRole(roleCode);

  return {
    to: user?.university_email || null,
    userId: user?.user_id ? Number(user.user_id) : null,
    roleCode,
    fullName: user?.full_name || null,
    roleTitle,
    collegeName,
    departmentName,
    programName,
    officeTitle,
    campus,
    studentNumber,
    dashboardPath,
    appBaseUrl: env.APP_BASE_URL,
  };
}

/**
 * Sends a role-specific first-time welcome email using the Resend HTTPS API adapter.
 * - Checks user_account.email_delivery_status before sending (skips flagged/bounced/complained).
 * - Never throws to the caller (email failure must never prevent login).
 * - Never records success without a provider message ID.
 * - Uses deterministic idempotencyKey (`welcome-${userId}`) to prevent duplicates on retry.
 * - Never logs credentials or recipient email addresses.
 */
export async function sendFirstTimeWelcomeEmail(
  { user, primaryAssignment, student = null, roleTitles = new Map() },
  {
    env = getEnv(),
    db = undefined,
    sendEmailFn = sendEmail,
    safeWriteAuditFn = safeWriteAudit,
    retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  } = {}
) {
  if (!user || !primaryAssignment?.role_code) {
    return { sent: false, skipped: true, reason: 'MISSING_USER_OR_ROLE', attempts: 0 };
  }
  if (user.status === 'SUSPENDED' || user.status === 'INACTIVE') {
    return { sent: false, skipped: true, reason: 'ACCOUNT_NOT_ACTIVE', attempts: 0 };
  }
  if (!user.university_email) {
    return { sent: false, skipped: true, reason: 'MISSING_EMAIL', attempts: 0 };
  }

  const personalization = buildWelcomePersonalization({
    user,
    primaryAssignment,
    student,
    roleTitles,
    env,
  });

  const emailPayload = buildRoleWelcomeEmail(personalization);
  const idempotencyKey = `welcome-${personalization.userId || 'anon'}`;

  // Check deliverability status (from passed user row or DB when available)
  let deliverability = { deliverable: true, status: 'DELIVERABLE', note: null };
  if (user.email_delivery_status && user.email_delivery_status !== 'DELIVERABLE') {
    deliverability = {
      deliverable: false,
      status: user.email_delivery_status,
      note: user.email_delivery_note || 'Address is flagged or undeliverable.',
    };
  } else if (db) {
    deliverability = await checkRecipientDeliverability(
      { userId: personalization.userId, email: personalization.to },
      { db }
    );
  }

  if (!deliverability.deliverable) {
    const emailLogId = db
      ? await recordEmailDeliveryLog(
          {
            userId: personalization.userId,
            emailType: 'FIRST_SIGN_IN_WELCOME',
            recipientEmail: personalization.to,
            subject: emailPayload.subject,
            status: 'SKIPPED_SUPPRESSED',
            errorCode: `SUPPRESSED_${deliverability.status}`,
            errorMessage: deliverability.note,
            attempts: 0,
            idempotencyKey,
          },
          { db }
        )
      : null;

    await safeWriteAuditFn({
      actorId: null,
      actorRoleCode: null,
      collegeId: primaryAssignment?.college_id || student?.college_id || null,
      action: 'EMAIL_DELIVERY_SKIPPED',
      entityType: 'USER_ACCOUNT',
      entityId: personalization.userId,
      detail: {
        outcome: 'SKIPPED',
        emailType: 'FIRST_SIGN_IN_WELCOME',
        roleCode: personalization.roleCode,
        subject: emailPayload.subject,
        reason: deliverability.status,
        note: deliverability.note,
        emailLogId,
      },
    }).catch(() => {});

    return {
      sent: false,
      skipped: true,
      reason: deliverability.status,
      attempts: 0,
      roleCode: personalization.roleCode,
      subject: emailPayload.subject,
      messageId: null,
    };
  }

  const maxAttempts = 1 + retryDelaysMs.length;
  let attemptsMade = 0;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attemptsMade = attempt;
    try {
      const result = await sendEmailFn(
        {
          to: personalization.to,
          subject: emailPayload.subject,
          text: emailPayload.text,
          html: emailPayload.html,
          idempotencyKey,
        },
        { env, retryDelaysMs: [] }
      );

      const messageId =
        typeof result?.messageId === 'string' && result.messageId.trim()
          ? result.messageId.trim()
          : null;
      if (!messageId) {
        const missingErr = new Error('Email provider returned success without a message ID.');
        missingErr.code = 'EMAIL_MISSING_MESSAGE_ID';
        throw missingErr;
      }

      logger.info('First-time welcome email delivered', {
        userId: personalization.userId,
        roleCode: personalization.roleCode,
        attempt,
        mode: result?.mode || env.EMAIL_MODE,
        messageId,
      });

      const emailLogId = db
        ? await recordEmailDeliveryLog(
            {
              userId: personalization.userId,
              emailType: 'FIRST_SIGN_IN_WELCOME',
              recipientEmail: personalization.to,
              subject: emailPayload.subject,
              status: 'SENT',
              providerMessageId: messageId,
              attempts: attempt,
              idempotencyKey,
            },
            { db }
          )
        : null;

      await safeWriteAuditFn({
        actorId: null,
        actorRoleCode: null,
        collegeId: primaryAssignment?.college_id || student?.college_id || null,
        action: 'EMAIL_DELIVERY_SENT',
        entityType: 'USER_ACCOUNT',
        entityId: personalization.userId,
        detail: {
          outcome: 'SUCCESS',
          emailType: 'FIRST_SIGN_IN_WELCOME',
          roleCode: personalization.roleCode,
          subject: emailPayload.subject,
          attempts: attempt,
          mode: result?.mode || env.EMAIL_MODE,
          messageId,
          emailLogId,
        },
      }).catch(() => {});

      return {
        sent: true,
        attempts: attempt,
        roleCode: personalization.roleCode,
        subject: emailPayload.subject,
        messageId,
      };
    } catch (err) {
      lastError = err;
      const permanent = isPermanentEmailError(err);

      logger.warn('First-time welcome email delivery attempt failed', {
        userId: personalization.userId,
        roleCode: personalization.roleCode,
        attempt,
        maxAttempts,
        permanent,
        code: err?.code || null,
        statusCode: err?.statusCode ?? err?.responseCode ?? null,
      });

      if (permanent || attempt >= maxAttempts) {
        break;
      }

      const delayMs = retryDelaysMs[attempt - 1] ?? 0;
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  logger.error('First-time welcome email failed after retries', {
    userId: personalization.userId,
    roleCode: personalization.roleCode,
    attempts: attemptsMade,
    code: lastError?.code || null,
    statusCode: lastError?.statusCode ?? lastError?.responseCode ?? null,
  });

  const emailLogId = db
    ? await recordEmailDeliveryLog(
        {
          userId: personalization.userId,
          emailType: 'FIRST_SIGN_IN_WELCOME',
          recipientEmail: personalization.to,
          subject: emailPayload.subject,
          status: 'FAILED',
          errorCode: lastError?.code || 'WELCOME_EMAIL_DELIVERY_FAILED',
          errorMessage: lastError?.message || 'Welcome email delivery failed.',
          attempts: attemptsMade,
          idempotencyKey,
        },
        { db }
      )
    : null;

  await safeWriteAuditFn({
    actorId: null,
    actorRoleCode: null,
    collegeId: primaryAssignment?.college_id || student?.college_id || null,
    action: 'EMAIL_DELIVERY_FAILED',
    entityType: 'USER_ACCOUNT',
    entityId: personalization.userId,
    detail: {
      outcome: 'FAILED',
      emailType: 'FIRST_SIGN_IN_WELCOME',
      roleCode: personalization.roleCode,
      subject: emailPayload.subject,
      attempts: attemptsMade,
      mode: env.EMAIL_MODE,
      errorCode: lastError?.code || 'WELCOME_EMAIL_DELIVERY_FAILED',
      statusCode: lastError?.statusCode ?? lastError?.responseCode ?? null,
      emailLogId,
    },
  }).catch(() => {});

  return {
    sent: false,
    attempts: attemptsMade,
    roleCode: personalization.roleCode,
    errorCode: lastError?.code || 'WELCOME_EMAIL_DELIVERY_FAILED',
  };
}
