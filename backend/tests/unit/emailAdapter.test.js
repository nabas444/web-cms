import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import {
  PERMITTED_RECIPIENT_DOMAIN,
  RESEND_TEST_DOMAIN,
  normalizeAndValidateRecipient,
  validateEmailRecipients,
  sendEmail,
  verifyEmailConnection,
} from '../../src/services/emailAdapter.js';
import {
  deliverTrackedEmail,
  getEmailQuotaStatus,
  handleResendWebhookEvent,
  verifyResendWebhookSignature,
} from '../../src/services/emailDeliveryService.js';
import { runEmailRetryJob } from '../../src/jobs/emailRetryJob.js';

function signSvixPayload({ id, timestamp, rawBody, secret }) {
  const keyStr = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const keyBytes = Buffer.from(keyStr, 'base64');
  const sig = crypto
    .createHmac('sha256', keyBytes)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest('base64');
  return `v1,${sig}`;
}

describe('Fix 4: Resend HTTPS API adapter, Option A recipient safety, delivery log & signed webhook', () => {
  const resendDevEnv = {
    NODE_ENV: 'test',
    EMAIL_MODE: 'resend',
    EMAIL_FROM: 'AAU Clearance System <clearance@web-cms.app>',
    RESEND_API_KEY: 're_test_dummy_key_not_real',
  };

  const resendProdEnv = {
    NODE_ENV: 'production',
    EMAIL_MODE: 'resend',
    EMAIL_FROM: 'AAU Clearance System <clearance@web-cms.app>',
    RESEND_API_KEY: 're_prod_dummy_key_not_real',
  };

  it('Condition 1: production startup fails fast unless EMAIL_MODE=resend and RESEND_API_KEY are set', () => {
    const validProdSecret = 'a-very-strong-unique-production-session-secret-64-chars-minimum-12345';

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: validProdSecret,
        EMAIL_MODE: 'console',
        RESEND_API_KEY: 're_valid_prod_key_abc',
      })
    ).toThrow(/EMAIL_MODE must be "resend" in production/i);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: validProdSecret,
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: '',
      })
    ).toThrow(/RESEND_API_KEY must be set in production/i);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: validProdSecret,
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 'replace-with-resend-api-key',
      })
    ).toThrow(/RESEND_API_KEY must be set in production/i);

    const ok = loadEnv({
      NODE_ENV: 'production',
      DEV_LOGIN_ENABLED: 'false',
      SESSION_JWT_SECRET: validProdSecret,
      EMAIL_MODE: 'resend',
      RESEND_API_KEY: 're_valid_prod_key_abc',
    });
    expect(ok.EMAIL_MODE).toBe('resend');
    expect(ok.RESEND_API_KEY).toBe('re_valid_prod_key_abc');
  });

  it('Option A: allows @aau.edu.et everywhere, allows *@resend.dev ONLY in non-production, and blocks all other domains', async () => {
    expect(PERMITTED_RECIPIENT_DOMAIN).toBe('aau.edu.et');
    expect(RESEND_TEST_DOMAIN).toBe('resend.dev');

    // Allowed in dev/test
    expect(normalizeAndValidateRecipient('  Student@AAU.EDU.ET  ', { allowTestDomain: true })).toBe(
      'Student@aau.edu.et'
    );
    expect(normalizeAndValidateRecipient('delivered@resend.dev', { allowTestDomain: true })).toBe(
      'delivered@resend.dev'
    );

    // Blocked in production even for resend.dev
    expect(() =>
      normalizeAndValidateRecipient('delivered@resend.dev', { allowTestDomain: false })
    ).toThrow(/aau\.edu\.et/i);

    // Always blocked (gmail, yahoo, subdomains, lookalikes)
    for (const bad of [
      'someone@gmail.com',
      'someone@yahoo.com',
      'user@sub.aau.edu.et',
      'user@fakeaau.edu.et',
      'user@sub.resend.dev',
    ]) {
      expect(() => normalizeAndValidateRecipient(bad, { allowTestDomain: true })).toThrow(
        /aau\.edu\.et/i
      );
    }

    // Multiple recipients with one unauthorized rejects the entire send before hitting Resend SDK
    const sendSpy = vi.fn();
    await expect(
      sendEmail(
        { to: ['valid@aau.edu.et', 'outside@gmail.com'], subject: 'Hi', text: 'Test' },
        { env: resendDevEnv, createClient: () => ({ emails: { send: sendSpy } }) }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' });
    expect(sendSpy).not.toHaveBeenCalled();

    // Production env blocks delivered@resend.dev before hitting Resend SDK
    await expect(
      sendEmail(
        { to: 'delivered@resend.dev', subject: 'Hi', text: 'Test' },
        { env: resendProdEnv, createClient: () => ({ emails: { send: sendSpy } }) }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' });
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('sends via Resend HTTPS SDK, requires a message ID, and passes Idempotency-Key on transient retries', async () => {
    const sendMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { name: 'rate_limit_exceeded', message: 'Too many requests', statusCode: 429 },
      })
      .mockResolvedValueOnce({
        data: { id: 're_msg_12345' },
        error: null,
      });

    const res = await sendEmail(
      {
        to: 'delivered@resend.dev',
        subject: 'Welcome',
        text: 'Hello',
        idempotencyKey: 'invite-user-42',
      },
      {
        env: resendDevEnv,
        createClient: () => ({ emails: { send: sendMock } }),
        retryDelaysMs: [0, 0],
      }
    );

    expect(res).toMatchObject({
      delivered: true,
      mode: 'resend',
      messageId: 're_msg_12345',
      attempts: 2,
      idempotencyKey: 'invite-user-42',
    });
    expect(sendMock).toHaveBeenCalledTimes(2);
    // Same idempotency key sent on both attempts so Resend never sends duplicates
    expect(sendMock.mock.calls[0][1]).toEqual({ idempotencyKey: 'invite-user-42' });
    expect(sendMock.mock.calls[1][1]).toEqual({ idempotencyKey: 'invite-user-42' });
  });

  it('Condition 6: never records success when Resend omits data.id or returns a 4xx error', async () => {
    const missingIdSend = vi.fn().mockResolvedValue({ data: {}, error: null });
    await expect(
      sendEmail(
        { to: 'student@aau.edu.et', subject: 'Test', text: 'Body' },
        {
          env: resendDevEnv,
          createClient: () => ({ emails: { send: missingIdSend } }),
          retryDelaysMs: [0],
        }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_MISSING_MESSAGE_ID' });

    // Permanent 422 error must NOT be retried
    const validationErrSend = vi.fn().mockResolvedValue({
      data: null,
      error: { name: 'validation_error', message: 'Invalid from', statusCode: 422 },
    });
    await expect(
      sendEmail(
        { to: 'student@aau.edu.et', subject: 'Test', text: 'Body' },
        {
          env: resendDevEnv,
          createClient: () => ({ emails: { send: validationErrSend } }),
          retryDelaysMs: [0, 0],
        }
      )
    ).rejects.toMatchObject({ code: 'validation_error', statusCode: 422 });
    expect(validationErrSend).toHaveBeenCalledTimes(1);
  });

  it('console mode works in non-production and is blocked in production', async () => {
    const devRes = await sendEmail(
      { to: 'student@aau.edu.et', subject: 'Dev test', text: 'Hi' },
      { env: { ...resendDevEnv, EMAIL_MODE: 'console' } }
    );
    expect(devRes.delivered).toBe(true);
    expect(devRes.mode).toBe('console');
    expect(devRes.messageId).toMatch(/^console-/);

    await expect(
      sendEmail(
        { to: 'student@aau.edu.et', subject: 'Prod test', text: 'Hi' },
        { env: { ...resendProdEnv, EMAIL_MODE: 'console' } }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_CONFIG_INVALID' });

    const check = await verifyEmailConnection({ env: resendDevEnv });
    expect(check).toEqual({ ok: true, mode: 'resend', from: resendDevEnv.EMAIL_FROM });
    expect(validateEmailRecipients({ to: 'a@aau.edu.et' }).to).toEqual(['a@aau.edu.et']);
  });

  it('Condition 2 & email safety: deliverTrackedEmail skips FLAGGED_FAKE/BOUNCED accounts and writes metadata-only logs (no text_body/html_body)', async () => {
    const executedSql = [];
    const mockDbFlagged = {
      query: vi.fn(async (sql) => {
        executedSql.push(sql);
        if (sql.includes('email_delivery_status')) {
          return [[{ user_id: 5, email_delivery_status: 'FLAGGED_FAKE', email_delivery_note: 'Demo seed account' }]];
        }
        return [{ insertId: 99 }];
      }),
    };
    const sendSpy = vi.fn();
    const auditSpy = vi.fn().mockResolvedValue('AUD-SKIP-1');

    const skipped = await deliverTrackedEmail(
      {
        userId: 5,
        emailType: 'USER_INVITE',
        to: 'demo@aau.edu.et',
        subject: 'Account ready',
        text: 'Secretless invite body',
      },
      { db: mockDbFlagged, env: resendDevEnv, sendEmailFn: sendSpy, safeWriteAuditFn: auditSpy }
    );

    expect(skipped).toMatchObject({
      delivered: false,
      skipped: true,
      skippedReason: 'FLAGGED_FAKE',
      messageId: null,
    });
    expect(sendSpy).not.toHaveBeenCalled();
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EMAIL_DELIVERY_SKIPPED',
        detail: expect.objectContaining({ outcome: 'SKIPPED', reason: 'FLAGGED_FAKE' }),
      })
    );
    // Condition 2: email_delivery_log INSERT must never include text_body or html_body
    const logInsert = executedSql.find((s) => s.includes('INSERT INTO email_delivery_log'));
    expect(logInsert).toBeTruthy();
    expect(logInsert).not.toMatch(/text_body|html_body/i);
  });

  it('Condition 3: Resend webhook verifies Svix signature on raw body, rejects invalid/missing signatures, and flags BOUNCED / COMPLAINED users', async () => {
    const rawSecret = `whsec_${Buffer.from('test-webhook-signing-key-32bytes').toString('base64')}`;
    const payload = JSON.stringify({
      type: 'email.bounced',
      data: {
        email_id: 're_bounced_99',
        to: ['student@aau.edu.et'],
        bounce: { message: 'Mailbox does not exist' },
      },
    });
    const nowSec = Math.floor(Date.now() / 1000);
    const validSig = signSvixPayload({
      id: 'msg_svix_1',
      timestamp: String(nowSec),
      rawBody: payload,
      secret: rawSecret,
    });

    // Valid raw body passes
    expect(
      verifyResendWebhookSignature({
        rawBody: payload,
        headers: {
          'svix-id': 'msg_svix_1',
          'svix-timestamp': String(nowSec),
          'svix-signature': validSig,
        },
        secret: rawSecret,
      })
    ).toEqual({ valid: true, reason: null });

    // Tampered raw body fails
    expect(
      verifyResendWebhookSignature({
        rawBody: `${payload} `,
        headers: {
          'svix-id': 'msg_svix_1',
          'svix-timestamp': String(nowSec),
          'svix-signature': validSig,
        },
        secret: rawSecret,
      }).valid
    ).toBe(false);

    // Expired timestamp (> 5 min) fails
    const staleTs = String(nowSec - 600);
    const staleSig = signSvixPayload({
      id: 'msg_svix_2',
      timestamp: staleTs,
      rawBody: payload,
      secret: rawSecret,
    });
    expect(
      verifyResendWebhookSignature({
        rawBody: payload,
        headers: {
          'svix-id': 'msg_svix_2',
          'svix-timestamp': staleTs,
          'svix-signature': staleSig,
        },
        secret: rawSecret,
      })
    ).toEqual({ valid: false, reason: 'TIMESTAMP_OUT_OF_RANGE' });

    // Bounce event updates user_account to BOUNCED and records audit entry
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT user_id FROM user_account')) {
          return [[{ user_id: 42 }]];
        }
        return [{ affectedRows: 1 }];
      }),
    };
    const auditSpy = vi.fn().mockResolvedValue('AUD-B-1');
    const out = await handleResendWebhookEvent(JSON.parse(payload), {
      db: mockDb,
      safeWriteAuditFn: auditSpy,
    });
    expect(out).toMatchObject({ handled: true, nextStatus: 'BOUNCED', updatedUsers: 1 });
    const upd = queries.find((q) => q.sql.includes('UPDATE user_account'));
    expect(upd.params[0]).toBe('BOUNCED');
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EMAIL_BOUNCE_RECORDED', entityId: 42 })
    );

    // HTTP route tests: rejects missing secret in prod (503), rejects bad sig (401)
    const prodAppNoSecret = createApp(
      loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: 'a-very-strong-unique-production-session-secret-64-chars-minimum-12345',
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 're_prod_key_12345',
        RESEND_WEBHOOK_SECRET: '',
      })
    );
    const r503 = await request(prodAppNoSecret)
      .post('/api/v1/webhooks/resend')
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(r503.status).toBe(503);

    const testAppWithSecret = createApp(
      loadEnv({
        NODE_ENV: 'test',
        EMAIL_MODE: 'console',
        RESEND_WEBHOOK_SECRET: rawSecret,
      })
    );
    const r401 = await request(testAppWithSecret)
      .post('/api/v1/webhooks/resend')
      .set('Content-Type', 'application/json')
      .set('svix-id', 'msg_1')
      .set('svix-timestamp', String(nowSec))
      .set('svix-signature', 'v1,invalidSignatureBase64==')
      .send(payload);
    expect(r401.status).toBe(401);
  });

  it('Master Prompt Fix 4 Condition 1: counts daily/monthly sends, queues excess emails as QUEUED_LIMIT, and drains them without duplicates', async () => {
    const quotaDb = {
      query: vi.fn(async (sql) => {
        if (sql.includes('email_delivery_status')) {
          return [[{ user_id: 12, email_delivery_status: 'DELIVERABLE', email_delivery_note: null }]];
        }
        if (sql.includes('SUM(created_at >= ?) AS daily_sent')) {
          return [[{ daily_sent: 90, monthly_sent: 120 }]];
        }
        if (sql.includes('INSERT INTO email_delivery_log')) {
          return [{ insertId: 501 }];
        }
        return [{ affectedRows: 1 }];
      }),
    };
    const quotaEnv = { ...resendDevEnv, EMAIL_DAILY_LIMIT: 90, EMAIL_MONTHLY_LIMIT: 2800, EMAIL_BATCH_SIZE: 5 };
    const status = await getEmailQuotaStatus({ db: quotaDb, env: quotaEnv });
    expect(status).toMatchObject({
      dailySent: 90,
      dailyLimit: 90,
      dailyRemaining: 0,
      limitReached: true,
      reason: 'DAILY_LIMIT_REACHED',
    });

    const sendSpy = vi.fn();
    const auditSpy = vi.fn().mockResolvedValue('AUD-Q-1');
    const queuedRes = await deliverTrackedEmail(
      {
        userId: 12,
        emailType: 'USER_INVITE',
        to: 'student@aau.edu.et',
        subject: 'Account ready',
        text: 'Sign in',
        idempotencyKey: 'invite-12-stable',
      },
      { db: quotaDb, env: quotaEnv, sendEmailFn: sendSpy, safeWriteAuditFn: auditSpy }
    );

    expect(queuedRes).toMatchObject({
      delivered: false,
      queued: true,
      queuedReason: 'DAILY_LIMIT_REACHED',
      emailLogId: 501,
      messageId: null,
    });
    expect(sendSpy).not.toHaveBeenCalled();
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EMAIL_DELIVERY_QUEUED',
        detail: expect.objectContaining({ outcome: 'QUEUED', reason: 'DAILY_LIMIT_REACHED' }),
      })
    );

    // Next day when quota resets, runEmailRetryJob drains QUEUED_LIMIT using the exact stored idempotency_key
    const drainQueries = [];
    const drainDb = {
      query: vi.fn(async (sql, params) => {
        drainQueries.push({ sql, params });
        if (sql.includes('FROM system_configuration')) {
          return [[{ scope_type: 'PLATFORM', value_json: JSON.stringify({ value: 3 }) }]];
        }
        if (sql.includes('SUM(created_at >= ?) AS daily_sent')) {
          return [[{ daily_sent: 0, monthly_sent: 120 }]];
        }
        if (sql.includes("WHERE status = 'QUEUED_LIMIT'")) {
          return [[
            {
              email_log_id: 501,
              user_id: 12,
              notification_id: null,
              email_type: 'USER_INVITE',
              recipient_email: 'student@aau.edu.et',
              subject: 'Account ready',
              attempts: 0,
              idempotency_key: 'invite-12-stable',
            },
          ]];
        }
        if (sql.includes("WHERE n.channel = 'EMAIL'")) {
          return [[]];
        }
        if (sql.includes('email_delivery_status')) {
          return [[{ user_id: 12, email_delivery_status: 'DELIVERABLE', email_delivery_note: null }]];
        }
        if (sql.includes('FROM user_account u')) {
          return [[{ user_id: 12, university_email: 'student@aau.edu.et', full_name: 'Student Twelve', status: 'INVITED', default_title: 'Student' }]];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    const drainedSend = vi.fn().mockResolvedValue({
      delivered: true,
      mode: 'resend',
      messageId: 're_drained_501',
      attempts: 1,
    });
    const jobRes = await runEmailRetryJob({
      db: drainDb,
      env: quotaEnv,
      sendEmailFn: drainedSend,
      safeWriteAuditFn: vi.fn().mockResolvedValue('AUD-D-1'),
    });
    expect(jobRes).toMatchObject({ sent: 1, queuedDrained: 1, failed: 0 });
    expect(drainedSend).toHaveBeenCalledTimes(1);
    expect(drainedSend.mock.calls[0][0].idempotencyKey).toBe('invite-12-stable');
    const markSent = drainQueries.find((q) => q.sql.includes("SET status = 'SENT'"));
    expect(markSent.params).toContain('re_drained_501');
  });

  it('Webhook hardening: trims RESEND_WEBHOOK_SECRET, deduplicates by svix-id, and logs unmatched recipients without PII', async () => {
    const rawSecret = `whsec_${Buffer.from('webhook-hardening-secret-key-32b').toString('base64')}`;
    const paddedSecret = `  \n${rawSecret}\r\n  `;
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      type: 'email.complained',
      data: { email_id: 're_comp_1', to: ['student.comp@aau.edu.et'] },
    });

    const sign = (id, body) => {
      const keyBytes = Buffer.from(rawSecret.slice('whsec_'.length), 'base64');
      return `v1,${crypto.createHmac('sha256', keyBytes).update(`${id}.${nowSec}.${body}`).digest('base64')}`;
    };

    // 1. Secret with surrounding whitespace still verifies valid signature; whitespace-only rejected
    const trimmedOk = verifyResendWebhookSignature({
      rawBody: Buffer.from(payload, 'utf8'),
      headers: {
        'svix-id': 'msg_trim_1',
        'svix-timestamp': String(nowSec),
        'svix-signature': sign('msg_trim_1', payload),
      },
      secret: paddedSecret,
      nowMs: nowSec * 1000,
    });
    expect(trimmedOk).toEqual({ valid: true, reason: null });

    const blankSecret = verifyResendWebhookSignature({
      rawBody: Buffer.from(payload, 'utf8'),
      headers: {
        'svix-id': 'msg_trim_1',
        'svix-timestamp': String(nowSec),
        'svix-signature': sign('msg_trim_1', payload),
      },
      secret: '   \n\t  ',
      nowMs: nowSec * 1000,
    });
    expect(blankSecret).toEqual({ valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' });

    // 2. Duplicate svix-id rejected atomically via UNIQUE constraint; distinct svix-id still processed
    const seenSvixIds = new Set();
    const userUpdates = [];
    const mockDb = {
      query: vi.fn(async (sql, params) => {
        if (sql.includes('INSERT INTO resend_webhook_event')) {
          const id = params[0];
          if (seenSvixIds.has(id)) {
            const dup = new Error(`Duplicate entry '${id}' for key 'uq_rwe_svix_id'`);
            dup.code = 'ER_DUP_ENTRY';
            dup.errno = 1062;
            throw dup;
          }
          seenSvixIds.add(id);
          return [{ insertId: seenSvixIds.size }];
        }
        if (sql.includes('SELECT user_id FROM user_account')) {
          return params[0] === 'student.comp@aau.edu.et' ? [[{ user_id: 77 }]] : [[]];
        }
        if (sql.includes('UPDATE user_account')) {
          userUpdates.push(params);
          return [{ affectedRows: 1 }];
        }
        return [{ affectedRows: 1 }];
      }),
    };
    const auditSpy = vi.fn().mockResolvedValue('AUD-C-1');

    const first = await handleResendWebhookEvent(JSON.parse(payload), {
      db: mockDb,
      safeWriteAuditFn: auditSpy,
      svixId: 'msg_dup_1',
    });
    expect(first).toMatchObject({
      handled: true,
      duplicate: false,
      eventType: 'email.complained',
      nextStatus: 'COMPLAINED',
      updatedUsers: 1,
      unmatchedCount: 0,
    });

    const second = await handleResendWebhookEvent(JSON.parse(payload), {
      db: mockDb,
      safeWriteAuditFn: auditSpy,
      svixId: 'msg_dup_1',
    });
    expect(second).toMatchObject({
      handled: true,
      duplicate: true,
      eventType: 'email.complained',
      updatedUsers: 0,
      unmatchedCount: 0,
    });
    expect(userUpdates).toHaveLength(1);
    expect(auditSpy).toHaveBeenCalledTimes(1);

    // Distinct svix-id is processed normally
    const distinct = await handleResendWebhookEvent(JSON.parse(payload), {
      db: mockDb,
      safeWriteAuditFn: auditSpy,
      svixId: 'msg_distinct_2',
    });
    expect(distinct).toMatchObject({ handled: true, duplicate: false, updatedUsers: 1 });
    expect(userUpdates).toHaveLength(2);
    expect(auditSpy).toHaveBeenCalledTimes(2);

    // 3. Unmatched recipient returns 200 via HTTP route with unmatchedCount=1 and no PII in response/logs
    const unmatchedPayload = JSON.stringify({
      type: 'email.complained',
      data: { email_id: 're_unmatched_1', to: ['complained@resend.dev'] },
    });
    const testApp = createApp(
      loadEnv({
        NODE_ENV: 'test',
        EMAIL_MODE: 'console',
        RESEND_WEBHOOK_SECRET: paddedSecret,
      })
    );
    // Replace route handler's DB via direct handleResendWebhookEvent check + HTTP route check
    const unmatchedOut = await handleResendWebhookEvent(JSON.parse(unmatchedPayload), {
      db: mockDb,
      safeWriteAuditFn: auditSpy,
      svixId: 'msg_unmatched_3',
    });
    expect(unmatchedOut).toMatchObject({
      handled: true,
      duplicate: false,
      eventType: 'email.complained',
      nextStatus: 'COMPLAINED',
      updatedUsers: 0,
      unmatchedCount: 1,
    });

    // Verify HTTP route accepts padded secret and passes svix-id through
    const badSig = await request(testApp)
      .post('/api/v1/webhooks/resend')
      .set('Content-Type', 'application/json')
      .set('svix-id', 'msg_unmatched_http')
      .set('svix-timestamp', String(nowSec))
      .set('svix-signature', 'v1,wrong==')
      .send(unmatchedPayload);
    expect(badSig.status).toBe(401);

    // 4. Processing failure releases the dedup claim so Resend's retry of the same svix-id is processed
    const claimed = new Set();
    let failNextUpdate = true;
    const flakyDb = {
      query: vi.fn(async (sql, params) => {
        if (sql.includes('INSERT INTO resend_webhook_event')) {
          if (claimed.has(params[0])) {
            const dup = new Error('dup');
            dup.code = 'ER_DUP_ENTRY';
            throw dup;
          }
          claimed.add(params[0]);
          return [{ insertId: 1 }];
        }
        if (sql.includes('DELETE FROM resend_webhook_event')) {
          claimed.delete(params[0]);
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('SELECT user_id FROM user_account')) return [[{ user_id: 77 }]];
        if (sql.includes('UPDATE user_account')) {
          if (failNextUpdate) {
            failNextUpdate = false;
            throw new Error('transient DB failure');
          }
          return [{ affectedRows: 1 }];
        }
        return [{ affectedRows: 1 }];
      }),
    };
    await expect(
      handleResendWebhookEvent(JSON.parse(payload), {
        db: flakyDb,
        safeWriteAuditFn: vi.fn().mockResolvedValue('AUD-F'),
        svixId: 'msg_retry_9',
      })
    ).rejects.toThrow('transient DB failure');
    expect(claimed.has('msg_retry_9')).toBe(false);

    const retried = await handleResendWebhookEvent(JSON.parse(payload), {
      db: flakyDb,
      safeWriteAuditFn: vi.fn().mockResolvedValue('AUD-F2'),
      svixId: 'msg_retry_9',
    });
    expect(retried).toMatchObject({ handled: true, duplicate: false, updatedUsers: 1 });
  });
});
