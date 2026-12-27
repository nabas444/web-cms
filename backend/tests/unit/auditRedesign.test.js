import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createApp } from '../../src/app.js';
import {
  extractEmailDomain,
  maskIpAddress,
  parseBrowserOs,
  recordFailedSignInAudit,
  resetAuditRateLimiters,
  safeWriteAudit,
} from '../../src/services/auditService.js';
import {
  resetViewedAuditSessions,
  sanitizeAuditDetail,
} from '../../src/modules/audit/service.js';
import { performGoogleSignIn } from '../../src/modules/auth/service.js';

const mockDb = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../../src/db/pool.js', () => ({
  getPool: () => mockDb,
}));

function makeAppWithAuth(authUser) {
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
  const sessionMiddleware = (req, _res, next) => {
    req.auth = authUser;
    next();
  };
  return createApp(env, { sessionMiddleware });
}

const STUDENT_AUTH = {
  userId: 101,
  primaryRoleCode: ROLE_CODE.STUDENT,
  roleCodes: [ROLE_CODE.STUDENT],
  primaryAssignment: { college_id: 1, role_code: ROLE_CODE.STUDENT },
  assignments: [],
  expiresAt: '2026-12-14T15:00:00Z',
};

const OFFICER_AUTH = {
  userId: 201,
  primaryRoleCode: ROLE_CODE.LIBRARY_OFFICER,
  roleCodes: [ROLE_CODE.LIBRARY_OFFICER],
  primaryAssignment: { college_id: 1, office_id: 5, role_code: ROLE_CODE.LIBRARY_OFFICER },
  assignments: [],
  expiresAt: '2026-12-14T15:00:00Z',
};

const COLLEGE_ADMIN_AUTH = {
  userId: 301,
  primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
  roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
  primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
  assignments: [],
  expiresAt: '2026-12-14T15:00:00Z',
};

const SYSTEM_ADMIN_AUTH = {
  userId: 1,
  primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
  roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
  primaryAssignment: { college_id: null, role_code: ROLE_CODE.SYSTEM_ADMIN },
  assignments: [],
  expiresAt: '2026-12-14T15:00:00Z',
};

describe('Part 2: Audit Log Redesign — Privacy, Scoping, Auth Recording, Role Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAuditRateLimiters();
    resetViewedAuditSessions();
  });

  it('masks IPv4 last octet, IPv6 to /64, parses Browser+OS without raw UA, and extracts domain only', () => {
    expect(maskIpAddress('196.188.45.217')).toBe('196.188.45.0');
    expect(maskIpAddress('::ffff:10.0.14.99')).toBe('10.0.14.0');
    expect(maskIpAddress('2001:0db8:abcd:0012:ffff:1111:2222:3333')).toBe('2001:db8:abcd:12::/64');
    expect(maskIpAddress('::1')).toBe('0:0:0:0::/64');
    expect(maskIpAddress('')).toBeNull();

    expect(
      parseBrowserOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36')
    ).toBe('Chrome on Windows');
    expect(
      parseBrowserOs('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')
    ).toBe('Safari on iOS');
    expect(extractEmailDomain('stranger@Gmail.COM')).toBe('gmail.com');
  });

  it('prevents user A from viewing user B events via any query parameter (userId, actorId, user_id, actor_id)', async () => {
    const app = makeAppWithAuth(STUDENT_AUTH);

    expect((await request(app).get('/api/v1/me/activity?userId=201')).status).toBe(403);
    expect((await request(app).get('/api/v1/me/activity?actorId=201')).status).toBe(403);
    expect((await request(app).get('/api/v1/me/activity?user_id=1')).status).toBe(403);
    expect((await request(app).get('/api/v1/me/activity?actor_id=1')).status).toBe(403);
    expect((await request(app).get('/api/v1/me/activity/export')).status).toBe(403); // Student CSV blocked
  });

  it('strips maskedIp from My Activity responses (browserSummary only) and enforces SQL actor_id = session user', async () => {
    const app = makeAppWithAuth(OFFICER_AUTH);

    mockDb.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            audit_id: 42,
            audit_ref: 'AUD-2026-000042',
            occurred_at: '2026-12-14T08:00:00Z',
            action: 'AUTH_SIGN_IN',
            entity_type: 'AUTH_SESSION',
            request_id: null,
            reference_no: null,
            detail: JSON.stringify({
              outcome: 'SUCCESS',
              browserSummary: 'Chrome on Windows',
              maskedIp: '196.188.45.0',
            }),
          },
        ],
      ]);

    const res = await request(app).get('/api/v1/me/activity');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].label).toBe('Signed in');
    expect(res.body.items[0].browserSummary).toBe('Chrome on Windows');
    expect(res.body.items[0].maskedIp).toBeUndefined();
    expect(mockDb.query.mock.calls[0][1]).toContain(201);
  });

  it('collapses repeated failed sign-ins from the same source and stores domain only (never full email) for non-users', async () => {
    mockDb.query
      .mockResolvedValueOnce([{ insertId: 11 }])
      .mockResolvedValueOnce([{ insertId: 1 }]);

    const first = await recordFailedSignInAudit(
      {
        actorId: null,
        email: 'outsider.person@gmail.com',
        reasonCode: 'DOMAIN_NOT_ALLOWED',
        ipAddress: '196.188.10.55',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0',
      },
      { db: mockDb }
    );
    expect(first.written).toBe(true);
    expect(first.collapsed).toBe(false);

    const insertedDetail = JSON.parse(mockDb.query.mock.calls[1][1][9]);
    expect(insertedDetail.emailDomain).toBe('gmail.com');
    expect(insertedDetail.maskedIp).toBe('196.188.10.0');
    expect(insertedDetail.browserSummary).toBe('Chrome on Windows');
    expect(JSON.stringify(insertedDetail)).not.toContain('outsider.person');

    // Second identical failure within 60s -> collapsed without extra DB insert
    const second = await recordFailedSignInAudit(
      {
        actorId: null,
        email: 'outsider.person@gmail.com',
        reasonCode: 'DOMAIN_NOT_ALLOWED',
        ipAddress: '196.188.10.55',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0',
      },
      { db: mockDb }
    );
    expect(second.written).toBe(false);
    expect(second.collapsed).toBe(true);
    expect(mockDb.query).toHaveBeenCalledTimes(2);
  });

  it('never blocks or breaks sign-in when audit_log write fails', async () => {
    const failingDb = {
      query: vi.fn().mockRejectedValue(new Error('DB lock timeout')),
    };
    const res = await safeWriteAudit(
      { actorId: 5, action: 'AUTH_SIGN_IN', entityType: 'AUTH_SESSION' },
      { db: failingDb }
    );
    expect(res).toBeNull();

    // Full Google sign-in still succeeds even if audit fails internally
    const env = loadEnv({ NODE_ENV: 'test', ALLOWED_EMAIL_DOMAIN: 'aau.edu.et' });
    const signInResult = await performGoogleSignIn('fake-token', {
      verifyFn: async () => ({
        email: 'student@aau.edu.et',
        sub: 'google-sub-1',
        email_verified: true,
        name: 'Abebe',
      }),
      requestMeta: { ipAddress: '196.188.1.9', userAgent: 'Chrome/131 Windows' },
      deps: {
        env,
        findUserSessionByEmail: async () => ({
          user: { user_id: 55, university_email: 'student@aau.edu.et', full_name: 'Abebe', status: 'ACTIVE' },
          assignments: [{ role_code: ROLE_CODE.STUDENT, college_id: 1, status: 'ACTIVE' }],
          student: { student_number: 'UGR/0074/16', college_id: 1, program_id: 1 },
          unreadNotifications: 0,
        }),
        markSignIn: async () => ({ isFirstSignIn: false, welcomeClaimed: false }),
        getInactivityMinutes: async () => 60,
        resolveRoleTitles: async () => new Map(),
        createUserSession: async () => ({ sessionId: 1 }),
        safeWriteAudit: async () => null, // simulated non-blocking failure
      },
    });
    expect(signInResult.token).toBeTruthy();
    expect(signInResult.sessionUser.email).toBe('student@aau.edu.et');
  });

  it('enforces strict role isolation on /admin/audit* and /college/audit', async () => {
    for (const auth of [STUDENT_AUTH, OFFICER_AUTH, COLLEGE_ADMIN_AUTH]) {
      const app = makeAppWithAuth(auth);
      expect((await request(app).get('/api/v1/admin/audit')).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/audit/overview')).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/audit/export')).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/audit/1')).status).toBe(403);
    }

    for (const auth of [STUDENT_AUTH, OFFICER_AUTH]) {
      const app = makeAppWithAuth(auth);
      expect((await request(app).get('/api/v1/college/audit')).status).toBe(403);
    }
  });

  it('logs GLOBAL_AUDIT_VIEWED once per session on first overview load and logs GLOBAL_AUDIT_EXPORTED on every export', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    // 1st overview load -> writes GLOBAL_AUDIT_VIEWED (2 queries) + agg (1) + series (1)
    mockDb.query
      .mockResolvedValueOnce([{ insertId: 2 }])
      .mockResolvedValueOnce([{ insertId: 2 }])
      .mockResolvedValueOnce([[{ sign_ins_today: 4, failed_sign_ins_today: 1, active_users_today: 3, changes_today: 5, total_events: 100 }]])
      .mockResolvedValueOnce([[]]);

    const firstOverview = await request(app).get('/api/v1/admin/audit/overview');
    expect(firstOverview.status).toBe(200);
    expect(firstOverview.body.retentionNotice).toMatch(/Permanent append-only ledger/i);

    // 2nd overview load in SAME session -> does NOT write GLOBAL_AUDIT_VIEWED again (only agg + series)
    mockDb.query
      .mockResolvedValueOnce([[{ sign_ins_today: 4, failed_sign_ins_today: 1, active_users_today: 3, changes_today: 5, total_events: 100 }]])
      .mockResolvedValueOnce([[]]);
    const secondOverview = await request(app).get('/api/v1/admin/audit/overview');
    expect(secondOverview.status).toBe(200);
    expect(mockDb.query).toHaveBeenCalledTimes(6);

    // Export -> ALWAYS writes GLOBAL_AUDIT_EXPORTED
    mockDb.query
      .mockResolvedValueOnce([[]]) // export SELECT
      .mockResolvedValueOnce([{ insertId: 3 }]) // audit_counter seq
      .mockResolvedValueOnce([{ insertId: 3 }]); // INSERT GLOBAL_AUDIT_EXPORTED
    const expRes = await request(app).get('/api/v1/admin/audit/export?tab=global');
    expect(expRes.status).toBe(200);
    expect(expRes.headers['content-type']).toMatch(/text\/csv/i);
    expect(mockDb.query.mock.calls[8][1]).toContain('GLOBAL_AUDIT_EXPORTED');
  });

  it('redacts any sensitive keys (passwords, tokens, secrets, google_subject) in detail payloads', () => {
    const cleaned = sanitizeAuditDetail({
      reason: 'Reviewed',
      passwordHash: 'secret1',
      google_subject: 'sub-999',
      nested: { sessionToken: 'tok-abc', safeField: 'visible' },
    });
    expect(cleaned).toEqual({
      reason: 'Reviewed',
      nested: { safeField: 'visible' },
    });
  });
});
