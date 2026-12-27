import { describe, it, expect, vi } from 'vitest';
import { withTransaction } from '../../src/db/tx.js';
import { notifyUser } from '../../src/services/notificationService.js';
import { runEmailRetryJob } from '../../src/jobs/emailRetryJob.js';

function createFakePoolAndTx() {
  const events = [];
  const notifications = new Map();
  let nextNotifId = 100;
  let nextLogId = 500;

  function makeQueryExecutor(source) {
    return vi.fn(async (sql, params = []) => {
      events.push({ source, sql: sql.trim().split('\n')[0] });
      if (sql.includes('SELECT university_email, notify_in_app, notify_email')) {
        return [[{ university_email: 'student@aau.edu.et', notify_in_app: 1, notify_email: 1 }]];
      }
      if (sql.includes('INSERT INTO notification')) {
        nextNotifId += 1;
        const isEmail = sql.includes("'EMAIL'");
        notifications.set(nextNotifId, {
          notification_id: nextNotifId,
          channel: isEmail ? 'EMAIL' : 'IN_APP',
          delivery_status: isEmail ? 'PENDING' : 'SENT',
          attempts: isEmail ? 0 : 1,
          provider_message_id: null,
          last_error: null,
        });
        return [{ insertId: nextNotifId, affectedRows: 1 }];
      }
      if (sql.includes('email_delivery_status')) {
        return [[{ user_id: 7, email_delivery_status: 'DELIVERABLE', email_delivery_note: null }]];
      }
      if (sql.includes('COUNT(*) AS sent_today') || sql.includes('email_delivery_log') && sql.includes('COUNT(*)')) {
        return [[{ sent_today: 0, sent_month: 0 }]];
      }
      if (sql.includes('INSERT INTO email_delivery_log')) {
        nextLogId += 1;
        return [{ insertId: nextLogId, affectedRows: 1 }];
      }
      if (sql.includes('UPDATE email_delivery_log')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('UPDATE notification')) {
        const id = Number(params[params.length - 1]);
        const row = notifications.get(id);
        if (row) {
          if (sql.includes("delivery_status = 'SENT'")) {
            row.delivery_status = 'SENT';
            row.provider_message_id = params[2];
          } else if (sql.includes("delivery_status = 'FAILED'")) {
            row.delivery_status = 'FAILED';
            row.last_error = params[1];
          }
        }
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT COALESCE(MAX(CAST(SUBSTRING(audit_ref')) {
        return [[{ last_seq: 1 }]];
      }
      if (sql.includes('INSERT INTO audit_log')) {
        return [{ insertId: 1, affectedRows: 1 }];
      }
      return [[]];
    });
  }

  const poolQuery = makeQueryExecutor('pool');
  const pool = {
    query: poolQuery,
    getConnection: vi.fn(async () => {
      const conn = {
        released: false,
        beginTransaction: vi.fn(async () => events.push({ source: 'tx', op: 'BEGIN' })),
        commit: vi.fn(async () => events.push({ source: 'tx', op: 'COMMIT' })),
        rollback: vi.fn(async () => events.push({ source: 'tx', op: 'ROLLBACK' })),
        release: vi.fn(() => {
          conn.released = true;
          events.push({ source: 'tx', op: 'RELEASE' });
        }),
        query: makeQueryExecutor('conn'),
      };
      return conn;
    }),
  };

  return { pool, events, notifications };
}

describe('U5 — Email delivery moved outside database transactions', () => {
  it('does not send email when the enclosing transaction rolls back', async () => {
    const { pool } = createFakePoolAndTx();
    const sendEmailFn = vi.fn().mockResolvedValue({
      delivered: true,
      mode: 'console',
      messageId: 'msg-rollback',
    });

    await expect(
      withTransaction(
        async (conn) => {
          await notifyUser(
            { userId: 7, type: 'DECISION', title: 'Approved', body: 'Your task was approved' },
            { db: conn, sendEmailFn }
          );
          throw new Error('Simulated failure after notifyUser');
        },
        { pool }
      )
    ).rejects.toThrow('Simulated failure after notifyUser');

    expect(sendEmailFn).not.toHaveBeenCalled();
  });

  it('commits and releases DB connection before slow email delivery completes', async () => {
    const { pool, events, notifications } = createFakePoolAndTx();
    let resolveEmail;
    const emailStarted = new Promise((r) => {
      resolveEmail = r;
    });
    let releaseEmail;
    const emailGate = new Promise((r) => {
      releaseEmail = r;
    });

    const sendEmailFn = vi.fn(async () => {
      events.push({ source: 'email', op: 'SEND_START' });
      resolveEmail();
      await emailGate;
      events.push({ source: 'email', op: 'SEND_END' });
      return { delivered: true, mode: 'console', messageId: 'msg-after-commit' };
    });

    const t0 = Date.now();
    await withTransaction(
      async (conn) => {
        await notifyUser(
          { userId: 7, type: 'DECISION', title: 'Approved', body: 'Step done' },
          { db: conn, sendEmailFn }
        );
      },
      { pool }
    );
    const txDurationMs = Date.now() - t0;

    // Transaction must have committed and released WITHOUT waiting for emailGate
    expect(txDurationMs).toBeLessThan(150);
    const commitIdx = events.findIndex((e) => e.op === 'COMMIT');
    const releaseIdx = events.findIndex((e) => e.op === 'RELEASE');
    expect(commitIdx).toBeGreaterThan(-1);
    expect(releaseIdx).toBeGreaterThan(commitIdx);

    // Email starts after commit & release
    await emailStarted;
    const sendStartIdx = events.findIndex((e) => e.op === 'SEND_START');
    expect(sendStartIdx).toBeGreaterThan(releaseIdx);

    releaseEmail();
    // Wait for background notification delivery to finish updating notification row
    const mod = await import('../../src/services/notificationService.js');
    if (typeof mod.waitForPendingEmailDeliveries === 'function') {
      await mod.waitForPendingEmailDeliveries();
    }

    const emailNotif = [...notifications.values()].find((n) => n.channel === 'EMAIL');
    expect(emailNotif?.delivery_status).toBe('SENT');
    expect(emailNotif?.provider_message_id).toBe('msg-after-commit');
  });

  it('sends only once when a transaction retries on ER_LOCK_DEADLOCK', async () => {
    const { pool } = createFakePoolAndTx();
    const sendEmailFn = vi.fn().mockResolvedValue({
      delivered: true,
      mode: 'console',
      messageId: 'msg-retry-once',
    });

    let attempt = 0;
    await withTransaction(
      async (conn) => {
        attempt += 1;
        await notifyUser(
          { userId: 7, type: 'DECISION', title: 'Approved', body: 'Deadlock test' },
          { db: conn, sendEmailFn }
        );
        if (attempt === 1) {
          throw Object.assign(new Error('Deadlock'), { code: 'ER_LOCK_DEADLOCK' });
        }
      },
      { pool }
    );

    const mod = await import('../../src/services/notificationService.js');
    if (typeof mod.waitForPendingEmailDeliveries === 'function') {
      await mod.waitForPendingEmailDeliveries();
    }

    expect(attempt).toBe(2);
    expect(sendEmailFn).toHaveBeenCalledTimes(1);
  });

  it('emailRetryJob picks up stale PENDING EMAIL notifications left behind after a crash', async () => {
    const executedSql = [];
    const mockDb = {
      query: vi.fn(async (sql) => {
        executedSql.push(sql);
        if (sql.includes('FROM system_config')) {
          return [[{ scope_type: 'GLOBAL', value_json: '3' }]];
        }
        if (sql.includes('FROM email_delivery_log') && sql.includes('COUNT(*)')) {
          return [[{ sent_today: 0, sent_month: 0 }]];
        }
        if (sql.includes('FROM email_delivery_log') && sql.includes("status = 'QUEUED_LIMIT'")) {
          return [[]];
        }
        if (sql.includes('FROM notification n')) {
          return [[
            {
              notification_id: 901,
              user_id: 7,
              type: 'DECISION',
              title: 'Task approved',
              body: 'Body text',
              attempts: 0,
              delivery_status: 'PENDING',
              university_email: 'student@aau.edu.et',
            },
          ]];
        }
        if (sql.includes('email_delivery_status')) {
          return [[{ user_id: 7, email_delivery_status: 'DELIVERABLE', email_delivery_note: null }]];
        }
        if (sql.includes('INSERT INTO email_delivery_log')) return [{ insertId: 77 }];
        return [{ affectedRows: 1 }];
      }),
    };

    const sendEmailFn = vi.fn().mockResolvedValue({
      delivered: true,
      mode: 'console',
      messageId: 'msg-stale-pending',
    });

    const result = await runEmailRetryJob({
      asOf: new Date('2026-12-27T12:00:00Z'),
      db: mockDb,
      env: { EMAIL_MODE: 'console', EMAIL_BATCH_SIZE: 10, EMAIL_DAILY_CAP: 100, EMAIL_MONTHLY_CAP: 3000 },
      sendEmailFn,
      safeWriteAuditFn: vi.fn().mockResolvedValue(null),
    });

    const selectNotifSql = executedSql.find((s) => s.includes('FROM notification n')) || '';
    expect(selectNotifSql).toContain("n.delivery_status = 'PENDING'");
    expect(result.sent).toBe(1);
    expect(sendEmailFn).toHaveBeenCalledTimes(1);
    expect(sendEmailFn.mock.calls[0][0].idempotencyKey).toBe('notif-901');
  });
});
