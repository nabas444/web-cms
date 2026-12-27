import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { notifyUser } from '../../src/services/notificationService.js';
import { sendFirstTimeWelcomeEmail } from '../../src/services/welcomeEmailService.js';
import { buildAccountReactivatedEmail } from '../../src/services/welcomeEmailTemplates.js';
import { performGoogleSignIn } from '../../src/modules/auth/service.js';
import { describeAuditEvent } from '../../src/modules/audit/service.js';
import { changeUserStatus, sendAccountReactivatedEmail } from '../../src/modules/admin/usersService.js';

const mockSendEmail = vi.hoisted(() => vi.fn());
const mockWithTransaction = vi.hoisted(() => vi.fn());
const mockWriteAudit = vi.hoisted(() => vi.fn());

vi.mock('../../src/services/emailAdapter.js', async () => {
  const actual = await vi.importActual('../../src/services/emailAdapter.js');
  return {
    ...actual,
    sendEmail: (...args) => mockSendEmail(...args),
  };
});

vi.mock('../../src/db/tx.js', async () => {
  const actual = await vi.importActual('../../src/db/tx.js');
  return {
    ...actual,
    withTransaction: (fn) => mockWithTransaction(fn),
  };
});

vi.mock('../../src/services/auditService.js', async () => {
  const actual = await vi.importActual('../../src/services/auditService.js');
  return {
    ...actual,
    writeAudit: (...args) => mockWriteAudit(...args),
  };
});

describe('Part 3 Layer A: Email Notification Guardrails & Spy Mailer Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ delivered: true, mode: 'console', messageId: '<spy-1>' });
  });

  it('blocks non-@aau.edu.et addresses before any Resend API call', async () => {
    const actualAdapter = await vi.importActual('../../src/services/emailAdapter.js');
    const spyClient = vi.fn();
    await expect(
      actualAdapter.sendEmail(
        { to: 'outside@gmail.com', subject: 'Test', text: 'Hello' },
        {
          env: loadEnv({ EMAIL_MODE: 'resend', RESEND_API_KEY: 're_test_dummy' }),
          createClient: spyClient,
        }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' });
    expect(spyClient).not.toHaveBeenCalled();
  });

  it('skips email when user turned notify_email OFF in notificationService (while keeping IN_APP)', async () => {
    const mockDb = {
      query: vi
        .fn()
        .mockResolvedValueOnce([[{ university_email: 'student@aau.edu.et', notify_in_app: 1, notify_email: 0 }]])
        .mockResolvedValueOnce([{ insertId: 11 }]),
    };

    await notifyUser(
      {
        userId: 50,
        type: 'TASK_RETURNED',
        title: 'Request returned for correction',
        body: 'Please update your library receipt.',
        linkPath: '/student/requests/1',
      },
      { db: mockDb }
    );

    // IN_APP inserted, EMAIL never sent
    expect(mockDb.query).toHaveBeenCalledTimes(2);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('sends email and updates notification row to SENT when notify_email is ON, with zero tokens/secrets in body', async () => {
    const mockDb = {
      query: vi.fn(async (sql) => {
        if (sql.includes('notify_in_app, notify_email')) {
          return [[{ university_email: 'student@aau.edu.et', notify_in_app: 1, notify_email: 1 }]];
        }
        if (sql.includes('email_delivery_status')) {
          return [[{ user_id: 50, email_delivery_status: 'DELIVERABLE', email_delivery_note: null }]];
        }
        if (sql.includes('INSERT INTO notification')) {
          return [{ insertId: 12 }];
        }
        if (sql.includes('INSERT INTO email_delivery_log')) {
          return [{ insertId: 99 }];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    await notifyUser(
      {
        userId: 50,
        type: 'TASK_RETURNED',
        title: 'Request returned for correction',
        body: 'Library requested a receipt upload.',
        linkPath: '/student/requests/1',
      },
      { db: mockDb }
    );

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const sent = mockSendEmail.mock.calls[0][0];
    expect(sent.to).toBe('student@aau.edu.et');
    expect(sent.text).not.toMatch(/bearer|jwt|secret|password|token=/i);
  });

  it('sends welcome email ONCE on first sign-in and NEVER duplicates on repeated sign-ins, with zero secrets in body', async () => {
    const env = loadEnv({ NODE_ENV: 'test', ALLOWED_EMAIL_DOMAIN: 'aau.edu.et', EMAIL_MODE: 'console' });
    let claimed = false;

    const deps = {
      env,
      findUserSessionByEmail: async () => ({
        user: { user_id: 90, university_email: 'new.student@aau.edu.et', full_name: 'New Student', status: 'INVITED' },
        assignments: [{ role_code: ROLE_CODE.STUDENT, college_id: 1, college_name: 'CNCS', status: 'ACTIVE' }],
        student: { student_number: 'UGR/0001/16', college_id: 1, college_name: 'CNCS' },
        unreadNotifications: 0,
      }),
      markSignIn: async () => {
        if (!claimed) {
          claimed = true;
          return { isFirstSignIn: true, welcomeClaimed: true };
        }
        return { isFirstSignIn: false, welcomeClaimed: false };
      },
      getInactivityMinutes: async () => 60,
      resolveRoleTitles: async () => new Map(),
      safeWriteAudit: async () => 'AUD-TEST',
      createUserSession: async () => ({ sessionId: 1 }),
      sendWelcomeEmail: (args, opts) =>
        sendFirstTimeWelcomeEmail(args, { ...opts, sendEmailFn: mockSendEmail, retryDelaysMs: [0] }),
    };

    // 1st sign-in -> sends welcome email once
    const r1 = await performGoogleSignIn('tok1', {
      verifyFn: async () => ({ email: 'new.student@aau.edu.et', sub: 'sub-90', email_verified: true }),
      deps,
    });
    await r1.welcomeEmailPromise;
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const welcomePayload = mockSendEmail.mock.calls[0][0];
    expect(welcomePayload.to).toBe('new.student@aau.edu.et');
    expect(welcomePayload.text).not.toMatch(/re_[A-Za-z0-9_]+|GOCSPX-|eyJ[A-Za-z0-9_-]+|password\s*:/i);
    expect(welcomePayload.html).not.toMatch(/re_[A-Za-z0-9_]+|GOCSPX-|eyJ[A-Za-z0-9_-]+/i);

    // 2nd sign-in -> NO duplicate email
    const r2 = await performGoogleSignIn('tok2', {
      verifyFn: async () => ({ email: 'new.student@aau.edu.et', sub: 'sub-90', email_verified: true }),
      deps,
    });
    expect(r2.welcomeEmailPromise).toBeNull();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it('Option 1: sendFirstTimeWelcomeEmail records EMAIL_DELIVERY_SENT and EMAIL_DELIVERY_FAILED safely in audit_log', async () => {
    const env = loadEnv({ NODE_ENV: 'test', ALLOWED_EMAIL_DOMAIN: 'aau.edu.et', EMAIL_MODE: 'console' });
    const auditCalls = [];
    const safeWriteAuditFn = vi.fn(async (entry) => {
      auditCalls.push(entry);
      return 'AUD-EMAIL-1';
    });

    const user = {
      user_id: 201,
      university_email: 'welcome.audit@aau.edu.et',
      full_name: 'Audit Test Student',
      status: 'ACTIVE',
    };
    const primaryAssignment = { role_code: ROLE_CODE.STUDENT, college_id: 2, college_name: 'CTBE' };

    // Success case
    const ok = await sendFirstTimeWelcomeEmail(
      { user, primaryAssignment },
      { env, sendEmailFn: mockSendEmail, safeWriteAuditFn, retryDelaysMs: [0] }
    );
    expect(ok.sent).toBe(true);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0]).toMatchObject({
      action: 'EMAIL_DELIVERY_SENT',
      entityType: 'USER_ACCOUNT',
      entityId: 201,
      detail: expect.objectContaining({
        outcome: 'SUCCESS',
        emailType: 'FIRST_SIGN_IN_WELCOME',
        roleCode: ROLE_CODE.STUDENT,
        messageId: '<spy-1>',
      }),
    });
    expect(JSON.stringify(auditCalls[0])).not.toContain('welcome.audit@aau.edu.et');

    // Failure case
    const failingSend = vi.fn().mockRejectedValue(Object.assign(new Error('SMTP 550 rejected'), { code: 'EAUTH', responseCode: 550 }));
    const fail = await sendFirstTimeWelcomeEmail(
      { user, primaryAssignment },
      { env, sendEmailFn: failingSend, safeWriteAuditFn, retryDelaysMs: [0] }
    );
    expect(fail.sent).toBe(false);
    expect(auditCalls).toHaveLength(2);
    expect(auditCalls[1]).toMatchObject({
      action: 'EMAIL_DELIVERY_FAILED',
      entityType: 'USER_ACCOUNT',
      entityId: 201,
      detail: expect.objectContaining({
        outcome: 'FAILED',
        emailType: 'FIRST_SIGN_IN_WELCOME',
        errorCode: 'EAUTH',
        statusCode: 550,
      }),
    });
  });

  it('Option 1: buildAccountReactivatedEmail & sendAccountReactivatedEmail contain zero secrets and never throw on SMTP failure', async () => {
    const built = buildAccountReactivatedEmail({
      fullName: 'Nolawi Sintayehu',
      roleLabel: 'Student',
      appBaseUrl: 'https://web-cms.app',
    });
    expect(built.subject).toBe('Your AAU Clearance System Account Has Been Reactivated');
    expect(built.text).toContain('https://web-cms.app/signin');
    expect(built.text).not.toMatch(/re_[A-Za-z0-9_]+|GOCSPX-|eyJ[A-Za-z0-9_-]+|token=/i);
    expect(built.html).toContain('Your Account Access Has Been Restored');
    expect(built.html).not.toMatch(/re_[A-Za-z0-9_]+|GOCSPX-|eyJ[A-Za-z0-9_-]+/i);

    const failRes = await sendAccountReactivatedEmail(
      { to: 'student@aau.edu.et', fullName: 'Nolawi Sintayehu', roleLabel: 'Student' },
      {
        sendEmailFn: vi.fn().mockRejectedValue(Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' })),
        env: loadEnv({
          NODE_ENV: 'test',
          EMAIL_MODE: 'resend',
          RESEND_API_KEY: 're_test_dummy',
          APP_BASE_URL: 'https://web-cms.app',
        }),
      }
    );
    expect(failRes.delivered).toBe(false);
    expect(failRes.errorCode).toBe('ETIMEDOUT');
  });

  it('Option 1: changeUserStatus sends reactivation email on INACTIVE/SUSPENDED -> ACTIVE, skips if already ACTIVE, and never blocks on SMTP error', async () => {
    const adminAuth = { userId: 1, primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN };
    const env = loadEnv({ NODE_ENV: 'test', EMAIL_MODE: 'console', APP_BASE_URL: 'https://web-cms.app' });
    mockWriteAudit.mockResolvedValue('AUD-USER-1');

    const makeConn = (priorStatus) => ({
      query: vi.fn(async (sql) => {
        if (sql.includes('SELECT user_id, status, university_email, full_name')) {
          return [[{ user_id: 77, status: priorStatus, university_email: 'nolawi@aau.edu.et', full_name: 'Nolawi Test' }]];
        }
        if (sql.includes("SELECT assignment_id FROM role_assignment WHERE user_id = ? AND status = 'ACTIVE'")) {
          return [[{ assignment_id: 500 }]];
        }
        if (sql.includes('SELECT r.default_title')) {
          return [[{ default_title: 'Student' }]];
        }
        return [{ affectedRows: 1 }];
      }),
    });

    // 1. INACTIVE -> ACTIVE sends reactivation email + writes EMAIL_DELIVERY_SENT
    mockWithTransaction.mockImplementationOnce(async (fn) => fn(makeConn('INACTIVE')));
    const auditLog1 = vi.fn().mockResolvedValue('AUD-E1');
    const r1 = await changeUserStatus(
      adminAuth,
      77,
      { status: 'ACTIVE', reason: 'Confirmed student enrollment' },
      { sendEmailFn: mockSendEmail, safeWriteAuditFn: auditLog1, env }
    );
    expect(r1).toMatchObject({
      userId: 77,
      status: 'ACTIVE',
      reactivationEmailSent: true,
      emailDelivery: expect.objectContaining({ delivered: true, messageId: '<spy-1>' }),
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0]).toMatchObject({
      to: 'nolawi@aau.edu.et',
      subject: 'Your AAU Clearance System Account Has Been Reactivated',
    });
    expect(auditLog1).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 1,
        action: 'EMAIL_DELIVERY_SENT',
        entityType: 'USER_ACCOUNT',
        entityId: 77,
        detail: expect.objectContaining({ outcome: 'SUCCESS', emailType: 'ACCOUNT_REACTIVATED' }),
      })
    );

    // 2. ACTIVE -> ACTIVE does NOT send duplicate reactivation email
    mockSendEmail.mockClear();
    mockWithTransaction.mockImplementationOnce(async (fn) => fn(makeConn('ACTIVE')));
    const auditLog2 = vi.fn().mockResolvedValue('AUD-E2');
    const r2 = await changeUserStatus(
      adminAuth,
      77,
      { status: 'ACTIVE' },
      { sendEmailFn: mockSendEmail, safeWriteAuditFn: auditLog2, env }
    );
    expect(r2).toEqual({ userId: 77, status: 'ACTIVE' });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(auditLog2).not.toHaveBeenCalled();

    // 3. SUSPENDED -> ACTIVE when SMTP fails: status change STILL succeeds + logs EMAIL_DELIVERY_FAILED
    mockWithTransaction.mockImplementationOnce(async (fn) => fn(makeConn('SUSPENDED')));
    const auditLog3 = vi.fn().mockResolvedValue('AUD-E3');
    const failingSmtp = vi.fn().mockRejectedValue(Object.assign(new Error('Conn refused'), { code: 'ECONNREFUSED' }));
    const r3 = await changeUserStatus(
      adminAuth,
      77,
      { status: 'ACTIVE' },
      { sendEmailFn: failingSmtp, safeWriteAuditFn: auditLog3, env }
    );
    expect(r3).toMatchObject({
      userId: 77,
      status: 'ACTIVE',
      reactivationEmailSent: false,
      emailDelivery: expect.objectContaining({ delivered: false, errorCode: 'ECONNREFUSED' }),
    });
    expect(auditLog3).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 1,
        action: 'EMAIL_DELIVERY_FAILED',
        entityType: 'USER_ACCOUNT',
        entityId: 77,
        detail: expect.objectContaining({ outcome: 'FAILED', emailType: 'ACCOUNT_REACTIVATED', errorCode: 'ECONNREFUSED' }),
      })
    );
  });

  it('Option 1: audit EVENT_CATALOG maps EMAIL_DELIVERY_SENT and EMAIL_DELIVERY_FAILED cleanly', () => {
    expect(describeAuditEvent('EMAIL_DELIVERY_SENT', { outcome: 'SUCCESS' })).toMatchObject({
      label: 'Email notification sent',
      tone: 'success',
      outcome: 'SUCCESS',
    });
    expect(describeAuditEvent('EMAIL_DELIVERY_FAILED', { outcome: 'FAILED' })).toMatchObject({
      label: 'Email delivery failed',
      tone: 'danger',
      outcome: 'FAILED',
    });
  });
});
