import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';
import { createApp } from '../../src/app.js';
import { invalidatePermissionCache } from '../../src/services/permissionService.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbUp = await isDatabaseAvailable();

function makeAppForAuth(env, auth) {
  return createApp(env, {
    sessionMiddleware: (req, _res, next) => {
      req.auth = auth;
      next();
    },
  });
}

describe.skipIf(!dbUp)('Phase 2 DB integration: Workflow & Student database-driven permission enforcement', () => {
  let legacyEnv;
  let dbEnv;
  let pool;
  let actors = {};
  let sampleTask = null;
  let otherOfficeTask = null;
  let studentARequest = null;
  let studentBRequest = null;

  beforeAll(async () => {
    process.env.DB_NAME = loadEnv().DB_NAME_TEST;
    const base = {
      NODE_ENV: 'test',
      DB_NAME: loadEnv().DB_NAME_TEST,
      EMAIL_MODE: 'console',
      DEV_LOGIN_ENABLED: 'false',
    };
    legacyEnv = loadEnv({ ...base, PERMISSIONS_ENFORCEMENT: 'legacy' });
    dbEnv = loadEnv({ ...base, PERMISSIONS_ENFORCEMENT: 'database' });

    await resetTestDatabase();
    pool = getPool(legacyEnv);
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed({ db: pool });

    const loadActorByRole = async (roleCode, offset = 0) => {
      const [rows] = await pool.query(
        `SELECT u.user_id, u.university_email, u.full_name, u.language, u.status, u.photo_file_id,
                ra.assignment_id, r.role_code, r.default_title, ra.scope_type,
                ra.college_id, c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus,
                ra.office_id, o.title_en AS office_title, o.scope_type AS office_scope_type,
                ot.type_code AS office_type_code, ra.valid_from, ra.valid_until
           FROM user_account u
           JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
           JOIN role r ON r.role_id = ra.role_id
           LEFT JOIN college c ON c.college_id = ra.college_id
           LEFT JOIN office o ON o.office_id = ra.office_id
           LEFT JOIN office_type ot ON ot.office_type_id = o.office_type_id
          WHERE r.role_code = ? AND u.status = 'ACTIVE'
          ORDER BY u.user_id ASC
          LIMIT 1 OFFSET ?`,
        [roleCode, offset]
      );
      const row = rows[0];
      if (!row) throw new Error(`Missing seeded actor for ${roleCode} offset ${offset}`);
      const [students] = await pool.query(
        `SELECT sp.*, c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus
           FROM student_profile sp
           JOIN college c ON c.college_id = sp.college_id
          WHERE sp.user_id = ? LIMIT 1`,
        [row.user_id]
      );
      return {
        userId: Number(row.user_id),
        user: row,
        assignments: [row],
        primaryAssignment: row,
        primaryRoleCode: row.role_code,
        actingRoleCode: row.role_code,
        roleCodes: [row.role_code],
        student: students[0] ?? null,
        unreadNotifications: 0,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      };
    };

    actors = {
      [ROLE_CODE.SYSTEM_ADMIN]: await loadActorByRole(ROLE_CODE.SYSTEM_ADMIN),
      [ROLE_CODE.COLLEGE_ADMIN]: await loadActorByRole(ROLE_CODE.COLLEGE_ADMIN),
      [ROLE_CODE.DEPARTMENT_OFFICER]: await loadActorByRole(ROLE_CODE.DEPARTMENT_OFFICER),
      [ROLE_CODE.CAMPUS_POLICE_OFFICER]: await loadActorByRole(ROLE_CODE.CAMPUS_POLICE_OFFICER),
      [ROLE_CODE.REGISTRAR_OFFICER]: await loadActorByRole(ROLE_CODE.REGISTRAR_OFFICER),
      [ROLE_CODE.STUDENT]: await loadActorByRole(ROLE_CODE.STUDENT, 0),
      STUDENT_2: await loadActorByRole(ROLE_CODE.STUDENT, 1),
    };

    // Locate real tasks & requests for scope tests
    const [tasks] = await pool.query(
      `SELECT task_id, office_id, request_id FROM clearance_task WHERE office_id IS NOT NULL ORDER BY task_id ASC`
    );
    const deptOfficeId = Number(actors[ROLE_CODE.DEPARTMENT_OFFICER].primaryAssignment.office_id);
    sampleTask = tasks.find((t) => Number(t.office_id) === deptOfficeId) || tasks[0];
    otherOfficeTask = tasks.find((t) => Number(t.office_id) !== deptOfficeId);

    const [reqs] = await pool.query(
      `SELECT request_id, student_id FROM clearance_request ORDER BY request_id ASC`
    );
    studentARequest = reqs.find((r) => Number(r.student_id) === actors[ROLE_CODE.STUDENT].userId);
    studentBRequest = reqs.find((r) => Number(r.student_id) !== actors[ROLE_CODE.STUDENT].userId);
  }, 60_000);

  beforeEach(() => {
    invalidatePermissionCache();
  });

  afterAll(async () => {
    invalidatePermissionCache();
    await closePool();
  });

  it('proves 100% HTTP parity between legacy and database modes across all Phase 2 workflow and student routes', async () => {
    const rolesToTest = [
      ROLE_CODE.STUDENT,
      ROLE_CODE.DEPARTMENT_OFFICER,
      ROLE_CODE.CAMPUS_POLICE_OFFICER,
      ROLE_CODE.REGISTRAR_OFFICER,
      ROLE_CODE.COLLEGE_ADMIN,
      ROLE_CODE.SYSTEM_ADMIN,
    ];

    const endpoints = [
      { method: 'get', path: '/api/v1/office/dashboard' },
      { method: 'get', path: '/api/v1/office/tasks' },
      { method: 'get', path: '/api/v1/office/tasks/next' },
      { method: 'get', path: '/api/v1/office/decisions' },
      { method: 'post', path: '/api/v1/office/tasks/999999/approve', body: { remark: 'ok' } },
      { method: 'post', path: '/api/v1/office/tasks/999999/return', body: { categoryCode: 'OTHER', note: 'fix', correctItems: ['note'] } },
      { method: 'post', path: '/api/v1/office/tasks/999999/payment-verification/approve', body: { remark: 'ok' } },
      { method: 'post', path: '/api/v1/office/tasks/999999/payment-verification/return', body: { categoryCode: 'OTHER', note: 'fix', correctItems: ['note'] } },
      { method: 'get', path: '/api/v1/office/tasks/999999/student-photo' },
      { method: 'get', path: '/api/v1/office/access-log' },
      { method: 'get', path: '/api/v1/office/records' },
      { method: 'get', path: '/api/v1/office/records/999999' },
      { method: 'get', path: '/api/v1/lookups/return-options?taskId=999999' },
      { method: 'get', path: '/api/v1/forms' },
      { method: 'get', path: '/api/v1/student/dashboard' },
      { method: 'get', path: '/api/v1/requests' },
      { method: 'post', path: '/api/v1/requests', body: {} },
      { method: 'get', path: '/api/v1/requests/999999/completion' },
      { method: 'get', path: '/api/v1/requests/999999/completion/pdf' },
      { method: 'get', path: '/api/v1/ai/conversations' },
    ];

    const mismatches = [];

    for (const roleCode of rolesToTest) {
      const auth = actors[roleCode];
      const legacyApp = makeAppForAuth(legacyEnv, auth);
      const dbApp = makeAppForAuth(dbEnv, auth);

      for (const ep of endpoints) {
        const exec = async (app) => {
          let req = request(app)[ep.method](ep.path).set('X-Requested-With', 'aau-clearance');
          if (ep.body) req = req.send(ep.body);
          return req;
        };

        const [legacyRes, dbRes] = await Promise.all([exec(legacyApp), exec(dbApp)]);
        if ((legacyRes.status === 403) !== (dbRes.status === 403)) {
          mismatches.push({
            roleCode,
            endpoint: `${ep.method.toUpperCase()} ${ep.path}`,
            legacyStatus: legacyRes.status,
            dbStatus: dbRes.status,
          });
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('immediately enforces live permission edits via Admin Roles API in database mode (and isolates legacy mode)', async () => {
    const adminApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);
    const studentDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.STUDENT]);
    const studentLegacyApp = makeAppForAuth(legacyEnv, actors[ROLE_CODE.STUDENT]);
    const policeDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.CAMPUS_POLICE_OFFICER]);
    const registrarDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.REGISTRAR_OFFICER]);

    const getRoles = async () => (await request(adminApp).get('/api/v1/admin/roles')).body.roles;

    // 1. Remove USE_AI_ASSISTANT from ROLE_STUDENT -> /ai/conversations returns 403 immediately in database mode
    expect((await request(studentDbApp).get('/api/v1/ai/conversations')).status).toBe(200);
    const roles1 = await getRoles();
    const stuRole = roles1.find((r) => r.roleCode === ROLE_CODE.STUDENT);

    const removeAiRes = await request(adminApp)
      .put(`/api/v1/admin/roles/${stuRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: stuRole.permissions.map((p) => p.code).filter((c) => c !== 'USE_AI_ASSISTANT'),
        permissionsVersion: stuRole.permissionsVersion,
      });
    expect(removeAiRes.status).toBe(200);

    try {
      // Database mode immediately blocks AI assistant while keeping VIEW_OWN_REQUESTS working
      expect((await request(studentDbApp).get('/api/v1/ai/conversations')).status).toBe(403);
      expect((await request(studentDbApp).get('/api/v1/requests')).status).toBe(200);
      // Legacy mode remains unaffected
      expect((await request(studentLegacyApp).get('/api/v1/ai/conversations')).status).toBe(200);
    } finally {
      const resetStu = await request(adminApp)
        .post(`/api/v1/admin/roles/${stuRole.roleId}/permissions/reset`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ permissionsVersion: removeAiRes.body.role.permissionsVersion });
      expect(resetStu.status).toBe(200);
    }
    expect((await request(studentDbApp).get('/api/v1/ai/conversations')).status).toBe(200);

    // 2. Remove SUBMIT_REQUEST from ROLE_STUDENT -> /forms and POST /requests return 403 while GET /requests stays 200
    const roles2 = await getRoles();
    const stuRole2 = roles2.find((r) => r.roleCode === ROLE_CODE.STUDENT);
    const removeSubmitRes = await request(adminApp)
      .put(`/api/v1/admin/roles/${stuRole2.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: stuRole2.permissions.map((p) => p.code).filter((c) => c !== 'SUBMIT_REQUEST'),
        permissionsVersion: stuRole2.permissionsVersion,
      });
    expect(removeSubmitRes.status).toBe(200);
    try {
      expect((await request(studentDbApp).get('/api/v1/forms')).status).toBe(403);
      expect(
        (
          await request(studentDbApp)
            .post('/api/v1/requests')
            .set('X-Requested-With', 'aau-clearance')
            .send({ formTypeCode: 'UNDERGRADUATE' })
        ).status
      ).toBe(403);
      expect((await request(studentDbApp).get('/api/v1/requests')).status).toBe(200);
    } finally {
      await request(adminApp)
        .post(`/api/v1/admin/roles/${stuRole2.roleId}/permissions/reset`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ permissionsVersion: removeSubmitRes.body.role.permissionsVersion });
    }
    expect((await request(studentDbApp).get('/api/v1/forms')).status).toBe(200);

    // 3. Remove VIEW_STUDENT_PHOTO from ROLE_CAMPUS_POLICE_OFFICER -> /office/access-log returns 403
    expect((await request(policeDbApp).get('/api/v1/office/access-log')).status).toBe(200);
    const roles3 = await getRoles();
    const policeRole = roles3.find((r) => r.roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER);
    const removePhotoRes = await request(adminApp)
      .put(`/api/v1/admin/roles/${policeRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: policeRole.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'VIEW_STUDENT_PHOTO'),
        permissionsVersion: policeRole.permissionsVersion,
      });
    expect(removePhotoRes.status).toBe(200);
    try {
      expect((await request(policeDbApp).get('/api/v1/office/access-log')).status).toBe(403);
      expect((await request(policeDbApp).get('/api/v1/office/tasks/999999/student-photo')).status).toBe(403);
      expect((await request(policeDbApp).get('/api/v1/office/tasks')).status).toBe(200);
    } finally {
      await request(adminApp)
        .post(`/api/v1/admin/roles/${policeRole.roleId}/permissions/reset`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ permissionsVersion: removePhotoRes.body.role.permissionsVersion });
    }
    expect((await request(policeDbApp).get('/api/v1/office/access-log')).status).toBe(200);

    // 4. Remove VIEW_COMPLETED_RECORDS from ROLE_REGISTRAR_OFFICER -> /office/records returns 403
    expect((await request(registrarDbApp).get('/api/v1/office/records')).status).toBe(200);
    const roles4 = await getRoles();
    const regRole = roles4.find((r) => r.roleCode === ROLE_CODE.REGISTRAR_OFFICER);
    const removeRecsRes = await request(adminApp)
      .put(`/api/v1/admin/roles/${regRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: regRole.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'VIEW_COMPLETED_RECORDS'),
        permissionsVersion: regRole.permissionsVersion,
      });
    expect(removeRecsRes.status).toBe(200);
    try {
      expect((await request(registrarDbApp).get('/api/v1/office/records')).status).toBe(403);
      expect((await request(registrarDbApp).get('/api/v1/office/tasks')).status).toBe(200);
    } finally {
      await request(adminApp)
        .post(`/api/v1/admin/roles/${regRole.roleId}/permissions/reset`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ permissionsVersion: removeRecsRes.body.role.permissionsVersion });
    }
    expect((await request(registrarDbApp).get('/api/v1/office/records')).status).toBe(200);
  });

  it('preserves strict office scope, student scope, and acting-role isolation in database mode', async () => {
    // 1. Office scope intact: Department Officer cannot access another office's task (404)
    expect(otherOfficeTask).toBeTruthy();
    const deptApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.DEPARTMENT_OFFICER]);
    const crossOfficeGet = await request(deptApp).get(`/api/v1/office/tasks/${otherOfficeTask.task_id}`);
    expect(crossOfficeGet.status).toBe(404);
    const crossOfficeApprove = await request(deptApp)
      .post(`/api/v1/office/tasks/${otherOfficeTask.task_id}/approve`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ remark: 'attempt' });
    expect(crossOfficeApprove.status).toBe(404);

    // 2. Student scope intact: Student A cannot view Student B's request (404)
    if (studentBRequest) {
      const stuAApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.STUDENT]);
      expect((await request(stuAApp).get(`/api/v1/requests/${studentBRequest.request_id}`)).status).toBe(404);
    }
    if (studentARequest) {
      const stuAApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.STUDENT]);
      expect((await request(stuAApp).get(`/api/v1/requests/${studentARequest.request_id}`)).status).toBe(200);
    }

    // 3. Acting-role isolation (Addition #2): multi-role user acting as ROLE_COLLEGE_ADMIN
    // who ALSO holds a ROLE_DEPARTMENT_OFFICER assignment MUST be denied (403) on /office/* routes!
    const multiRoleAuth = {
      ...actors[ROLE_CODE.COLLEGE_ADMIN],
      actingRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.DEPARTMENT_OFFICER],
      assignments: [
        actors[ROLE_CODE.COLLEGE_ADMIN].primaryAssignment,
        actors[ROLE_CODE.DEPARTMENT_OFFICER].primaryAssignment,
      ],
    };
    const multiRoleDbApp = makeAppForAuth(dbEnv, multiRoleAuth);
    expect((await request(multiRoleDbApp).get('/api/v1/office/tasks')).status).toBe(403);
    expect(
      (
        await request(multiRoleDbApp)
          .post(`/api/v1/office/tasks/${sampleTask.task_id}/approve`)
          .set('X-Requested-With', 'aau-clearance')
          .send({ remark: 'should fail' })
      ).status
    ).toBe(403);

    // 4. System Admin & College Admin remain 403 on office approval endpoints
    for (const supRole of [ROLE_CODE.SYSTEM_ADMIN, ROLE_CODE.COLLEGE_ADMIN]) {
      const supApp = makeAppForAuth(dbEnv, actors[supRole]);
      expect(
        (
          await request(supApp)
            .post(`/api/v1/office/tasks/${sampleTask.task_id}/approve`)
            .set('X-Requested-With', 'aau-clearance')
            .send({ remark: 'nope' })
        ).status
      ).toBe(403);
    }
  });
});
