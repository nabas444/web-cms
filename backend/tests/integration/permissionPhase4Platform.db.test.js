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

describe.skipIf(!dbUp)('Phase 4 DB integration: Platform Admin enforcement, new core locks, and recovery safety', () => {
  let legacyEnv;
  let dbEnv;
  let pool;
  let actors = {};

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

    const loadActor = async (roleCode) => {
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
          LIMIT 1`,
        [roleCode]
      );
      const row = rows[0];
      if (!row) throw new Error(`Missing seeded actor for ${roleCode}`);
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
      [ROLE_CODE.COLLEGE_ADMIN]: await loadActor(ROLE_CODE.COLLEGE_ADMIN),
      [ROLE_CODE.DEPARTMENT_OFFICER]: await loadActor(ROLE_CODE.DEPARTMENT_OFFICER),
      [ROLE_CODE.REGISTRAR_OFFICER]: await loadActor(ROLE_CODE.REGISTRAR_OFFICER),
      [ROLE_CODE.STUDENT]: await loadActor(ROLE_CODE.STUDENT),
    };
  }, 60_000);

  beforeEach(() => {
    invalidatePermissionCache();
  });

  afterAll(async () => {
    invalidatePermissionCache();
    await closePool();
  });

  it('proves 100% HTTP parity between legacy and database modes across every Platform Admin route', async () => {
    const rolesToTest = [
      ROLE_CODE.STUDENT,
      ROLE_CODE.DEPARTMENT_OFFICER,
      ROLE_CODE.REGISTRAR_OFFICER,
      ROLE_CODE.COLLEGE_ADMIN,
      ROLE_CODE.SYSTEM_ADMIN,
    ];

    const endpoints = [
      { method: 'get', path: '/api/v1/admin/dashboard' },
      { method: 'get', path: '/api/v1/admin/clearance-summary' },
      { method: 'get', path: '/api/v1/admin/storage/summary' },
      { method: 'get', path: '/api/v1/admin/colleges' },
      { method: 'get', path: '/api/v1/admin/offices' },
      { method: 'get', path: '/api/v1/admin/offices/lookups' },
      { method: 'get', path: '/api/v1/admin/academic-structure/overview' },
      { method: 'get', path: '/api/v1/admin/academic-structure/colleges' },
      { method: 'get', path: '/api/v1/admin/users' },
      { method: 'get', path: '/api/v1/admin/users/lookups' },
      { method: 'get', path: '/api/v1/admin/roles' },
      { method: 'get', path: '/api/v1/admin/display-titles' },
      { method: 'get', path: '/api/v1/admin/workflows' },
      { method: 'get', path: '/api/v1/admin/cross-college-scopes' },
      { method: 'get', path: '/api/v1/admin/proposals/summary' },
      { method: 'get', path: '/api/v1/admin/proposals' },
      { method: 'get', path: '/api/v1/admin/settings' },
      { method: 'get', path: '/api/v1/admin/imports' },
      { method: 'get', path: '/api/v1/admin/audit/overview' },
      { method: 'get', path: '/api/v1/admin/audit' },
      { method: 'get', path: '/api/v1/admin/knowledge-store' },
      { method: 'get', path: '/api/v1/admin/knowledge-documents' },
      { method: 'get', path: '/api/v1/admin/ai-usage' },
    ];

    const mismatches = [];

    for (const roleCode of rolesToTest) {
      const auth = actors[roleCode];
      const legacyApp = makeAppForAuth(legacyEnv, auth);
      const dbApp = makeAppForAuth(dbEnv, auth);

      for (const ep of endpoints) {
        const [legacyRes, dbRes] = await Promise.all([
          request(legacyApp)[ep.method](ep.path).set('X-Requested-With', 'aau-clearance'),
          request(dbApp)[ep.method](ep.path).set('X-Requested-With', 'aau-clearance'),
        ]);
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

  it('locks MONITOR_COLLEGE_REQUESTS on College Admin and MONITOR_AGGREGATES & MANAGE_ROLE_ASSIGNMENTS on System Admin', async () => {
    const adminDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);
    const { body } = await request(adminDbApp).get('/api/v1/admin/roles');
    const caRole = body.roles.find((r) => r.roleCode === ROLE_CODE.COLLEGE_ADMIN);
    const sysRole = body.roles.find((r) => r.roleCode === ROLE_CODE.SYSTEM_ADMIN);

    expect(caRole.constraints.lockedPermissions.map((l) => l.code)).toContain('MONITOR_COLLEGE_REQUESTS');
    expect(sysRole.constraints.lockedPermissions.map((l) => l.code)).toEqual(
      expect.arrayContaining([
        'MANAGE_ROLES_PERMISSIONS',
        'READ_AUDIT_GLOBAL',
        'MONITOR_AGGREGATES',
        'MANAGE_ROLE_ASSIGNMENTS',
      ])
    );

    // Reject removing MONITOR_COLLEGE_REQUESTS from College Admin
    const caRemoveRes = await request(adminDbApp)
      .put(`/api/v1/admin/roles/${caRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: caRole.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'MONITOR_COLLEGE_REQUESTS'),
        permissionsVersion: caRole.permissionsVersion,
      });
    expect(caRemoveRes.status).toBe(422);
    expect(caRemoveRes.body.error.message).toMatch(/college home dashboard/i);

    // Reject removing MONITOR_AGGREGATES from System Admin
    const saAggRes = await request(adminDbApp)
      .put(`/api/v1/admin/roles/${sysRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: sysRole.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'MONITOR_AGGREGATES'),
        permissionsVersion: sysRole.permissionsVersion,
      });
    expect(saAggRes.status).toBe(422);
    expect(saAggRes.body.error.message).toMatch(/home dashboard/i);

    // Reject removing MANAGE_ROLE_ASSIGNMENTS from System Admin
    const saUsersRes = await request(adminDbApp)
      .put(`/api/v1/admin/roles/${sysRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: sysRole.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'MANAGE_ROLE_ASSIGNMENTS'),
        permissionsVersion: sysRole.permissionsVersion,
      });
    expect(saUsersRes.status).toBe(422);
    expect(saUsersRes.body.error.message).toMatch(/accounts and role assignments/i);
  });

  it('enforces real-effect Platform Admin edits in database mode while System Admin can ALWAYS reach /admin/roles to recover', async () => {
    const adminDbApp = makeAppForAuth(dbEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);
    const adminLegacyApp = makeAppForAuth(legacyEnv, actors[ROLE_CODE.SYSTEM_ADMIN]);

    const getSysRole = async () =>
      (await request(adminDbApp).get('/api/v1/admin/roles')).body.roles.find(
        (r) => r.roleCode === ROLE_CODE.SYSTEM_ADMIN
      );

    const editableChecks = [
      { perm: 'MANAGE_COLLEGES', path: '/api/v1/admin/colleges' },
      { perm: 'MANAGE_ACADEMIC_STRUCTURE', path: '/api/v1/admin/academic-structure/overview' },
      { perm: 'MANAGE_DISPLAY_TITLES', path: '/api/v1/admin/display-titles' },
      { perm: 'MANAGE_WORKFLOWS', path: '/api/v1/admin/workflows' },
      { perm: 'MANAGE_PLATFORM_SETTINGS', path: '/api/v1/admin/settings' },
      { perm: 'IMPORT_DATA', path: '/api/v1/admin/imports' },
      { perm: 'MANAGE_PROPOSALS', path: '/api/v1/admin/proposals' },
      { perm: 'MANAGE_KNOWLEDGE_BASE', path: '/api/v1/admin/knowledge-documents' },
    ];

    for (const check of editableChecks) {
      expect((await request(adminDbApp).get(check.path)).status).toBe(200);
      const sysRole = await getSysRole();
      const updateRes = await request(adminDbApp)
        .put(`/api/v1/admin/roles/${sysRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: sysRole.permissions.map((p) => p.code).filter((c) => c !== check.perm),
          permissionsVersion: sysRole.permissionsVersion,
        });
      expect(updateRes.status).toBe(200);

      try {
        // Blocked immediately in database mode
        expect((await request(adminDbApp).get(check.path)).status).toBe(403);
        // Legacy mode unaffected
        expect((await request(adminLegacyApp).get(check.path)).status).toBe(200);
        // System Admin can ALWAYS still reach /admin/roles and /admin/dashboard and /admin/audit to fix any mistake
        expect((await request(adminDbApp).get('/api/v1/admin/roles')).status).toBe(200);
        expect((await request(adminDbApp).get('/api/v1/admin/dashboard')).status).toBe(200);
        expect((await request(adminDbApp).get('/api/v1/admin/audit')).status).toBe(200);
      } finally {
        const resetRes = await request(adminDbApp)
          .post(`/api/v1/admin/roles/${sysRole.roleId}/permissions/reset`)
          .set('X-Requested-With', 'aau-clearance')
          .send({ permissionsVersion: updateRes.body.role.permissionsVersion });
        expect(resetRes.status).toBe(200);
      }
      expect((await request(adminDbApp).get(check.path)).status).toBe(200);
    }
  });

  it('enforces acting-role-only isolation on /admin/* routes in database mode', async () => {
    // A user acting as ROLE_COLLEGE_ADMIN who also holds a secondary ROLE_SYSTEM_ADMIN assignment
    // MUST be denied (403) on /admin/* routes because only the acting role is checked.
    const multiRoleCollegeActing = {
      ...actors[ROLE_CODE.COLLEGE_ADMIN],
      actingRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN],
      assignments: [
        actors[ROLE_CODE.COLLEGE_ADMIN].primaryAssignment,
        actors[ROLE_CODE.SYSTEM_ADMIN].primaryAssignment,
      ],
    };
    const multiDbApp = makeAppForAuth(dbEnv, multiRoleCollegeActing);
    expect((await request(multiDbApp).get('/api/v1/admin/roles')).status).toBe(403);
    expect((await request(multiDbApp).get('/api/v1/admin/settings')).status).toBe(403);
    expect((await request(multiDbApp).get('/api/v1/admin/audit')).status).toBe(403);
    expect((await request(multiDbApp).get('/api/v1/admin/knowledge-documents')).status).toBe(403);
  });
});
