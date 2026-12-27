import { describe, it, expect, vi } from 'vitest';
import { startScheduler } from '../../src/jobs/scheduler.js';
import { runEmailRetryJob } from '../../src/jobs/emailRetryJob.js';

describe('U9 — Free-tier resilience (wake catch-up sweep & transactional email queue priority)', () => {
  it('runs a catch-up job sweep shortly after startup/wake instead of waiting a full interval', async () => {
    const runSweepFn = vi.fn().mockResolvedValue({ ok: true });
    const handle = startScheduler({
      env: {
        NODE_ENV: 'production',
        schedulerEnabled: true,
        SCHEDULER_INTERVAL_SECONDS: 600,
      },
      runSweepFn,
      startupDelayMs: 15,
    });

    try {
      expect(handle).toBeTruthy();
      await new Promise((r) => setTimeout(r, 60));
      expect(runSweepFn).toHaveBeenCalledTimes(1);
    } finally {
      if (handle && typeof handle.stop === 'function') handle.stop();
      else if (handle) clearInterval(handle);
    }
  });

  it('drains high-priority transactional emails before reminders when daily free-tier quota reopens', async () => {
    const executedSql = [];
    const mockDb = {
      query: vi.fn(async (sql) => {
        executedSql.push(sql);
        if (sql.includes('FROM system_configuration')) return [[]];
        if (sql.includes('FROM email_delivery_log') && sql.includes('COUNT(*)')) {
          return [[{ sent_today: 0, sent_month: 0 }]];
        }
        if (sql.includes("status = 'QUEUED_LIMIT'")) {
          return [[]];
        }
        if (sql.includes('FROM notification n')) {
          return [[]];
        }
        return [[]];
      }),
    };

    await runEmailRetryJob({
      asOf: new Date('2026-12-27T08:00:00Z'),
      db: mockDb,
      env: { EMAIL_MODE: 'resend', EMAIL_BATCH_SIZE: 10, EMAIL_DAILY_LIMIT: 90, EMAIL_MONTHLY_LIMIT: 2800 },
      sendEmailFn: vi.fn(),
      safeWriteAuditFn: vi.fn().mockResolvedValue(null),
    });

    const queueSql = executedSql.find((s) => s.includes("status = 'QUEUED_LIMIT'")) || '';
    expect(queueSql).toMatch(/ORDER BY\s+CASE/i);
    expect(queueSql).toContain('USER_INVITE');
    expect(queueSql).toContain('NOTIFICATION_COMPLETED');
  });
});
