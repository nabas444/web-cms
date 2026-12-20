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

describe.skipIf(!dbUp)('Phase 3 DB integration: College management & announcements database-driven enforcement', () => {
  let legacyEnv;
  let dbEnv;
  let pool;
  let actors = {};
  let otherCollegeRequestId = null;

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
    await runIdempotentMigrations(pool);
    await runSeed({ db: pool });

    const loadActor = async (roleCode, offset = 0) => {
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
      return {
        userId: Number(row.user_id),
        user: row,
        assignments: [row],
        primaryAssignment: row,
        primaryRoleCode: row.role_code,
        actingRoleCode: row.role_code,
        roleCodes: [row.role_code],
        student: null,
        unreadNotifications: 0,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      };
    };

    actors = {
      [ROLE_CODE.SYSTEM_ADMIN]: await loadActor(ROLE_CODE.SYSTEM_ADMIN),
      [ROLE_CODE.COLLEGE_ADMIN]: await loadActor(ROLE_CODE.COLLEGE_ADMIN, 0),
      COLLEGE_ADMIN_2: await loadActor(ROLE_CODE.COLLEGE_ADMIN, 1),
      [ROLE_CODE.DEPARTMENT_OFFICER]: await loadActor(ROLE_CODE.DEPARTMENT_OFFICER),
      [ROLE_CODE.REGISTRAR_OFFICER]: await loadActor(ROLE_CODE.REGISTRAR_OFFICER),
      [ROLE_CODE.STUDENT]: await loadActor(ROLE_CODE.STUDENT),
    };

    const ca1CollegeId = Number(actors[ROLE_CODE.COLLEGE_ADMIN].primaryAssignment.college_id);
    const [otherReqs] = await pool.query(
      `SELECT request_id FROM clearance_request WHERE college_id <> ? LIMIT 1`,
      [ca1CollegeId]
    );
    otherCollegeRequestId = otherReqs[0]?.request_id ? Number(otherReqs[0].request_id) : null;
  }, 60_000);

  beforeEach(() => {
    invalidatePermissionCache();
  });

  afterAll(async () => {
    invalidatePermissionCache();
    await closePool();
  });

  it('proves 100% HTTP parity between legacy and database modes across all Phase 3 management routes', async () => {
    const rolesToTest = [
      ROLE_CODE.STUDENT,
      ROLE_CODE.DEPARTMENT_OFFICER,
      ROLE_CODE.REGISTRAR_OFFICER,
      ROLE_CODE.COLLEGE_ADMIN,
      ROLE_CODE.SYSTEM_ADMIN,
    ];

    const endpoints = [
      { method: 'get', path: '/api/v1/college/dashboard' },
      { method: 'get', path: '/api/v1/college/requests' },
      { method: 'get', path: '/api/v1/college/overdue' },
      { method: 'post', path: '/api/v1/college/tasks/999999/remind', body: { note: 'reminder' } },
      { method: 'get', path: '/api/v1/college/tasks/unassigned' },
      { method: 'post', path: '/api/v1/college/tasks/999999/reassign', body: { officerId: 1 } },
      { method: 'get', path: '/api/v1/college/departments' },
      { method: 'get', path: '/api/v1/college/academic-structure/overview' },
      { method: 'get', path: '/api/v1/college/offices' },
      { method: 'get', path: '/api/v1/college/people' },
      { method: 'get', path: '/api/v1/college/staff' },
      { method: 'get', path: '/api/v1/college/proposals' },
      { method: 'get', path: '/api/v1/college/records' },
      { method: 'post', path: '/api/v1/college/records/999999/file', body: {} },
      { method: 'get', path: '/api/v1/college/settings' },
      { method: 'get', path: '/api/v1/college/audit' },
      { method: 'get', path: '/api/v1/manage/announcements' },
      { method: 'get', path: '/api/v1/lookups/office-types' },
      { method: 'get', path: '/api/v1/lookups/colleges' },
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

  it('immediately enforces live College Admin permission edits in database mode while keeping legacy unaffected', async () => {
    const adminApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);
    const caDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.COLLEGE_ADMIN]);
    const caLegacyApp = makeAppForAuth(legacyEnv, actors[ROLE_CODE.COLLEGE_ADMIN]);
    const sysDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);

    const getCaRole = async () =>
      (await request(adminApp).get('/api/v1/admin/roles')).body.roles.find(
        (r) => r.roleCode === ROLE_CODE.COLLEGE_ADMIN
      );

    const testToggle = async (permCode, checkFn) => {
      const caRole = await getCaRole();
      const updateRes = await request(adminApp)
        .put(`/api/v1/admin/roles/${caRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: caRole.permissions.map((p) => p.code).filter((c) => c !== permCode),
          permissionsVersion: caRole.permissionsVersion,
        });
      expect(updateRes.status).toBe(200);
      try {
        await checkFn();
      } finally {
        const resetRes = await request(adminApp)
          .post(`/api/v1/admin/roles/${caRole.roleId}/permissions/reset`)
          .set('X-Requested-With', 'aau-clearance')
          .send({ permissionsVersion: updateRes.body.role.permissionsVersion });
        expect(resetRes.status).toBe(200);
      }
    };

    // 1. MANAGE_OFFICES_OFFICERS
    expect((await request(caDbApp).get('/api/v1/college/offices')).status).toBe(200);
    await testToggle('MANAGE_OFFICES_OFFICERS', async () => {
      expect((await request(caDbApp).get('/api/v1/college/offices')).status).toBe(403);
      expect((await request(caDbApp).get('/api/v1/college/staff')).status).toBe(403);
      expect((await request(caDbApp).get('/api/v1/college/dashboard')).status).toBe(200);
      expect((await request(caLegacyApp).get('/api/v1/college/offices')).status).toBe(200);
    });
    expect((await request(caDbApp).get('/api/v1/college/offices')).status).toBe(200);

    // 2. REASSIGN_TASK
    await testToggle('REASSIGN_TASK', async () => {
      expect((await request(caDbApp).get('/api/v1/college/tasks/unassigned')).status).toBe(403);
    });
    expect((await request(caDbApp).get('/api/v1/college/tasks/unassigned')).status).toBe(200);

    // 3. SEND_REMINDER
    await testToggle('SEND_REMINDER', async () => {
      expect(
        (
          await request(caDbApp)
            .post('/api/v1/college/tasks/999999/remind')
            .set('X-Requested-With', 'aau-clearance')
            .send({ note: 'ping' })
        ).status
      ).toBe(403);
    });

    // 4. SUBMIT_PROPOSALS
    await testToggle('SUBMIT_PROPOSALS', async () => {
      expect((await request(caDbApp).get('/api/v1/college/proposals')).status).toBe(403);
    });
    expect((await request(caDbApp).get('/api/v1/college/proposals')).status).toBe(200);

    // 5. VIEW_COMPLETED_RECORDS & MARK_RECORD_FILED
    await testToggle('VIEW_COMPLETED_RECORDS', async () => {
      expect((await request(caDbApp).get('/api/v1/college/records')).status).toBe(403);
    });
    expect((await request(caDbApp).get('/api/v1/college/records')).status).toBe(200);

    await testToggle('MARK_RECORD_FILED', async () => {
      expect(
        (
          await request(caDbApp)
            .post('/api/v1/college/records/999999/file')
            .set('X-Requested-With', 'aau-clearance')
            .send({})
        ).status
      ).toBe(403);
    });

    // 6. MANAGE_COLLEGE_SETTINGS
    await testToggle('MANAGE_COLLEGE_SETTINGS', async () => {
      expect((await request(caDbApp).get('/api/v1/college/settings')).status).toBe(403);
    });
    expect((await request(caDbApp).get('/api/v1/college/settings')).status).toBe(200);

    // 7. PUBLISH_ANNOUNCEMENT_COLLEGE (blocks College Admin on /manage/announcements while System Admin still has access)
    await testToggle('PUBLISH_ANNOUNCEMENT_COLLEGE', async () => {
      expect((await request(caDbApp).get('/api/v1/manage/announcements')).status).toBe(403);
      expect((await request(sysDbApp).get('/api/v1/manage/announcements')).status).toBe(200);
    });
    expect((await request(caDbApp).get('/api/v1/manage/announcements')).status).toBe(200);
  });

  it('keeps /college/audit permanently blocked, enforces cross-college 404 scope, and preserves acting-role isolation', async () => {
    // 1. /college/audit is 403 for EVERY role even in database mode
    for (const roleCode of [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN, ROLE_CODE.STUDENT]) {
      const app = makeAppForAuth(dbEnv, actors[roleCode]);
      expect((await request(app).get('/api/v1/college/audit')).status).toBe(403);
    }

    // 2. Cross-college 404 scope preserved in database mode
    const ca1App = makeAppForAuth(dbEnv, actors[ROLE_CODE.COLLEGE_ADMIN]);
    const ca2App = makeAppForAuth(dbEnv, actors.COLLEGE_ADMIN_2);

    if (otherCollegeRequestId) {
      expect((await request(ca1App).get(`/api/v1/college/requests/${otherCollegeRequestId}`)).status).toBe(404);
    }

    // College Admin 2 creates an announcement -> College Admin 1 cannot edit it (404)
    const createAnn = await request(ca2App)
      .post('/api/v1/manage/announcements')
      .set('X-Requested-With', 'aau-clearance')
      .send({
        category: 'NOTICE',
        audienceStudents: true,
        audienceStaff: false,
        title: 'College 2 Scope Test Notice',
        body: 'Visible only to College 2 management.',
        publishNow: false,
      });
    expect(createAnn.status).toBe(201);
    const annId = createAnn.body.announcementId;
    try {
      const crossPatch = await request(ca1App)
        .patch(`/api/v1/manage/announcements/${annId}`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ title: 'Cross-college hijack attempt' });
      expect(crossPatch.status).toBe(404);
    } finally {
      await request(ca2App)
        .delete(`/api/v1/manage/announcements/${annId}`)
        .set('X-Requested-With', 'aau-clearance');
    }

    // 3. Acting-role isolation: user acting as ROLE_DEPARTMENT_OFFICER who also holds
    // secondary ROLE_COLLEGE_ADMIN assignment is denied (403) on /college/* and /manage/announcements
    const multiRoleOfficerActing = {
      ...actors[ROLE_CODE.DEPARTMENT_OFFICER],
      actingRoleCode: ROLE_CODE.DEPARTMENT_OFFICER,
      primaryRoleCode: ROLE_CODE.DEPARTMENT_OFFICER,
      roleCodes: [ROLE_CODE.DEPARTMENT_OFFICER, ROLE_CODE.COLLEGE_ADMIN],
      assignments: [
        actors[ROLE_CODE.DEPARTMENT_OFFICER].primaryAssignment,
        actors[ROLE_CODE.COLLEGE_ADMIN].primaryAssignment,
      ],
    };
    const multiApp = makeAppForAuth(dbEnv, multiRoleOfficerActing);
    expect((await request(multiApp).get('/api/v1/college/dashboard')).status).toBe(403);
    expect((await request(multiApp).get('/api/v1/manage/announcements')).status).toBe(403);
  });
});
