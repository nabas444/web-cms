import { beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';
import { handleResendWebhookEvent } from '../../src/services/emailDeliveryService.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Resend webhook hardening: live MySQL deduplication', () => {
  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(getPool());
    // Migrations are idempotent: running twice must not fail
    await runIdempotentMigrations(getPool());
    await runSeed();
  }, 30_000);

  it('enforces UNIQUE svix_id, processes distinct events, and records unmatched recipients', async () => {
    const db = getPool();
    const [[student]] = await db.query(
      "SELECT user_id, university_email FROM user_account WHERE university_email = 'abebe.bekele@aau.edu.et' LIMIT 1"
    );
    const event = {
      type: 'email.complained',
      data: { email_id: 're_live_1', to: [student.university_email] },
    };

    const first = await handleResendWebhookEvent(event, { db, svixId: 'msg_live_dup' });
    expect(first).toMatchObject({ duplicate: false, updatedUsers: 1, unmatchedCount: 0 });

    const second = await handleResendWebhookEvent(event, { db, svixId: 'msg_live_dup' });
    expect(second).toMatchObject({ duplicate: true, updatedUsers: 0 });

    const [[auditCount]] = await db.query(
      "SELECT COUNT(*) AS cnt FROM audit_log WHERE action = 'EMAIL_COMPLAINT_RECORDED' AND entity_id = ?",
      [student.user_id]
    );
    expect(Number(auditCount.cnt)).toBe(1);

    const [[acct]] = await db.query(
      'SELECT email_delivery_status FROM user_account WHERE user_id = ?',
      [student.user_id]
    );
    expect(acct.email_delivery_status).toBe('COMPLAINED');

    const unmatched = await handleResendWebhookEvent(
      { type: 'email.bounced', data: { email_id: 're_live_2', to: ['bounced@resend.dev'] } },
      { db, svixId: 'msg_live_unmatched' }
    );
    expect(unmatched).toMatchObject({ duplicate: false, updatedUsers: 0, unmatchedCount: 1 });

    const [rows] = await db.query(
      "SELECT svix_id, event_type, updated_users, unmatched_count FROM resend_webhook_event WHERE svix_id IN ('msg_live_dup','msg_live_unmatched') ORDER BY svix_id"
    );
    expect(rows).toEqual([
      { svix_id: 'msg_live_dup', event_type: 'email.complained', updated_users: 1, unmatched_count: 0 },
      { svix_id: 'msg_live_unmatched', event_type: 'email.bounced', updated_users: 0, unmatched_count: 1 },
    ]);

    // No recipient address is stored in the dedup table
    const [cols] = await db.query(
      "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resend_webhook_event'"
    );
    expect(cols.map((c) => c.COLUMN_NAME)).not.toContain('recipient_email');
  });
});
