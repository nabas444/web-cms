import { getPool } from '../db/pool.js';
import { configService } from '../services/configService.js';
import { deliverTrackedEmail } from '../services/emailDeliveryService.js';
import { toMysqlDatetime } from '../utils/dates.js';

/**
 * Retries FAILED EMAIL notifications up to notify.email_retry_limit (default 3).
 * Skips accounts flagged as non-deliverable (FLAGGED_FAKE, BOUNCED, COMPLAINED)
 * and sends a deterministic idempotency key per notification attempt to prevent duplicates.
 */
export async function runEmailRetryJob({ asOf = new Date(), db = getPool(), sendEmailFn = undefined } = {}) {
  const retryLimit = Number((await configService.get('notify.email_retry_limit', { db })) ?? 3);
  const [rows] = await db.query(
    `SELECT n.notification_id, n.user_id, n.type, n.title, n.body, n.attempts, u.university_email
       FROM notification n
       JOIN user_account u ON u.user_id = n.user_id
      WHERE n.channel = 'EMAIL'
        AND n.delivery_status = 'FAILED'
        AND n.attempts < ?
        AND (u.email_delivery_status IS NULL OR u.email_delivery_status = 'DELIVERABLE')
      ORDER BY n.created_at ASC
      LIMIT 50`,
    [retryLimit]
  );

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const nowSql = toMysqlDatetime(asOf);

  for (const r of rows) {
    const nextAttempt = Number(r.attempts || 0) + 1;
    const delivery = await deliverTrackedEmail(
      {
        userId: Number(r.user_id),
        notificationId: Number(r.notification_id),
        emailType: `NOTIFICATION_${r.type || 'SYSTEM'}`,
        to: r.university_email,
        subject: r.title,
        text: r.body || r.title,
        idempotencyKey: `notif-${r.notification_id}-retry-${nextAttempt}`,
      },
      { db, ...(sendEmailFn ? { sendEmailFn } : {}) }
    );

    if (delivery.skipped) {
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

  return { attempted: rows.length, sent, failed, skipped };
}
