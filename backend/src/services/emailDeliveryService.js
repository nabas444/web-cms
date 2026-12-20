import crypto from 'node:crypto';
import { getPool } from '../db/pool.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { sendEmail } from './emailAdapter.js';
import { safeWriteAudit } from './auditService.js';
import { toMysqlDatetime } from '../utils/dates.js';
import {
  buildAccountReactivatedEmail,
  buildRoleWelcomeEmail,
  buildWelcomeInviteEmail,
} from './welcomeEmailTemplates.js';
import { homePathForRole } from '../config/constants.js';

export const EMAIL_DELIVERY_STATUS = Object.freeze({
  DELIVERABLE: 'DELIVERABLE',
  FLAGGED_FAKE: 'FLAGGED_FAKE',
  BOUNCED: 'BOUNCED',
  COMPLAINED: 'COMPLAINED',
});

const NON_DELIVERABLE_LABELS = Object.freeze({
  FLAGGED_FAKE: 'Account email is flagged as a non-real / demo address.',
  BOUNCED: 'Previous delivery bounced — address is marked undeliverable.',
  COMPLAINED: 'Recipient reported spam/complaint — sending is disabled.',
});

function truncateText(val, max = 250) {
  if (!val) return null;
  const s = String(val).trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Computes current UTC day and UTC month sent counts from metadata-only email_delivery_log
 * against configured Resend sending limits (EMAIL_DAILY_LIMIT, EMAIL_MONTHLY_LIMIT).
 */
export async function getEmailQuotaStatus(
  { db = getPool(), env = getEnv(), now = new Date() } = {}
) {
  const dailyLimit = Number(env.EMAIL_DAILY_LIMIT ?? 90);
  const monthlyLimit = Number(env.EMAIL_MONTHLY_LIMIT ?? 2800);
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  let dailySent = 0;
  let monthlySent = 0;
  if (db) {
    try {
      const [[row]] = await db.query(
        `SELECT
           SUM(created_at >= ?) AS daily_sent,
           COUNT(*) AS monthly_sent
          FROM email_delivery_log
         WHERE status = 'SENT'
           AND created_at >= ?`,
        [toMysqlDatetime(dayStart), toMysqlDatetime(monthStart)]
      );
      dailySent = Number(row?.daily_sent ?? 0);
      monthlySent = Number(row?.monthly_sent ?? 0);
    } catch (err) {
      if (
        err?.code !== 'ER_NO_SUCH_TABLE' &&
        err?.code !== 'ER_BAD_FIELD_ERROR' &&
        err?.code !== 'ENOTFOUND'
      ) {
        logger.warn('Non-blocking email quota check failed', { code: err?.code || null });
      }
    }
  }

  const dailyRemaining = Math.max(0, dailyLimit - dailySent);
  const monthlyRemaining = Math.max(0, monthlyLimit - monthlySent);
  let reason = null;
  if (dailyRemaining <= 0) reason = 'DAILY_LIMIT_REACHED';
  else if (monthlyRemaining <= 0) reason = 'MONTHLY_LIMIT_REACHED';

  return {
    dailySent,
    dailyLimit,
    dailyRemaining,
    monthlySent,
    monthlyLimit,
    monthlyRemaining,
    nearLimit: dailySent >= Math.ceil(dailyLimit * 0.8) || monthlySent >= Math.ceil(monthlyLimit * 0.8),
    limitReached: reason !== null,
    reason,
  };
}

/**
 * Regenerates email subject/text/html from current DB records for a metadata-only email_delivery_log row.
 * Never requires storing email body content in email_delivery_log.
 */
export async function reconstructEmailFromLogRow(logRow, { db = getPool(), env = getEnv() } = {}) {
  if (logRow.notification_id) {
    const [[notif]] = await db.query(
      `SELECT n.title, n.body, u.university_email
         FROM notification n
         JOIN user_account u ON u.user_id = n.user_id
        WHERE n.notification_id = ?
        LIMIT 1`,
      [logRow.notification_id]
    );
    if (!notif) return null;
    return {
      recipient: notif.university_email,
      subject: notif.title,
      text: notif.body || notif.title,
      html: undefined,
    };
  }

  const userId = logRow.user_id ? Number(logRow.user_id) : null;
  if (!userId) return null;

  const [[u]] = await db.query(
    `SELECT u.user_id, u.university_email, u.full_name, u.status,
            r.role_code, r.default_title, c.name_en AS college_name, c.campus AS college_campus,
            o.title_en AS office_title
       FROM user_account u
       LEFT JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
       LEFT JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN college c ON c.college_id = ra.college_id
       LEFT JOIN office o ON o.office_id = ra.office_id
      WHERE u.user_id = ?
      LIMIT 1`,
    [userId]
  );
  if (!u) return null;

  const roleLabel = u.default_title || 'AAU Clearance User';
  if (logRow.email_type === 'ACCOUNT_REACTIVATED') {
    const built = buildAccountReactivatedEmail({
      fullName: u.full_name,
      roleLabel,
      appBaseUrl: env.APP_BASE_URL,
    });
    return { recipient: u.university_email, subject: built.subject, text: built.text, html: built.html };
  }
  if (logRow.email_type === 'FIRST_SIGN_IN_WELCOME' && u.role_code) {
    const built = buildRoleWelcomeEmail({
      roleCode: u.role_code,
      fullName: u.full_name,
      roleTitle: roleLabel,
      collegeName: u.college_name || null,
      officeTitle: u.office_title || null,
      campus: u.college_campus || null,
      dashboardPath: homePathForRole(u.role_code),
      appBaseUrl: env.APP_BASE_URL,
    });
    return { recipient: u.university_email, subject: built.subject, text: built.text, html: built.html };
  }
  const built = buildWelcomeInviteEmail({
    fullName: u.full_name,
    roleLabel,
    appBaseUrl: env.APP_BASE_URL,
  });
  return { recipient: u.university_email, subject: built.subject, text: built.text, html: undefined };
}

/**
 * Checks whether a recipient account is allowed to receive email.
 * Stops sending immediately if flagged as fake, bounced, or complained.
 */
export async function checkRecipientDeliverability({ userId = null, email = null }, { db = getPool() } = {}) {
  if (!db || (!userId && !email)) {
    return { deliverable: true, status: EMAIL_DELIVERY_STATUS.DELIVERABLE, note: null };
  }
  try {
    const querySql = userId
      ? 'SELECT user_id, email_delivery_status, email_delivery_note FROM user_account WHERE user_id = ? LIMIT 1'
      : 'SELECT user_id, email_delivery_status, email_delivery_note FROM user_account WHERE LOWER(university_email) = LOWER(?) LIMIT 1';
    const [rows] = await db.query(querySql, [userId || String(email).trim()]);
    const row = rows?.[0];
    if (!row || !row.email_delivery_status || row.email_delivery_status === EMAIL_DELIVERY_STATUS.DELIVERABLE) {
      return { deliverable: true, status: EMAIL_DELIVERY_STATUS.DELIVERABLE, note: null };
    }
    return {
      deliverable: false,
      status: row.email_delivery_status,
      note: row.email_delivery_note || NON_DELIVERABLE_LABELS[row.email_delivery_status] || 'Address is undeliverable.',
    };
  } catch (err) {
    // Do not break unit tests that inject mock DBs without user_account deliverability columns
    if (err?.code === 'ER_BAD_FIELD_ERROR' || err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ENOTFOUND') {
      return { deliverable: true, status: EMAIL_DELIVERY_STATUS.DELIVERABLE, note: null };
    }
    throw err;
  }
}

/**
 * Persists a metadata-only email delivery record (never stores text_body or html_body).
 * Enforces that status='SENT' always has a non-empty providerMessageId.
 */
export async function recordEmailDeliveryLog(
  {
    userId = null,
    notificationId = null,
    emailType,
    recipientEmail,
    subject,
    status,
    providerMessageId = null,
    errorCode = null,
    errorMessage = null,
    attempts = 1,
    idempotencyKey = null,
  },
  { db = getPool() } = {}
) {
  if (status === 'SENT' && (!providerMessageId || !String(providerMessageId).trim())) {
    throw new Error('Cannot record SENT email delivery without a provider message ID.');
  }
  if (!db) return null;
  try {
    const [ins] = await db.query(
      `INSERT INTO email_delivery_log
         (user_id, notification_id, email_type, recipient_email, subject, status,
          provider_message_id, error_code, error_message, attempts, idempotency_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId ? Number(userId) : null,
        notificationId ? Number(notificationId) : null,
        String(emailType || 'SYSTEM').slice(0, 64),
        String(recipientEmail || '').trim().toLowerCase().slice(0, 160),
        String(subject || '').slice(0, 255),
        status,
        providerMessageId ? String(providerMessageId).slice(0, 128) : null,
        errorCode ? String(errorCode).slice(0, 64) : null,
        truncateText(errorMessage, 255),
        Math.max(0, Number(attempts || 0)),
        idempotencyKey ? String(idempotencyKey).slice(0, 128) : null,
      ]
    );
    return Number(ins.insertId);
  } catch (err) {
    logger.warn('Non-blocking email_delivery_log write failed', {
      emailType,
      status,
      code: err?.code || null,
    });
    return null;
  }
}

/**
 * Central tracked email sender for all application workflows.
 * - Checks user_account.email_delivery_status before calling Resend.
 * - Writes metadata-only email_delivery_log row (no body content).
 * - Writes EMAIL_DELIVERY_SENT / EMAIL_DELIVERY_FAILED / EMAIL_DELIVERY_SKIPPED audit entry.
 * - Never records success without a provider message ID.
 * - Never throws on provider failure so account actions are not rolled back.
 */
export async function deliverTrackedEmail(
  {
    userId = null,
    notificationId = null,
    emailType,
    to,
    subject,
    text,
    html = undefined,
    idempotencyKey = undefined,
    actorId = null,
    actorRoleCode = null,
    collegeId = null,
    extraAuditDetail = {},
  },
  {
    db = getPool(),
    env = getEnv(),
    sendEmailFn = sendEmail,
    safeWriteAuditFn = safeWriteAudit,
    retryDelaysMs = undefined,
    skipDeliverabilityCheck = false,
    enforceQuota = undefined,
  } = {}
) {
  const effectiveKey = idempotencyKey || `${String(emailType || 'mail').toLowerCase()}-${userId || 'anon'}-${crypto.randomUUID()}`;
  const shouldEnforceQuota =
    enforceQuota !== undefined ? Boolean(enforceQuota) : env.EMAIL_MODE === 'resend';

  if (!skipDeliverabilityCheck) {
    const check = await checkRecipientDeliverability({ userId, email: to }, { db });
    if (!check.deliverable) {
      const emailLogId = await recordEmailDeliveryLog(
        {
          userId,
          notificationId,
          emailType,
          recipientEmail: to,
          subject,
          status: 'SKIPPED_SUPPRESSED',
          providerMessageId: null,
          errorCode: `SUPPRESSED_${check.status}`,
          errorMessage: check.note,
          attempts: 0,
          idempotencyKey: effectiveKey,
        },
        { db }
      );

      const auditPayload = {
        actorId,
        actorRoleCode,
        collegeId,
        action: 'EMAIL_DELIVERY_SKIPPED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          outcome: 'SKIPPED',
          emailType,
          subject,
          reason: check.status,
          note: check.note,
          emailLogId,
          ...extraAuditDetail,
        },
      };
      await (db && typeof db.release === 'function'
        ? safeWriteAuditFn(auditPayload, { db })
        : safeWriteAuditFn(auditPayload)
      ).catch(() => {});

      return {
        delivered: false,
        queued: false,
        queuedReason: null,
        skipped: true,
        skippedReason: check.status,
        skippedNote: check.note,
        mode: env.EMAIL_MODE,
        messageId: null,
        attempts: 0,
        errorCode: `SUPPRESSED_${check.status}`,
        errorMessage: check.note,
        emailLogId,
      };
    }
  }

  if (shouldEnforceQuota) {
    const quota = await getEmailQuotaStatus({ db, env });
    if (quota.limitReached) {
      const limitMsg =
        quota.reason === 'DAILY_LIMIT_REACHED'
          ? `Daily sending limit reached (${quota.dailySent}/${quota.dailyLimit}). Queued for automatic retry.`
          : `Monthly sending limit reached (${quota.monthlySent}/${quota.monthlyLimit}). Queued for automatic retry.`;
      const emailLogId = await recordEmailDeliveryLog(
        {
          userId,
          notificationId,
          emailType,
          recipientEmail: to,
          subject,
          status: 'QUEUED_LIMIT',
          providerMessageId: null,
          errorCode: 'EMAIL_QUOTA_QUEUED',
          errorMessage: limitMsg,
          attempts: 0,
          idempotencyKey: effectiveKey,
        },
        { db }
      );

      const queuedAudit = {
        actorId,
        actorRoleCode,
        collegeId,
        action: 'EMAIL_DELIVERY_QUEUED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          outcome: 'QUEUED',
          emailType,
          subject,
          reason: quota.reason,
          dailySent: quota.dailySent,
          dailyLimit: quota.dailyLimit,
          monthlySent: quota.monthlySent,
          monthlyLimit: quota.monthlyLimit,
          emailLogId,
          ...extraAuditDetail,
        },
      };
      await (db && typeof db.release === 'function'
        ? safeWriteAuditFn(queuedAudit, { db })
        : safeWriteAuditFn(queuedAudit)
      ).catch(() => {});

      return {
        delivered: false,
        queued: true,
        queuedReason: quota.reason,
        skipped: false,
        skippedReason: null,
        skippedNote: null,
        mode: env.EMAIL_MODE,
        messageId: null,
        attempts: 0,
        errorCode: 'EMAIL_QUOTA_QUEUED',
        errorMessage: limitMsg,
        emailLogId,
        quota,
      };
    }
  }

  try {
    const res = await sendEmailFn(
      {
        to,
        subject,
        text,
        ...(html ? { html } : {}),
        idempotencyKey: effectiveKey,
      },
      { env, ...(retryDelaysMs !== undefined ? { retryDelaysMs } : {}) }
    );

    const messageId =
      typeof res?.messageId === 'string' && res.messageId.trim() ? res.messageId.trim() : null;
    if (!messageId) {
      const noIdErr = new Error('Email provider returned success without a message ID.');
      noIdErr.code = 'EMAIL_MISSING_MESSAGE_ID';
      throw noIdErr;
    }

    const attempts = Number(res?.attempts ?? 1);
    const mode = res?.mode || env.EMAIL_MODE;
    const emailLogId = await recordEmailDeliveryLog(
      {
        userId,
        notificationId,
        emailType,
        recipientEmail: to,
        subject,
        status: 'SENT',
        providerMessageId: messageId,
        attempts,
        idempotencyKey: effectiveKey,
      },
      { db }
    );

    const sentAuditPayload = {
      actorId,
      actorRoleCode,
      collegeId,
      action: 'EMAIL_DELIVERY_SENT',
      entityType: 'USER_ACCOUNT',
      entityId: userId,
      detail: {
        outcome: 'SUCCESS',
        emailType,
        subject,
        mode,
        messageId,
        attempts,
        emailLogId,
        ...extraAuditDetail,
      },
    };
    await (db && typeof db.release === 'function'
      ? safeWriteAuditFn(sentAuditPayload, { db })
      : safeWriteAuditFn(sentAuditPayload)
    ).catch(() => {});

    return {
      delivered: true,
      skipped: false,
      skippedReason: null,
      skippedNote: null,
      mode,
      messageId,
      attempts,
      errorCode: null,
      errorMessage: null,
      emailLogId,
    };
  } catch (err) {
    const attempts = Number(err?.attempts ?? 1);
    const errorCode = err?.code || 'EMAIL_DELIVERY_FAILED';
    const errorMessage = truncateText(err?.message || 'Email delivery failed.', 255);
    const emailLogId = await recordEmailDeliveryLog(
      {
        userId,
        notificationId,
        emailType,
        recipientEmail: to,
        subject,
        status: 'FAILED',
        providerMessageId: null,
        errorCode,
        errorMessage,
        attempts,
        idempotencyKey: effectiveKey,
      },
      { db }
    );

    const failedAuditPayload = {
      actorId,
      actorRoleCode,
      collegeId,
      action: 'EMAIL_DELIVERY_FAILED',
      entityType: 'USER_ACCOUNT',
      entityId: userId,
      detail: {
        outcome: 'FAILED',
        emailType,
        subject,
        mode: env.EMAIL_MODE,
        errorCode,
        statusCode: err?.statusCode ?? err?.responseCode ?? null,
        errorMessage,
        attempts,
        emailLogId,
        ...extraAuditDetail,
      },
    };
    await (db && typeof db.release === 'function'
      ? safeWriteAuditFn(failedAuditPayload, { db })
      : safeWriteAuditFn(failedAuditPayload)
    ).catch(() => {});

    return {
      delivered: false,
      skipped: false,
      skippedReason: null,
      skippedNote: null,
      mode: env.EMAIL_MODE,
      messageId: null,
      attempts,
      errorCode,
      errorMessage,
      emailLogId,
    };
  }
}

/**
 * Verifies Resend / Svix HMAC-SHA256 webhook signature on the exact raw request body.
 * Rejects missing headers, expired timestamps (> 5 min), or mismatched signatures.
 */
export function verifyResendWebhookSignature({
  rawBody,
  headers = {},
  secret,
  nowMs = Date.now(),
  toleranceSeconds = 300,
}) {
  const normalizedSecret = typeof secret === 'string' ? secret.trim() : '';
  if (!normalizedSecret) {
    return { valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  }
  const svixId = headers['svix-id'] || headers['webhook-id'];
  const svixTimestamp = headers['svix-timestamp'] || headers['webhook-timestamp'];
  const svixSignature = headers['svix-signature'] || headers['webhook-signature'];

  if (!svixId || !svixTimestamp || !svixSignature) {
    return { valid: false, reason: 'MISSING_SIGNATURE_HEADERS' };
  }

  const tsSec = Number(svixTimestamp);
  if (!Number.isFinite(tsSec)) {
    return { valid: false, reason: 'INVALID_TIMESTAMP' };
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - tsSec) > toleranceSeconds) {
    return { valid: false, reason: 'TIMESTAMP_OUT_OF_RANGE' };
  }

  const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody ?? '');
  const signedContent = `${svixId}.${svixTimestamp}.${rawString}`;

  const keyStr = normalizedSecret.startsWith('whsec_')
    ? normalizedSecret.slice('whsec_'.length)
    : normalizedSecret;
  const keyBytes = Buffer.from(keyStr, 'base64');
  const expectedSig = crypto
    .createHmac('sha256', keyBytes)
    .update(signedContent)
    .digest('base64');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  const candidates = String(svixSignature)
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const part of candidates) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    const actualBuf = Buffer.from(sig, 'utf8');
    if (actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return { valid: true, reason: null };
    }
  }

  return { valid: false, reason: 'SIGNATURE_MISMATCH' };
}

/**
 * Processes verified Resend webhook events (`email.bounced`, `email.complained`).
 * Automatically marks affected user accounts as BOUNCED or COMPLAINED to protect domain reputation.
 */
export async function handleResendWebhookEvent(
  event,
  { db = getPool(), safeWriteAuditFn = safeWriteAudit, now = new Date(), svixId = null } = {}
) {
  const eventType = String(event?.type || '').toLowerCase();
  if (eventType !== 'email.bounced' && eventType !== 'email.complained') {
    return { handled: false, duplicate: false, eventType, updatedUsers: 0, unmatchedCount: 0 };
  }

  const nextStatus =
    eventType === 'email.bounced'
      ? EMAIL_DELIVERY_STATUS.BOUNCED
      : EMAIL_DELIVERY_STATUS.COMPLAINED;

  const nowSql = toMysqlDatetime(now);
  const providerMessageId = event?.data?.email_id ? String(event.data.email_id).slice(0, 128) : null;
  const normalizedSvixId =
    typeof svixId === 'string' && svixId.trim() ? svixId.trim().slice(0, 128) : null;

  let trackedEventInserted = false;
  if (normalizedSvixId) {
    try {
      await db.query(
        `INSERT INTO resend_webhook_event
           (svix_id, event_type, provider_message_id, received_at)
         VALUES (?, ?, ?, ?)`,
        [normalizedSvixId, eventType, providerMessageId, nowSql]
      );
      trackedEventInserted = true;
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
        logger.info('Resend webhook duplicate ignored', {
          eventType,
          svixId: normalizedSvixId,
          providerMessageId,
        });
        return {
          handled: true,
          duplicate: true,
          eventType,
          nextStatus,
          updatedUsers: 0,
          unmatchedCount: 0,
        };
      }
      if (err?.code !== 'ER_NO_SUCH_TABLE') {
        throw err;
      }
    }
  }

  const rawRecipients = Array.isArray(event?.data?.to)
    ? event.data.to
    : event?.data?.to
      ? [event.data.to]
      : [];
  const emails = rawRecipients
    .map((r) => String(r || '').trim().toLowerCase())
    .filter((r) => r.includes('@'));

  if (emails.length === 0) {
    return { handled: true, duplicate: false, eventType, nextStatus, updatedUsers: 0, unmatchedCount: 0 };
  }

  const bounceMsg =
    event?.data?.bounce?.message ||
    event?.data?.bounce?.type ||
    (eventType === 'email.bounced' ? 'Hard bounce reported by Resend.' : 'Spam complaint reported by Resend.');
  const note = truncateText(`Resend ${eventType}: ${bounceMsg}`, 255);

  let updatedUsers = 0;
  let unmatchedCount = 0;
  try {
  for (const recipient of emails) {
    const [users] = await db.query(
      'SELECT user_id FROM user_account WHERE LOWER(university_email) = ? LIMIT 1',
      [recipient]
    );
    const userId = users?.[0]?.user_id ? Number(users[0].user_id) : null;
    if (!userId) {
      unmatchedCount += 1;
      continue;
    }

    await db.query(
      `UPDATE user_account
          SET email_delivery_status = ?,
              email_delivery_note = ?,
              email_delivery_updated_at = ?
        WHERE user_id = ?`,
      [nextStatus, note, nowSql, userId]
    );
    updatedUsers += 1;

    await safeWriteAuditFn({
      actorId: null,
      actorRoleCode: null,
      action: eventType === 'email.bounced' ? 'EMAIL_BOUNCE_RECORDED' : 'EMAIL_COMPLAINT_RECORDED',
      entityType: 'USER_ACCOUNT',
      entityId: userId,
      detail: {
        eventType,
        nextStatus,
        providerMessageId,
        note,
      },
    }).catch(() => {});
  }
  } catch (err) {
    // Release the dedup claim so Resend's retry of this same svix-id is processed, not dropped.
    if (trackedEventInserted) {
      await db
        .query('DELETE FROM resend_webhook_event WHERE svix_id = ?', [normalizedSvixId])
        .catch(() => {});
    }
    throw err;
  }

  if (unmatchedCount > 0) {
    logger.info('Resend webhook processed with unmatched recipient(s)', {
      eventType,
      providerMessageId,
      updatedUsers,
      unmatchedCount,
    });
  }

  if (trackedEventInserted) {
    await db
      .query(
        `UPDATE resend_webhook_event
            SET updated_users = ?, unmatched_count = ?
          WHERE svix_id = ?`,
        [updatedUsers, unmatchedCount, normalizedSvixId]
      )
      .catch(() => {});
  }

  return { handled: true, duplicate: false, eventType, nextStatus, updatedUsers, unmatchedCount };
}
