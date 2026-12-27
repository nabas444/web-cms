import { getPool } from '../db/pool.js';
import { getTransactionPool, isTransactionConnection, registerAfterCommit } from '../db/tx.js';
import { logger } from '../config/logger.js';
import { deliverTrackedEmail } from './emailDeliveryService.js';
import { toMysqlDatetime } from '../utils/dates.js';

const pendingEmailDeliveries = new Set();

/**
 * Awaits all in-flight post-commit email deliveries (for tests and graceful shutdown).
 */
export async function waitForPendingEmailDeliveries() {
  while (pendingEmailDeliveries.size > 0) {
    await Promise.allSettled([...pendingEmailDeliveries]);
  }
}

async function deliverNotificationEmail({
  notificationId,
  userId,
  recipient,
  type,
  title,
  body,
  db,
  sendEmailFn,
}) {
  const delivery = await deliverTrackedEmail(
    {
      userId,
      notificationId,
      emailType: `NOTIFICATION_${type || 'SYSTEM'}`,
      to: recipient,
      subject: title,
      text: body || title,
      idempotencyKey: `notif-${notificationId}`,
    },
    { db, ...(sendEmailFn ? { sendEmailFn } : {}) }
  );

  if (delivery.delivered && delivery.messageId) {
    await db.query(
      `UPDATE notification
          SET delivery_status = 'SENT',
              attempts = ?,
              sent_at = ?,
              provider_message_id = ?,
              last_error = NULL
        WHERE notification_id = ?`,
      [delivery.attempts || 1, toMysqlDatetime(new Date()), delivery.messageId, notificationId]
    );
  } else if (delivery.queued) {
    await db.query(
      `UPDATE notification
          SET delivery_status = 'PENDING',
              last_error = ?
        WHERE notification_id = ?`,
      [String(delivery.queuedReason || 'Queued due to sending quota').slice(0, 255), notificationId]
    );
  } else {
    const errText = delivery.skipped
      ? `Suppressed (${delivery.skippedReason}): ${delivery.skippedNote || 'Address undeliverable'}`
      : delivery.errorMessage || delivery.errorCode || 'Email delivery failed';
    await db.query(
      `UPDATE notification
          SET delivery_status = 'FAILED',
              attempts = ?,
              last_error = ?
        WHERE notification_id = ?`,
      [delivery.skipped ? 0 : Math.max(1, delivery.attempts || 1), String(errText).slice(0, 255), notificationId]
    );
  }
}

function schedulePostCommitEmail(params) {
  const task = Promise.resolve()
    .then(() => deliverNotificationEmail(params))
    .catch((err) => {
      logger.warn('Post-commit notification email delivery failed', {
        notificationId: params.notificationId,
        userId: params.userId,
        code: err?.code || null,
        message: err?.message || String(err),
      });
    })
    .finally(() => {
      pendingEmailDeliveries.delete(task);
    });
  pendingEmailDeliveries.add(task);
}

/**
 * Creates IN_APP and EMAIL notification rows.
 * When called inside a transaction (`withTransaction`), the EMAIL row is persisted as PENDING
 * and external email delivery is deferred until AFTER the transaction commits and releases its
 * connection (outbox pattern). If the process exits before delivery finishes, `emailRetryJob`
 * picks up stale PENDING rows safely using the same idempotency key.
 * Never imports Express.
 */
export async function notifyUser(
  { userId, email = null, requestId = null, taskId = null, type, title, body = null, linkPath = null },
  { db = getPool(), sendEmailFn = undefined } = {}
) {
  const [[prefs]] = await db.query(
    'SELECT university_email, notify_in_app, notify_email FROM user_account WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (!prefs) return;

  if (prefs.notify_in_app) {
    await db.query(
      `INSERT INTO notification
         (user_id, request_id, task_id, type, title, body, link_path, channel, delivery_status, attempts, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'IN_APP', 'SENT', 1, ?)`,
      [userId, requestId, taskId, type, title, body, linkPath, toMysqlDatetime(new Date())]
    );
  }

  if (prefs.notify_email) {
    const recipient = email || prefs.university_email;
    const [res] = await db.query(
      `INSERT INTO notification
         (user_id, request_id, task_id, type, title, body, link_path, channel, delivery_status, attempts)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'EMAIL', 'PENDING', 0)`,
      [userId, requestId, taskId, type, title, body, linkPath]
    );
    const notificationId = Number(res.insertId);
    const payload = {
      notificationId,
      userId,
      recipient,
      type,
      title,
      body,
      sendEmailFn,
    };

    if (isTransactionConnection(db)) {
      const postCommitPool = getTransactionPool(db) || getPool();
      registerAfterCommit(db, () => {
        schedulePostCommitEmail({ ...payload, db: postCommitPool });
      });
      return;
    }

    await deliverNotificationEmail({ ...payload, db });
  }
}

export async function notifyOfficeOfficers(
  { officeId, requestId = null, taskId = null, type, title, body = null, linkPath = null },
  { db = getPool() } = {}
) {
  if (!officeId) return;
  const [rows] = await db.query(
    `SELECT DISTINCT user_id
       FROM role_assignment
      WHERE office_id = ? AND status = 'ACTIVE'`,
    [officeId]
  );
  for (const row of rows) {
    await notifyUser(
      { userId: Number(row.user_id), requestId, taskId, type, title, body, linkPath },
      { db }
    );
  }
}

export async function notifyCollegeAdmins(
  { collegeId, requestId = null, type, title, body = null, linkPath = null },
  { db = getPool() } = {}
) {
  if (!collegeId) return;
  const [rows] = await db.query(
    `SELECT DISTINCT ra.user_id
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
      WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'`,
    [collegeId]
  );
  for (const row of rows) {
    await notifyUser(
      { userId: Number(row.user_id), requestId, type, title, body, linkPath },
      { db }
    );
  }
}

export async function notifySystemAdmins(
  { type, title, body = null, linkPath = null },
  { db = getPool() } = {}
) {
  const [rows] = await db.query(
    `SELECT DISTINCT ra.user_id
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
       JOIN user_account u ON u.user_id = ra.user_id
      WHERE r.role_code = 'ROLE_SYSTEM_ADMIN'
        AND ra.status = 'ACTIVE'
        AND u.status = 'ACTIVE'`
  );
  for (const row of rows) {
    await notifyUser(
      { userId: Number(row.user_id), type, title, body, linkPath },
      { db }
    );
  }
}
