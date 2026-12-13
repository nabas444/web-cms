import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createApp } from '../../src/app.js';
import { createSessionMiddleware } from '../../src/middleware/session.js';
import { signSessionToken } from '../../src/services/sessionService.js';
import { assertCollegeScopeMatch } from '../../src/modules/college/peopleService.js';
import { validateMappedUserRows } from '../../src/modules/admin/userImportService.js';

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

describe('College People Isolation, Role Guards, Suspended Sessions & Idempotent Import', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects cross-college query param on /api/v1/college/people with 403', async () => {
    expect(() => assertCollegeScopeMatch(1, 2)).toThrowError(/Cross-college access is not allowed/i);
    expect(() => assertCollegeScopeMatch(1, 1)).not.toThrow();

    const app = makeAppWithAuth({
      userId: 2,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
      primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
      assignments: [],
    });

    const res = await request(app).get('/api/v1/college/people?collegeId=2');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects cross-college user lookup and System Admin lookup on /api/v1/college/people/:userId with 403', async () => {
    const app = makeAppWithAuth({
      userId: 2,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
      primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
      assignments: [],
    });

    // Case 1: Target user exists in College 2 (not College 1)
    mockDb.query
      .mockResolvedValueOnce([
        [{ user_id: 99, full_name: 'CSS Student', university_email: 'hana@aau.edu.et', status: 'ACTIVE' }],
      ])
      .mockResolvedValueOnce([[]]) // not System Admin
      .mockResolvedValueOnce([[]]) // not student in College 1
      .mockResolvedValueOnce([[]]); // not staff in College 1

    const crossRes = await request(app).get('/api/v1/college/people/99');
    expect(crossRes.status).toBe(403);
    expect(crossRes.body.error.message).toMatch(/does not belong to your college/i);

    // Case 2: Target user is a System Admin
    mockDb.query
      .mockResolvedValueOnce([
        [{ user_id: 1, full_name: 'Sys Admin', university_email: 'fikadu@aau.edu.et', status: 'ACTIVE' }],
      ])
      .mockResolvedValueOnce([[{ is_sa: 1 }]]); // IS System Admin

    const saRes = await request(app).get('/api/v1/college/people/1');
    expect(saRes.status).toBe(403);
    expect(saRes.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects College Admin calling any /api/v1/admin/users endpoint with 403', async () => {
    const app = makeAppWithAuth({
      userId: 2,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
      primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
      assignments: [],
    });

    expect((await request(app).get('/api/v1/admin/users')).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users').send({ fullName: 'Test' })).status).toBe(403);
    expect(
      (await request(app).post('/api/v1/admin/users/bulk').send({ action: 'SUSPEND', userIds: [5] })).status
    ).toBe(403);
    expect((await request(app).get('/api/v1/admin/users/export')).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users/import/inspect')).status).toBe(403);
  });

  it('blocks a SUSPENDED user on their existing session next request with 403 ACCOUNT_SUSPENDED and clears cookie', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const { token } = signSessionToken({ userId: 77, roleCode: ROLE_CODE.STUDENT }, { env });
    const sessionMw = createSessionMiddleware({
      env,
      loadSessionById: vi.fn().mockResolvedValue({
        user: {
          user_id: 77,
          university_email: 'suspended.student@aau.edu.et',
          full_name: 'Suspended Student',
          status: 'SUSPENDED',
        },
        assignments: [{ role_code: ROLE_CODE.STUDENT, status: 'ACTIVE' }],
        student: null,
        unreadNotifications: 0,
      }),
    });
    const app = createApp(env, { sessionMiddleware: sessionMw });

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${token}`]);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    const setCookie = (res.headers['set-cookie'] || []).join(';');
    expect(setCookie).toContain(`${env.SESSION_COOKIE_NAME}=;`);
  });

  it('guarantees idempotent re-import: second run on already-imported rows marks 0 new creates and skips safely', () => {
    const lookups = {
      colleges: [{ collegeId: 1, code: 'CNCS', name: 'CNCS', campus: 'Arat Kilo' }],
      programs: [
        {
          programId: 10,
          collegeId: 1,
          departmentId: 100,
          name: 'Information Science',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
        },
      ],
      offices: [],
    };
    const rawRows = [
      {
        role: 'STUDENT',
        full_name: 'Idempotent Demo Student',
        email: 'idempotent.demo@aau.edu.et',
        student_id: 'UGR/7700/16',
        college_code: 'CNCS',
        program: 'Information Science',
      },
    ];
    const mapping = {
      role: 'role',
      fullName: 'full_name',
      email: 'email',
      studentNumber: 'student_id',
      collegeCode: 'college_code',
      program: 'program',
    };

    // Run 1: email does not exist yet -> VALID & new
    const run1 = validateMappedUserRows({
      rawRows,
      mapping,
      lookups,
      existingByEmail: new Map(),
      existingStudentNumbers: new Map(),
      actorUserId: 1,
    });
    expect(run1.summary.validCount).toBe(1);
    expect(run1.rows[0].exists).toBe(false);
    expect(run1.rows[0].state).toBe('VALID');

    // Run 2: same file after commit -> email already exists -> WARNING & exists=true (SKIP mode creates 0 duplicates)
    const existingByEmail = new Map([
      ['idempotent.demo@aau.edu.et', { userId: 501, status: 'INVITED', isSystemAdmin: false }],
    ]);
    const existingStudentNumbers = new Map([['UGR/7700/16', 'idempotent.demo@aau.edu.et']]);

    const run2 = validateMappedUserRows({
      rawRows,
      mapping,
      lookups,
      existingByEmail,
      existingStudentNumbers,
      actorUserId: 1,
    });
    expect(run2.rows[0].exists).toBe(true);
    expect(run2.rows[0].state).toBe('WARNING');
    expect(run2.rows[0].errors).toHaveLength(0);
    expect(run2.rows[0].warnings[0]).toMatch(/already exists/i);
  });
});
