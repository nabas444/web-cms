import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createApp } from '../../src/app.js';

const mockDb = vi.hoisted(() => ({
  query: vi.fn(),
}));

const mockConn = vi.hoisted(() => ({
  query: vi.fn(),
  beginTransaction: vi.fn().mockResolvedValue(undefined),
  commit: vi.fn().mockResolvedValue(undefined),
  rollback: vi.fn().mockResolvedValue(undefined),
  release: vi.fn(),
}));

const mockAudit = vi.hoisted(() => vi.fn().mockResolvedValue('AUD-TEST-001'));

vi.mock('../../src/db/pool.js', () => ({
  getPool: () => ({
    query: (...args) => mockDb.query(...args),
    getConnection: async () => mockConn,
  }),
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

const SYSTEM_ADMIN_AUTH = {
  userId: 1,
  primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
  roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
  primaryAssignment: { college_id: null, role_code: ROLE_CODE.SYSTEM_ADMIN },
  assignments: [],
};

const COLLEGE_ADMIN_AUTH = {
  userId: 2,
  primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
  roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
  primaryAssignment: { college_id: 1, role_code: ROLE_CODE.COLLEGE_ADMIN },
  assignments: [],
};

describe('System Admin Academic Structure Module (Part 1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAudit.mockResolvedValue('AUD-TEST-001');
  });

  it('rejects College Admin calling any /api/v1/admin/academic-structure or admin write endpoint with 403', async () => {
    const app = makeAppWithAuth(COLLEGE_ADMIN_AUTH);

    expect((await request(app).get('/api/v1/admin/academic-structure/overview')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/colleges')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/departments')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/programs')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/modalities')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/tree')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/academic-structure/export?tab=colleges')).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/departments')
          .set('X-Requested-With', 'aau-clearance')
          .send({ collegeId: 1, name: 'Test Dept' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/academic-structure/bulk-status')
          .set('X-Requested-With', 'aau-clearance')
          .send({ entityType: 'college', ids: [1], status: 'INACTIVE', reason: 'test' })
      ).status
    ).toBe(403);
  });

  it('prevents duplicate department creation within the same college with 409', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    mockConn.query
      .mockResolvedValueOnce([[{ college_id: 1 }]]) // college exists
      .mockResolvedValueOnce([[{ department_id: 10 }]]); // duplicate found

    const res = await request(app)
      .post('/api/v1/admin/departments')
      .set('X-Requested-With', 'aau-clearance')
      .send({ collegeId: 1, name: 'Computer Science' });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already exists/i);
    expect(mockConn.rollback).toHaveBeenCalled();
  });

  it('prevents duplicate program creation with same college, name, level, and modality (409)', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    mockConn.query
      .mockResolvedValueOnce([[{ college_id: 1 }]]) // college exists
      .mockResolvedValueOnce([[{ program_id: 55 }]]); // duplicate program found

    const res = await request(app)
      .post('/api/v1/admin/programs')
      .set('X-Requested-With', 'aau-clearance')
      .send({
        collegeId: 1,
        name: 'BSc in Computer Science',
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
      });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already exists/i);
  });

  it('requires confirmRecode=true when changing a college code, and logs COLLEGE_RECODED when confirmed', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    // Attempt without confirmRecode -> 422
    mockConn.query.mockResolvedValueOnce([
      [{ college_id: 1, code: 'CNCS', name_en: 'CNCS', campus: 'Arat Kilo', unit_type: 'COLLEGE', status: 'ACTIVE' }],
    ]);

    const rejected = await request(app)
      .patch('/api/v1/admin/colleges/1')
      .set('X-Requested-With', 'aau-clearance')
      .send({ code: 'CNCS2', confirmRecode: false });

    expect(rejected.status).toBe(422);
    expect(rejected.body.error.message).toMatch(/confirm/i);

    // Attempt with confirmRecode: true -> 200 and COLLEGE_RECODED audited
    mockConn.query
      .mockResolvedValueOnce([
        [{ college_id: 1, code: 'CNCS', name_en: 'CNCS', campus: 'Arat Kilo', unit_type: 'COLLEGE', status: 'ACTIVE' }],
      ])
      .mockResolvedValueOnce([[]]) // duplicate code check passes
      .mockResolvedValueOnce([[]]) // duplicate name check passes
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // UPDATE college

    const ok = await request(app)
      .patch('/api/v1/admin/colleges/1')
      .set('X-Requested-With', 'aau-clearance')
      .send({ code: 'CNCS2', confirmRecode: true, reason: 'Official senate rename' });

    expect(ok.status).toBe(200);
    expect(ok.body.code).toBe('CNCS2');
    expect(ok.body.recoded).toBe(true);
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COLLEGE_RECODED',
        entityType: 'COLLEGE',
        entityId: 1,
      }),
      expect.anything()
    );
  });

  it('requires a reason (>= 3 chars) to deactivate and records linkedCounts in audit log', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    // Missing reason -> 422
    const bad = await request(app)
      .post('/api/v1/admin/colleges/1/status')
      .set('X-Requested-With', 'aau-clearance')
      .send({ status: 'INACTIVE', reason: 'no' });

    expect(bad.status).toBe(422);

    // Valid reason -> 200 + linkedCounts audited
    mockConn.query
      .mockResolvedValueOnce([[{ college_id: 1, code: 'CNCS', name_en: 'CNCS', status: 'ACTIVE' }]])
      .mockResolvedValueOnce([[{ students: 40, programs: 12, offices: 3 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const ok = await request(app)
      .post('/api/v1/admin/colleges/1/status')
      .set('X-Requested-With', 'aau-clearance')
      .send({ status: 'INACTIVE', reason: 'Merged into new academic unit' });

    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('INACTIVE');
    expect(ok.body.linkedCounts).toEqual({
      students: 40,
      programs: 12,
      offices: 3,
    });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'COLLEGE_DEACTIVATED',
        entityType: 'COLLEGE',
        entityId: 1,
        detail: expect.objectContaining({
          reason: 'Merged into new academic unit',
          linkedCounts: { students: 40, programs: 12, offices: 3 },
        }),
      }),
      expect.anything()
    );
  });

  it('enforces bulk status batch limit (> 100 rejected) and mandatory reason on bulk deactivate', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    const tooManyIds = Array.from({ length: 101 }, (_, i) => i + 1);
    const overLimit = await request(app)
      .post('/api/v1/admin/academic-structure/bulk-status')
      .set('X-Requested-With', 'aau-clearance')
      .send({ entityType: 'program', ids: tooManyIds, status: 'INACTIVE', reason: 'Bulk retire' });

    expect(overLimit.status).toBe(422);

    const noReason = await request(app)
      .post('/api/v1/admin/academic-structure/bulk-status')
      .set('X-Requested-With', 'aau-clearance')
      .send({ entityType: 'program', ids: [1, 2], status: 'INACTIVE' });

    expect(noReason.status).toBe(422);
  });

  it('audits CSV exports and omits all personal data (no emails or student IDs)', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    mockDb.query.mockResolvedValueOnce([
      [
        {
          code: 'CNCS',
          name_en: 'College of Natural and Computational Sciences',
          unit_type: 'COLLEGE',
          campus: 'Arat Kilo',
          status: 'ACTIVE',
          department_count: 8,
          program_count: 25,
          student_count: 10,
          office_count: 4,
        },
      ],
    ]);

    const res = await request(app).get('/api/v1/admin/academic-structure/export?tab=colleges');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/i);
    expect(res.text).toContain('Code,College / Unit,Type,Campus,Departments,Programs,Students,Active Offices,Status');
    expect(res.text).toContain('CNCS');
    expect(res.text).not.toMatch(/@aau\.edu\.et/i);
    expect(res.text).not.toMatch(/UGR\//i);
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACADEMIC_STRUCTURE_EXPORTED',
        entityType: 'ACADEMIC_STRUCTURE',
      }),
      expect.anything()
    );
  });

  it('returns read-only controlled modalities with BR-021 clearance form mappings', async () => {
    const app = makeAppWithAuth(SYSTEM_ADMIN_AUTH);

    mockDb.query
      .mockResolvedValueOnce([
        [
          { type_code: 'UNDERGRADUATE', name_en: 'Undergraduate Clearance', official_form_no: 'CWR/01/2015', suggest_level: 'UNDERGRADUATE', suggest_modality: 'REGULAR' },
          { type_code: 'EVENING', name_en: 'Evening Clearance', official_form_no: 'CWR/02/2015', suggest_level: 'UNDERGRADUATE', suggest_modality: 'EVENING' },
          { type_code: 'LOST_ID', name_en: 'Lost Student ID', official_form_no: null, suggest_level: null, suggest_modality: null },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { modality: 'REGULAR', cnt: 100, active_cnt: 98 },
          { modality: 'EVENING', cnt: 20, active_cnt: 20 },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { modality: 'REGULAR', cnt: 14 },
          { modality: 'EVENING', cnt: 3 },
        ],
      ])
      .mockResolvedValueOnce([[]]); // ref_delivery_modality check -> empty

    const res = await request(app).get('/api/v1/admin/academic-structure/modalities');

    expect(res.status).toBe(200);
    expect(res.body.workflowModalities).toHaveLength(2);
    expect(res.body.workflowModalities[0]).toMatchObject({
      code: 'REGULAR',
      readOnly: true,
      programCount: 98,
      studentCount: 14,
    });
    expect(res.body.workflowModalities[0].mappedForms.map((f) => f.typeCode)).toContain('UNDERGRADUATE');
    expect(res.body.workflowModalities[1].mappedForms.map((f) => f.typeCode)).toContain('EVENING');
  });
});
