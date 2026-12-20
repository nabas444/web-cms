import { getPool } from '../db/pool.js';
import { deliverTrackedEmail } from './emailDeliveryService.js';
import { toMysqlDatetime } from '../utils/dates.js';

/**
 * Creates IN_APP and EMAIL notification rows.
 * If email delivery fails or is suppressed, the IN_APP row remains intact and the EMAIL row records
 * FAILED + last_error (or is skipped safely when the user's email is flagged/bounced/complained).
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
