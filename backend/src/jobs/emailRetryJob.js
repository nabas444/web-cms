import { getPool } from '../db/pool.js';
import { getEnv } from '../config/env.js';
import { configService } from '../services/configService.js';
import { sendEmail } from '../services/emailAdapter.js';
import {
  checkRecipientDeliverability,
  deliverTrackedEmail,
  getEmailQuotaStatus,
  reconstructEmailFromLogRow,
} from '../services/emailDeliveryService.js';
import { safeWriteAudit } from '../services/auditService.js';
import { toMysqlDatetime } from '../utils/dates.js';

/**
 * 1. Retries FAILED EMAIL notifications up to notify.email_retry_limit (default 3).
 * 2. Drains QUEUED_LIMIT rows from email_delivery_log in small batches once quota is available,
 *    reusing each row's stored idempotency_key so retries never send duplicates.
 * Skips accounts flagged as non-deliverable (FLAGGED_FAKE, BOUNCED, COMPLAINED).
 */
export async function runEmailRetryJob({
  asOf = new Date(),
  db = getPool(),
  env = getEnv(),
  sendEmailFn = undefined,
  safeWriteAuditFn = safeWriteAudit,
} = {}) {
  const retryLimit = Number((await configService.get('notify.email_retry_limit', { db })) ?? 3);
  const batchSize = Math.max(1, Number(env.EMAIL_BATCH_SIZE ?? 10));
  const quota = await getEmailQuotaStatus({ db, env, now: asOf });
  const enforceQuota = env.EMAIL_MODE === 'resend';
  const remainingQuota = enforceQuota
    ? Math.min(quota.dailyRemaining, quota.monthlyRemaining)
    : batchSize;

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let queuedDrained = 0;
  const nowSql = toMysqlDatetime(asOf);

  // Step A: Drain QUEUED_LIMIT email_delivery_log entries (oldest first, up to batch & quota)
  const queueBudget = Math.min(batchSize, remainingQuota);
  if (queueBudget > 0) {
    let queuedRows = [];
    try {
      const [qRows] = await db.query(
        `SELECT email_log_id, user_id, notification_id, email_type, recipient_email, subject,
                attempts, idempotency_key
           FROM email_delivery_log
          WHERE status = 'QUEUED_LIMIT'
          ORDER BY CASE
            WHEN email_type IN (
              'USER_INVITE',
              'ACCOUNT_REACTIVATED',
              'FIRST_TIME_WELCOME',
              'NOTIFICATION_RETURNED',
              'NOTIFICATION_COMPLETED',
              'NOTIFICATION_PAYMENT_REQUIRED',
              'NOTIFICATION_PAYMENT_RESULT'
            ) THEN 0
            WHEN email_type IN (
              'NOTIFICATION_NEW_TASK',
              'NOTIFICATION_RESUBMITTED',
              'NOTIFICATION_DECISION'
            ) THEN 1
            ELSE 2
          END ASC,
          created_at ASC,
          email_log_id ASC
          LIMIT ?`,
        [queueBudget]
      );
      queuedRows = Array.isArray(qRows) ? qRows : [];
    } catch {
      queuedRows = [];
    }

    for (const qRow of queuedRows) {
      const deliverability = await checkRecipientDeliverability(
        { userId: qRow.user_id, email: qRow.recipient_email },
        { db }
      );
      if (!deliverability.deliverable) {
        await db.query(
          `UPDATE email_delivery_log
              SET status = 'SKIPPED_SUPPRESSED',
                  error_code = ?,
                  error_message = ?
            WHERE email_log_id = ?`,
          [`SUPPRESSED_${deliverability.status}`, deliverability.note, qRow.email_log_id]
        );
        skipped += 1;
        continue;
      }

      const rebuilt = await reconstructEmailFromLogRow(qRow, { db, env });
      if (!rebuilt) {
        await db.query(
          `UPDATE email_delivery_log
              SET status = 'FAILED',
                  error_code = 'RECONSTRUCT_TARGET_MISSING',
                  error_message = 'Target account or notification no longer exists.'
            WHERE email_log_id = ?`,
          [qRow.email_log_id]
        );
        failed += 1;
        continue;
      }

      const effectiveSend = sendEmailFn || sendEmail;
      try {
        const res = await effectiveSend(
          {
            to: rebuilt.recipient,
            subject: rebuilt.subject,
            text: rebuilt.text,
            ...(rebuilt.html ? { html: rebuilt.html } : {}),
            idempotencyKey: qRow.idempotency_key || `queued-log-${qRow.email_log_id}`,
          },
          { env }
        );
        const messageId =
          typeof res?.messageId === 'string' && res.messageId.trim() ? res.messageId.trim() : null;
        if (!messageId) {
          throw Object.assign(new Error('Provider returned no message ID'), {
            code: 'EMAIL_MISSING_MESSAGE_ID',
          });
        }
        await db.query(
          `UPDATE email_delivery_log
              SET status = 'SENT',
                  provider_message_id = ?,
                  error_code = NULL,
                  error_message = NULL,
                  attempts = attempts + 1
            WHERE email_log_id = ?`,
          [messageId, qRow.email_log_id]
        );
        if (qRow.notification_id) {
          await db.query(
            `UPDATE notification
                SET delivery_status = 'SENT',
                    attempts = attempts + 1,
                    sent_at = ?,
                    provider_message_id = ?,
                    last_error = NULL
              WHERE notification_id = ?`,
            [nowSql, messageId, qRow.notification_id]
          );
        }
        await safeWriteAuditFn({
          actorId: null,
          actorRoleCode: null,
          action: 'EMAIL_DELIVERY_SENT',
          entityType: 'USER_ACCOUNT',
          entityId: qRow.user_id ? Number(qRow.user_id) : null,
          detail: {
            outcome: 'SUCCESS',
            emailType: qRow.email_type,
            subject: rebuilt.subject,
            mode: res?.mode || env.EMAIL_MODE,
            messageId,
            drainedFromQueue: true,
            emailLogId: Number(qRow.email_log_id),
          },
        }).catch(() => {});
        sent += 1;
        queuedDrained += 1;
      } catch (err) {
        await db.query(
          `UPDATE email_delivery_log
              SET status = 'FAILED',
                  error_code = ?,
                  error_message = ?,
                  attempts = attempts + 1
            WHERE email_log_id = ?`,
          [
            String(err?.code || 'QUEUE_RETRY_FAILED').slice(0, 64),
            String(err?.message || 'Queued retry failed.').slice(0, 255),
            qRow.email_log_id,
          ]
        );
        failed += 1;
      }
    }
  }

  // Step B: Retry FAILED EMAIL notifications and recover stale PENDING outbox rows within remaining quota
  const notifBudget = enforceQuota
    ? Math.max(0, Math.min(batchSize, remainingQuota - queuedDrained))
    : 50;
  if (notifBudget <= 0) {
    return { attempted: queuedDrained, sent, failed, skipped, queuedDrained };
  }

  const [rows] = await db.query(
    `SELECT n.notification_id, n.user_id, n.type, n.title, n.body, n.attempts, n.delivery_status, u.university_email
       FROM notification n
       JOIN user_account u ON u.user_id = n.user_id
      WHERE n.channel = 'EMAIL'
        AND (
          n.delivery_status = 'FAILED'
          OR (n.delivery_status = 'PENDING' AND n.created_at <= DATE_SUB(?, INTERVAL 60 SECOND))
        )
        AND n.attempts < ?
        AND (u.email_delivery_status IS NULL OR u.email_delivery_status = 'DELIVERABLE')
        AND NOT EXISTS (
          SELECT 1
            FROM email_delivery_log el
           WHERE el.notification_id = n.notification_id
             AND el.status IN ('SENT', 'QUEUED_LIMIT', 'SKIPPED_SUPPRESSED')
        )
      ORDER BY n.created_at ASC
      LIMIT ?`,
    [nowSql, retryLimit, notifBudget]
  );

  for (const r of rows) {
    const prevAttempts = Number(r.attempts || 0);
    const nextAttempt = prevAttempts + 1;
    const idempotencyKey =
      prevAttempts === 0 ? `notif-${r.notification_id}` : `notif-${r.notification_id}-retry-${nextAttempt}`;
    const delivery = await deliverTrackedEmail(
      {
        userId: Number(r.user_id),
        notificationId: Number(r.notification_id),
        emailType: `NOTIFICATION_${r.type || 'SYSTEM'}`,
        to: r.university_email,
        subject: r.title,
        text: r.body || r.title,
        idempotencyKey,
      },
      { db, env, ...(sendEmailFn ? { sendEmailFn } : {}), safeWriteAuditFn }
    );

    if (delivery.skipped || delivery.queued) {
      skipped += 1;
      continue;
    }

    if (delivery.delivered && delivery.messageId) {
      await db.query(
        `UPDATE notification
            SET delivery_status = 'SENT',
                attempts = attempts + 1,
                sent_at = ?,
                provider_message_id = ?,
                last_error = NULL
          WHERE notification_id = ?`,
        [nowSql, delivery.messageId, r.notification_id]
      );
      sent += 1;
    } else {
      await db.query(
        `UPDATE notification
            SET delivery_status = 'FAILED',
                attempts = attempts + 1,
                last_error = ?
          WHERE notification_id = ?`,
        [String(delivery.errorMessage || delivery.errorCode || 'Retry failed').slice(0, 255), r.notification_id]
      );
      failed += 1;
    }
  }

  return { attempted: rows.length + queuedDrained, sent, failed, skipped, queuedDrained };
}
