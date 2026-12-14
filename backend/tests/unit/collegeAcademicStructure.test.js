import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createApp } from '../../src/app.js';

const mockDb = vi.hoisted(() => ({
  query: vi.fn(),
}));

const mockAudit = vi.hoisted(() => vi.fn().mockResolvedValue('AUD-CA-001'));

vi.mock('../../src/db/pool.js', () => ({
  getPool: () => mockDb,
}));

vi.mock('../../src/services/auditService.js', () => ({
  writeAudit: (...args) => mockAudit(...args),
}));

function makeAppWithAuth(authUser) {
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
  const sessionMiddleware = (req, _res, next) => {
    req.auth = authUser;
    next();
  };
  return createApp(env, { sessionMiddleware });
}

const COLLEGE_1_ADMIN = {
  userId: 2,
  primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
  roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
  primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
  assignments: [],
};

describe('College Admin Academic Structure Module (Part 2 — Read-Only & Scoped)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAudit.mockResolvedValue('AUD-CA-001');
  });

  it('returns 404 when a College Admin requests another college, department, or program', async () => {
    const app = makeAppWithAuth(COLLEGE_1_ADMIN);

    // 1. Another college (collegeId = 2 vs assigned collegeId = 1) -> 404 without DB leak
    const otherCol = await request(app).get('/api/v1/college/academic-structure/college/2');
    expect(otherCol.status).toBe(404);
    expect(otherCol.body.error.code).toBe('NOT_FOUND');

    // 2. Department belonging to collegeId = 2 -> 404
    mockDb.query.mockResolvedValueOnce([
      [{ department_id: 50, college_id: 2, name_en: 'Other Dept', status: 'ACTIVE', college_code: 'CSS', college_name: 'CSS', campus: '6 Kilo' }],
    ]);
    const otherDept = await request(app).get('/api/v1/college/academic-structure/department/50');
    expect(otherDept.status).toBe(404);
    expect(otherDept.body.error.code).toBe('NOT_FOUND');

    // 3. Program belonging to collegeId = 2 -> 404
    mockDb.query.mockResolvedValueOnce([
      [{ program_id: 88, college_id: 2, department_id: 50, name_en: 'Other Prog', level: 'UNDERGRADUATE', modality: 'REGULAR', status: 'ACTIVE', college_code: 'CSS', college_name: 'CSS', campus: '6 Kilo' }],
    ]);
    const otherProg = await request(app).get('/api/v1/college/academic-structure/program/88');
    expect(otherProg.status).toBe(404);
    expect(otherProg.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects College Admin calling any /api/v1/admin/academic-structure endpoint with 403', async () => {
    const app = makeAppWithAuth(COLLEGE_1_ADMIN);

    expect((await request(app).get('/api/v1/admin/academic-structure/overview')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/colleges')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/college/1')).status).toBe(403);
  });

  it('exposes GET endpoints only — write verbs against /api/v1/college/academic-structure are rejected (404)', async () => {
    const app = makeAppWithAuth(COLLEGE_1_ADMIN);

    expect(
      (
        await request(app)
          .post('/api/v1/college/academic-structure/departments')
          .set('X-Requested-With', 'aau-clearance')
          .send({ name: 'Unauthorized Dept' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .patch('/api/v1/college/academic-structure/department/10')
          .set('X-Requested-With', 'aau-clearance')
          .send({ name: 'Rename' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .delete('/api/v1/college/academic-structure/program/10')
          .set('X-Requested-With', 'aau-clearance')
      ).status
    ).toBe(404);
  });

  it('always overrides any spoofed collegeId query param with the authenticated college scope', async () => {
    const app = makeAppWithAuth(COLLEGE_1_ADMIN);

    mockDb.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            department_id: 10,
            college_id: 1,
            college_code: 'CNCS',
            college_name: 'CNCS',
            name_en: 'Computer Science',
            status: 'ACTIVE',
            officer_names: 'Meron Alemu',
            program_count: 4,
            student_count: 6,
            office_count: 1,
          },
        ],
      ]);

    const res = await request(app).get('/api/v1/college/academic-structure/departments?collegeId=999');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].collegeId).toBe(1);
    // Confirm the SQL query bound college_id = 1 (NOT 999)
    expect(mockDb.query.mock.calls[0][1]).toContain(1);
    expect(mockDb.query.mock.calls[0][1]).not.toContain(999);
  });

  it('audits college-scoped CSV exports and omits all personal data', async () => {
    const app = makeAppWithAuth(COLLEGE_1_ADMIN);

    mockDb.query.mockResolvedValueOnce([
      [
        {
          college_code: 'CNCS',
          college_name: 'College of Natural and Computational Sciences',
          name_en: 'Computer Science',
          program_count: 4,
          student_count: 6,
          office_count: 1,
          status: 'ACTIVE',
        },
      ],
    ]);

    const res = await request(app).get('/api/v1/college/academic-structure/export?tab=departments');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/i);
    expect(res.text).toContain('Computer Science');
    expect(res.text).not.toMatch(/@aau\.edu\.et/i);
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COLLEGE_ACADEMIC_STRUCTURE_EXPORTED',
        entityType: 'ACADEMIC_STRUCTURE',
        collegeId: 1,
      }),
      expect.anything()
    );
  });
});
