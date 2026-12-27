import { describe, expect, it, vi } from 'vitest';
import { ROLE_CODE, OFFICE_ROLES } from '../../src/config/constants.js';
import { loadEnv } from '../../src/config/env.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { markSignIn } from '../../src/modules/auth/repo.js';
import { performGoogleSignIn } from '../../src/modules/auth/service.js';
import {
  ROLE_WELCOME_PROFILES,
  buildRoleWelcomeEmail,
} from '../../src/services/welcomeEmailTemplates.js';
import { sendFirstTimeWelcomeEmail } from '../../src/services/welcomeEmailService.js';

const TEST_ENV = loadEnv({
  NODE_ENV: 'test',
  APP_BASE_URL: 'https://web-cms.app',
  GOOGLE_CLIENT_ID: '153640968208-test.apps.googleusercontent.com',
  ALLOWED_EMAIL_DOMAIN: 'aau.edu.et',
  EMAIL_MODE: 'console',
});

/**
 * In-memory atomic row-store mimicking MySQL InnoDB's conditional UPDATE
 * (`WHERE user_id = ? AND last_sign_in_at IS NULL AND welcome_email_sent_at IS NULL`)
 * so concurrent Promise.all sign-ins exercise the real markSignIn SQL path.
 */
function createAtomicUserDb(initialUsers) {
  const rows = new Map(initialUsers.map((u) => [u.user_id, { ...u }]));

  return {
    rows,
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('AND last_sign_in_at IS NULL AND welcome_email_sent_at IS NULL')) {
        const userId = params.length === 2 ? params[1] : params[0];
        const googleSubject = params.length === 2 ? params[0] : null;
        const row = rows.get(userId);
        if (!row || row.last_sign_in_at !== null || row.welcome_email_sent_at !== null) {
          return [{ affectedRows: 0 }];
        }
        if (googleSubject && !row.google_subject) {
          row.google_subject = googleSubject;
        }
        if (row.status === 'INVITED') {
          row.status = 'ACTIVE';
        }
        const now = new Date();
        row.last_sign_in_at = now;
        row.welcome_email_sent_at = now;
        return [{ affectedRows: 1 }];
      }

      if (normalized.startsWith('UPDATE user_account')) {
        const userId = params[params.length - 1];
        const row = rows.get(userId);
        if (!row) return [{ affectedRows: 0 }];
        if (params.length === 2 && !row.google_subject) {
          row.google_subject = params[0];
        }
        if (row.status === 'INVITED') {
          row.status = 'ACTIVE';
        }
        row.last_sign_in_at = new Date();
        return [{ affectedRows: 1 }];
      }

      throw new Error(`Unexpected SQL in mock DB: ${normalized}`);
    },
  };
}

function makeRecord({
  userId = 101,
  email,
  fullName,
  status = 'INVITED',
  googleSubject = null,
  lastSignInAt = null,
  welcomeEmailSentAt = null,
  roleCode,
  defaultTitle,
  scopeType = 'COLLEGE',
  collegeId = 1,
  collegeCode = 'CNCS',
  collegeName = 'College of Natural and Computational Sciences',
  collegeCampus = '4 Kilo',
  officeId = null,
  officeTitle = null,
  officeTypeCode = null,
  officeDepartmentName = null,
  student = null,
}) {
  return {
    user: {
      user_id: userId,
      university_email: email,
      full_name: fullName,
      language: 'en',
      status,
      photo_file_id: null,
      google_subject: googleSubject,
      last_sign_in_at: lastSignInAt,
      welcome_email_sent_at: welcomeEmailSentAt,
    },
    assignments: roleCode
      ? [
          {
            assignment_id: 1000 + userId,
            role_code: roleCode,
            default_title: defaultTitle,
            scope_type: scopeType,
            college_id: collegeId,
            college_code: collegeCode,
            college_name: collegeName,
            college_campus: collegeCampus,
            office_id: officeId,
            office_title: officeTitle,
            office_scope_type: officeId ? (collegeId ? 'COLLEGE' : 'CROSS_COLLEGE') : null,
            office_type_code: officeTypeCode,
            office_department_name: officeDepartmentName,
            valid_from: '2026-01-01',
            valid_until: null,
            status: 'ACTIVE',
          },
        ]
      : [],
    student:
      student !== null
        ? student
        : roleCode === ROLE_CODE.STUDENT
          ? {
              student_number: `UGR/${String(userId).padStart(4, '0')}/16`,
              college_id: collegeId,
              college_name: collegeName,
              program_id: 1,
              program_name: 'Computer Science',
            }
          : null,
    unreadNotifications: 0,
  };
}

describe('Role-Based First-Time Welcome Emails', () => {
  it('defines a distinct, valid AAU-branded template for every canonical role in ROLE_CODE', () => {
    const allRoles = Object.values(ROLE_CODE);
    const seenSubjects = new Set();

    for (const roleCode of allRoles) {
      expect(ROLE_WELCOME_PROFILES[roleCode]).toBeDefined();
      const rendered = buildRoleWelcomeEmail({
        roleCode,
        fullName: 'Test <User> & Co',
        roleTitle: roleCode,
        appBaseUrl: 'https://web-cms.app',
      });

      expect(rendered.subject.length).toBeGreaterThan(15);
      expect(seenSubjects.has(rendered.subject)).toBe(false);
      seenSubjects.add(rendered.subject);

      // HTML escaping & responsive structure
      expect(rendered.html).toContain('Test &lt;User&gt; &amp; Co');
      expect(rendered.html).not.toContain('Test <User>');
      expect(rendered.html).toContain('max-width:600px');
      expect(rendered.html).toContain('Addis Ababa University');
      expect(rendered.text).toContain('Hello Test <User> & Co,');
      expect(rendered.dashboardUrl).toMatch(/^https:\/\/web-cms\.app\//);
    }
  });

  it('sends personalized Student welcome email on first sign-in without officer/admin claims', async () => {
    const record = makeRecord({
      userId: 10,
      email: 'abebe.ugr-1234-16@aau.edu.et',
      fullName: 'Abebe Kebede',
      roleCode: ROLE_CODE.STUDENT,
      defaultTitle: 'Student',
      student: {
        student_number: 'UGR/1234/16',
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
        is_foreign: 0,
        sponsorship_status: 'GOVERNMENT_SPONSORED',
        academic_status: 'ACTIVE',
        college_id: 1,
        college_code: 'CNCS',
        college_name: 'College of Natural and Computational Sciences',
        college_campus: '4 Kilo',
        department_name: 'Computer Science',
        program_name: 'BSc in Computer Science',
      },
    });

    const db = createAtomicUserDb([record.user]);
    const sentMessages = [];

    const result = await performGoogleSignIn('fake-id-token', {
      verifyFn: async () => ({
        email: record.user.university_email,
        sub: 'google-sub-student-10',
        aud: TEST_ENV.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        email_verified: true,
      }),
      deps: {
        env: TEST_ENV,
        findUserSessionByEmail: async () => record,
        markSignIn: (uid, opts) => markSignIn(uid, opts, db),
        getInactivityMinutes: async () => 30,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null,
        sendWelcomeEmail: (payload, opts) =>
          sendFirstTimeWelcomeEmail(payload, {
            ...opts,
            retryDelaysMs: [],
            safeWriteAuditFn: async () => null,
            sendEmailFn: async (msg) => {
              sentMessages.push(msg);
              return { delivered: true, mode: 'smtp', messageId: '<msg-student-1>' };
            },
          }),
      },
    });

    await result.welcomeEmailPromise;

    expect(result.sessionUser.primaryRoleCode).toBe(ROLE_CODE.STUDENT);
    expect(sentMessages).toHaveLength(1);
    const msg = sentMessages[0];
    expect(msg.to).toBe('abebe.ugr-1234-16@aau.edu.et');
    expect(msg.subject).toMatch(/Student Access Ready/i);
    expect(msg.html).toContain('Abebe Kebede');
    expect(msg.html).toContain('UGR/1234/16');
    expect(msg.html).toContain('College of Natural and Computational Sciences');
    expect(msg.html).toContain('Computer Science');
    expect(msg.html).toContain('https://web-cms.app/student');
    expect(msg.text).toMatch(/submit clearance requests/i);
    expect(msg.text).toMatch(/QR-verified completion PDF/i);
    // Must not leak admin or officer capabilities
    expect(msg.text).not.toMatch(/System Administrator|user management|global audit log/i);
  });

  it('sends role-specific Clearance Officer welcome emails (Department, Library, Campus Police, Registrar, etc.)', async () => {
    for (let i = 0; i < OFFICE_ROLES.length; i += 1) {
      const roleCode = OFFICE_ROLES[i];
      const record = makeRecord({
        userId: 200 + i,
        email: `officer.${i}@aau.edu.et`,
        fullName: `Officer ${i}`,
        roleCode,
        defaultTitle: roleCode,
        scopeType: 'OFFICE',
        officeId: 50 + i,
        officeTitle: `Office ${i}`,
        officeDepartmentName: roleCode === ROLE_CODE.DEPARTMENT_OFFICER ? 'Physics' : null,
      });

      const db = createAtomicUserDb([record.user]);
      const sentMessages = [];

      const res = await performGoogleSignIn('fake-id-token', {
        verifyFn: async () => ({
          email: record.user.university_email,
          sub: `google-sub-officer-${i}`,
          aud: TEST_ENV.GOOGLE_CLIENT_ID,
          iss: 'https://accounts.google.com',
          email_verified: true,
        }),
        deps: {
          env: TEST_ENV,
          findUserSessionByEmail: async () => record,
          markSignIn: (uid, opts) => markSignIn(uid, opts, db),
          getInactivityMinutes: async () => 30,
          resolveRoleTitles: async () => new Map(),
          createUserSession: async () => ({ sessionId: 1 }),
          safeWriteAudit: async () => null,
          sendWelcomeEmail: (payload, opts) =>
            sendFirstTimeWelcomeEmail(payload, {
              ...opts,
              retryDelaysMs: [],
              sendEmailFn: async (msg) => {
                sentMessages.push(msg);
                return { delivered: true, mode: 'smtp', messageId: `<msg-off-${i}>` };
              },
            }),
        },
      });

      await res.welcomeEmailPromise;
      expect(sentMessages).toHaveLength(1);
      expect(sentMessages[0].html).toContain(`Officer ${i}`);
      expect(sentMessages[0].html).toContain(`Office ${i}`);
      expect(sentMessages[0].html).toContain('https://web-cms.app/office');

      if (roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER) {
        expect(sentMessages[0].text).toMatch(/Woreda Police payment evidence/i);
        expect(sentMessages[0].text).toMatch(/access log/i);
      }
      if (roleCode === ROLE_CODE.REGISTRAR_OFFICER) {
        expect(sentMessages[0].text).toMatch(/final Registrar stage/i);
        expect(sentMessages[0].text).toMatch(/QR-verified completion PDF/i);
      }
      if (roleCode === ROLE_CODE.DEPARTMENT_OFFICER) {
        expect(sentMessages[0].html).toContain('Physics');
      }
    }
  });

  it('sends College Administrator welcome email scoped to their college and respecting BR-007', async () => {
    const record = makeRecord({
      userId: 301,
      email: 'college.admin@aau.edu.et',
      fullName: 'Dr. Meron Tadesse',
      roleCode: ROLE_CODE.COLLEGE_ADMIN,
      defaultTitle: 'College Administrator',
      scopeType: 'COLLEGE',
      collegeId: 2,
      collegeCode: 'AAiT',
      collegeName: 'Addis Ababa Institute of Technology',
      collegeCampus: '5 Kilo',
    });

    const db = createAtomicUserDb([record.user]);
    const sentMessages = [];

    const res = await performGoogleSignIn('fake-id-token', {
      verifyFn: async () => ({
        email: record.user.university_email,
        sub: 'google-sub-cadmin-301',
        aud: TEST_ENV.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        email_verified: true,
      }),
      deps: {
        env: TEST_ENV,
        findUserSessionByEmail: async () => record,
        markSignIn: (uid, opts) => markSignIn(uid, opts, db),
        getInactivityMinutes: async () => 30,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null,
        sendWelcomeEmail: (payload, opts) =>
          sendFirstTimeWelcomeEmail(payload, {
            ...opts,
            retryDelaysMs: [],
            safeWriteAuditFn: async () => null,
            sendEmailFn: async (msg) => {
              sentMessages.push(msg);
              return { delivered: true, mode: 'smtp', messageId: '<msg-ca-1>' };
            },
          }),
      },
    });

    await res.welcomeEmailPromise;
    expect(sentMessages).toHaveLength(1);
    const msg = sentMessages[0];
    expect(msg.subject).toMatch(/College Administrator Access/i);
    expect(msg.html).toContain('Dr. Meron Tadesse');
    expect(msg.html).toContain('Addis Ababa Institute of Technology');
    expect(msg.html).toContain('5 Kilo');
    expect(msg.html).toContain('https://web-cms.app/college');
    expect(msg.text).toMatch(/College People/i);
    expect(msg.text).toMatch(/exclusively with assigned approving officers/i);
    expect(msg.text).not.toMatch(/global audit log|AI Clearance Assistant knowledge/i);
  });

  it('sends System Administrator welcome email covering governance, user management, and monitoring', async () => {
    const record = makeRecord({
      userId: 401,
      email: 'sysadmin@aau.edu.et',
      fullName: 'Natnael Abebe',
      roleCode: ROLE_CODE.SYSTEM_ADMIN,
      defaultTitle: 'System Administrator',
      scopeType: 'GLOBAL',
      collegeId: null,
      collegeCode: null,
      collegeName: null,
      collegeCampus: null,
    });

    const db = createAtomicUserDb([record.user]);
    const sentMessages = [];

    const res = await performGoogleSignIn('fake-id-token', {
      verifyFn: async () => ({
        email: record.user.university_email,
        sub: 'google-sub-sysadmin-401',
        aud: TEST_ENV.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        email_verified: true,
      }),
      deps: {
        env: TEST_ENV,
        findUserSessionByEmail: async () => record,
        markSignIn: (uid, opts) => markSignIn(uid, opts, db),
        getInactivityMinutes: async () => 30,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null,
        sendWelcomeEmail: (payload, opts) =>
          sendFirstTimeWelcomeEmail(payload, {
            ...opts,
            retryDelaysMs: [],
            safeWriteAuditFn: async () => null,
            sendEmailFn: async (msg) => {
              sentMessages.push(msg);
              return { delivered: true, mode: 'smtp', messageId: '<msg-sa-1>' };
            },
          }),
      },
    });

    await res.welcomeEmailPromise;
    expect(sentMessages).toHaveLength(1);
    const msg = sentMessages[0];
    expect(msg.subject).toMatch(/System Administrator Access/i);
    expect(msg.html).toContain('Natnael Abebe');
    expect(msg.html).toContain('https://web-cms.app/admin');
    // Should not render missing fields like College or Student ID
    expect(msg.html).not.toContain('Student ID');
    expect(msg.text).toMatch(/roles and permissions/i);
    expect(msg.text).toMatch(/global audit log/i);
    expect(msg.text).toMatch(/AI Clearance Assistant knowledge/i);
  });

  it('does NOT send retroactive welcome emails to existing accounts and backfills during migration', async () => {
    const executedSql = [];
    const migrationDb = {
      async query(sql) {
        executedSql.push(sql.replace(/\s+/g, ' ').trim());
        if (sql.includes("COLUMN_NAME = 'status'")) {
          return [[{ colType: "enum('INVITED','ACTIVE','SUSPENDED','INACTIVE')" }]];
        }
        if (sql.includes("COLUMN_NAME = 'dataset'")) {
          return [[{ colType: "enum('COLLEGES','PROGRAMS','DEPARTMENTS','STUDENTS','USERS')" }]];
        }
        if (sql.includes("COLUMN_NAME = 'welcome_email_sent_at'")) {
          return [[]]; // Column does not exist yet
        }
        return [{ affectedRows: 5 }];
      },
    };

    await runIdempotentMigrations(migrationDb, { includeReferenceSchema: false });
    expect(executedSql.some((s) => s.includes('ADD COLUMN welcome_email_sent_at'))).toBe(true);
    expect(
      executedSql.some(
        (s) =>
          s.includes('UPDATE user_account') &&
          s.includes('SET welcome_email_sent_at = COALESCE(last_sign_in_at, created_at)')
      )
    ).toBe(true);

    // Now sign in as a pre-existing account with welcome_email_sent_at already backfilled
    const existingRecord = makeRecord({
      userId: 501,
      email: 'existing.student@aau.edu.et',
      fullName: 'Existing Student',
      status: 'ACTIVE',
      lastSignInAt: new Date('2026-02-01T10:00:00Z'),
      welcomeEmailSentAt: new Date('2026-02-01T10:00:00Z'),
      roleCode: ROLE_CODE.STUDENT,
      defaultTitle: 'Student',
    });

    const db = createAtomicUserDb([existingRecord.user]);
    const sendSpy = vi.fn();

    const res = await performGoogleSignIn('fake-id-token', {
      verifyFn: async () => ({
        email: existingRecord.user.university_email,
        sub: 'google-sub-existing-501',
        aud: TEST_ENV.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        email_verified: true,
      }),
      deps: {
        env: TEST_ENV,
        findUserSessionByEmail: async () => existingRecord,
        markSignIn: (uid, opts) => markSignIn(uid, opts, db),
        getInactivityMinutes: async () => 30,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null,
        sendWelcomeEmail: sendSpy,
      },
    });

    expect(res.welcomeEmailPromise).toBeNull();
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('never sends another welcome email on subsequent logins', async () => {
    const record = makeRecord({
      userId: 601,
      email: 'repeat.user@aau.edu.et',
      fullName: 'Repeat User',
      roleCode: ROLE_CODE.LIBRARY_OFFICER,
      defaultTitle: 'Library Officer',
      scopeType: 'OFFICE',
      officeId: 12,
      officeTitle: 'Kennedy Library',
    });

    const db = createAtomicUserDb([record.user]);
    const sendEmailFn = vi.fn().mockResolvedValue({ delivered: true, mode: 'smtp', messageId: '<m1>' });

    const signInOnce = () =>
      performGoogleSignIn('fake-id-token', {
        verifyFn: async () => ({
          email: record.user.university_email,
          sub: 'google-sub-601',
          aud: TEST_ENV.GOOGLE_CLIENT_ID,
          iss: 'https://accounts.google.com',
          email_verified: true,
        }),
        deps: {
          env: TEST_ENV,
          findUserSessionByEmail: async () => ({ ...record, user: { ...db.rows.get(601) } }),
          markSignIn: (uid, opts) => markSignIn(uid, opts, db),
          getInactivityMinutes: async () => 30,
          resolveRoleTitles: async () => new Map(),
          createUserSession: async () => ({ sessionId: 1 }),
          safeWriteAudit: async () => null,
          sendWelcomeEmail: (payload, opts) =>
            sendFirstTimeWelcomeEmail(payload, { ...opts, retryDelaysMs: [], sendEmailFn }),
        },
      });

    const first = await signInOnce();
    await first.welcomeEmailPromise;
    const second = await signInOnce();
    const third = await signInOnce();

    expect(second.welcomeEmailPromise).toBeNull();
    expect(third.welcomeEmailPromise).toBeNull();
    expect(sendEmailFn).toHaveBeenCalledTimes(1);
    expect(db.rows.get(601).welcome_email_sent_at).toBeInstanceOf(Date);
  });

  it('does not block or fail login when SMTP fails, and retries transient failures safely', async () => {
    const record = makeRecord({
      userId: 701,
      email: 'smtp.fail@aau.edu.et',
      fullName: 'Resilient User',
      roleCode: ROLE_CODE.FINANCE_OFFICER,
      defaultTitle: 'Finance Officer',
      scopeType: 'OFFICE',
      officeId: 14,
      officeTitle: 'Financial Services',
    });

    // Case A: Permanent failure across all retries — login STILL succeeds
    const dbA = createAtomicUserDb([record.user]);
    const alwaysFail = vi.fn().mockRejectedValue(Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }));

    const resA = await performGoogleSignIn('fake-id-token', {
      verifyFn: async () => ({
        email: record.user.university_email,
        sub: 'google-sub-701',
        aud: TEST_ENV.GOOGLE_CLIENT_ID,
        iss: 'https://accounts.google.com',
        email_verified: true,
      }),
      deps: {
        env: TEST_ENV,
        findUserSessionByEmail: async () => record,
        markSignIn: (uid, opts) => markSignIn(uid, opts, dbA),
        getInactivityMinutes: async () => 30,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null,
        sendWelcomeEmail: (payload, opts) =>
          sendFirstTimeWelcomeEmail(payload, {
            ...opts,
            retryDelaysMs: [0, 0],
            safeWriteAuditFn: async () => null,
            sendEmailFn: alwaysFail,
          }),
      },
    });

    expect(resA.token).toBeTruthy();
    expect(resA.sessionUser.email).toBe('smtp.fail@aau.edu.et');
    const outcomeA = await resA.welcomeEmailPromise;
    expect(outcomeA.sent).toBe(false);
    expect(alwaysFail).toHaveBeenCalledTimes(3); // 1 initial + 2 retries

    // Case B: Transient failure on attempt 1, succeeds on retry attempt 2
    const transientThenOk = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('429 Rate limit'), { statusCode: 429 }))
      .mockResolvedValueOnce({ delivered: true, mode: 'resend', messageId: 're_retry_ok' });

    const outcomeB = await sendFirstTimeWelcomeEmail(
      { user: record.user, primaryAssignment: record.assignments[0] },
      { env: TEST_ENV, retryDelaysMs: [0, 0], safeWriteAuditFn: async () => null, sendEmailFn: transientThenOk }
    );
    expect(outcomeB.sent).toBe(true);
    expect(outcomeB.attempts).toBe(2);
    expect(transientThenOk).toHaveBeenCalledTimes(2);

    // Case C: Domain rejection is permanent and does NOT retry
    const domainReject = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('Blocked'), { code: 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' })
      );
    const outcomeC = await sendFirstTimeWelcomeEmail(
      { user: record.user, primaryAssignment: record.assignments[0] },
      { env: TEST_ENV, retryDelaysMs: [0, 0], safeWriteAuditFn: async () => null, sendEmailFn: domainReject }
    );
    expect(outcomeC.sent).toBe(false);
    expect(outcomeC.attempts).toBe(1);
    expect(domainReject).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate welcome emails under concurrent first-time authentication requests', async () => {
    const record = makeRecord({
      userId: 801,
      email: 'concurrent.student@aau.edu.et',
      fullName: 'Concurrent Student',
      roleCode: ROLE_CODE.STUDENT,
      defaultTitle: 'Student',
    });

    const db = createAtomicUserDb([record.user]);
    const sendEmailFn = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return { delivered: true, mode: 'smtp', messageId: '<concurrent-once>' };
    });

    const runSignIn = () =>
      performGoogleSignIn('fake-id-token', {
        verifyFn: async () => ({
          email: record.user.university_email,
          sub: 'google-sub-801',
          aud: TEST_ENV.GOOGLE_CLIENT_ID,
          iss: 'https://accounts.google.com',
          email_verified: true,
        }),
        deps: {
          env: TEST_ENV,
          findUserSessionByEmail: async () => ({ ...record, user: { ...db.rows.get(801) } }),
          markSignIn: (uid, opts) => markSignIn(uid, opts, db),
          getInactivityMinutes: async () => 30,
          resolveRoleTitles: async () => new Map(),
          createUserSession: async () => ({ sessionId: 1 }),
          safeWriteAudit: async () => null,
          sendWelcomeEmail: (payload, opts) =>
            sendFirstTimeWelcomeEmail(payload, { ...opts, retryDelaysMs: [], sendEmailFn }),
        },
      });

    // Fire 5 simultaneous first-time sign-in requests
    const results = await Promise.all([runSignIn(), runSignIn(), runSignIn(), runSignIn(), runSignIn()]);
    await Promise.all(results.map((r) => r.welcomeEmailPromise).filter(Boolean));

    expect(results).toHaveLength(5);
    for (const r of results) {
      expect(r.token).toBeTruthy();
    }
    expect(results.filter((r) => r.welcomeEmailPromise !== null)).toHaveLength(1);
    expect(sendEmailFn).toHaveBeenCalledTimes(1);
  });

  it('never sends welcome emails to suspended, inactive, or unassigned accounts', async () => {
    const sendSpy = vi.fn();

    for (const badCase of [
      makeRecord({
        userId: 901,
        email: 'suspended@aau.edu.et',
        fullName: 'Suspended User',
        status: 'SUSPENDED',
        roleCode: ROLE_CODE.STUDENT,
        defaultTitle: 'Student',
      }),
      makeRecord({
        userId: 902,
        email: 'inactive@aau.edu.et',
        fullName: 'Inactive User',
        status: 'INACTIVE',
        roleCode: ROLE_CODE.STUDENT,
        defaultTitle: 'Student',
      }),
      makeRecord({
        userId: 903,
        email: 'norole@aau.edu.et',
        fullName: 'No Role User',
        status: 'INVITED',
        roleCode: null,
        defaultTitle: null,
      }),
    ]) {
      const db = createAtomicUserDb([badCase.user]);
      await expect(
        performGoogleSignIn('fake-id-token', {
          verifyFn: async () => ({
            email: badCase.user.university_email,
            sub: `google-sub-${badCase.user.user_id}`,
            aud: TEST_ENV.GOOGLE_CLIENT_ID,
            iss: 'https://accounts.google.com',
            email_verified: true,
          }),
          deps: {
            env: TEST_ENV,
            findUserSessionByEmail: async () => badCase,
            markSignIn: (uid, opts) => markSignIn(uid, opts, db),
            sendWelcomeEmail: sendSpy,
          },
        })
      ).rejects.toThrow();
    }

    expect(sendSpy).not.toHaveBeenCalled();
  });
});
