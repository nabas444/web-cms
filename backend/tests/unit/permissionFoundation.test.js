import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import {
  NOT_YET_AVAILABLE_PERMISSIONS,
  PERMISSION_AVAILABILITY,
  PERMISSION_CATALOG,
  PERMISSION_CATEGORY,
  RETIRED_PERMISSIONS,
  ROLE_FAMILY,
  getDefaultPermissionsForRole,
} from '../../src/services/permissionCatalog.js';
import {
  configurePermissionCache,
  getEffectivePermissionsForAuth,
  getPermissionCacheStats,
  hasRolePermission,
  invalidatePermissionCache,
  resetPermissionCacheConfig,
  resetPermissionCacheStats,
  resolveActingRoleCode,
} from '../../src/services/permissionService.js';
import {
  getPermissionsEnforcementMode,
  requirePermission,
} from '../../src/middleware/requirePermission.js';
import { buildSessionUser } from '../../src/services/sessionService.js';

function createMockDb(initialRoles, initialLinks) {
  const roles = initialRoles.map((r) => ({ ...r }));
  let links = initialLinks.map((l) => ({ ...l }));

  const db = {
    query: vi.fn(async (sql) => {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      if (normalized.includes('SUM(permissions_version)')) {
        const versionSum = roles.reduce((acc, r) => acc + Number(r.permissions_version ?? 1), 0);
        const maxVersion = roles.reduce((acc, r) => Math.max(acc, Number(r.permissions_version ?? 1)), 0);
        return [[{ versionSum, maxVersion, roleCount: roles.length }]];
      }
      if (normalized.includes('FROM role_permission')) {
        return [links.map((l) => ({ ...l }))];
      }
      if (normalized.includes('FROM role')) {
        return [roles.map((r) => ({ ...r }))];
      }
      return [[]];
    }),
    setLinks(nextLinks, bumpRoleCode = null) {
      links = nextLinks.map((l) => ({ ...l }));
      if (bumpRoleCode) {
        const target = roles.find((r) => r.role_code === bumpRoleCode);
        if (target) target.permissions_version += 1;
      }
    },
  };
  return db;
}

function runMiddleware(mw, req) {
  return new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err ?? null));
  });
}

describe('Phase 1a: permission foundation unit tests', () => {
  beforeEach(() => {
    invalidatePermissionCache();
    resetPermissionCacheConfig();
    resetPermissionCacheStats();
  });

  it('defaults PERMISSIONS_ENFORCEMENT to database and validates allowed values', () => {
    const defEnv = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: undefined,
    });
    expect(defEnv.PERMISSIONS_ENFORCEMENT).toBe('database');
    expect(getPermissionsEnforcementMode(defEnv)).toBe('database');

    const legacyEnv = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: 'legacy',
    });
    expect(legacyEnv.PERMISSIONS_ENFORCEMENT).toBe('legacy');
    expect(getPermissionsEnforcementMode(legacyEnv)).toBe('legacy');

    const dbEnv = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: 'database',
    });
    expect(dbEnv.PERMISSIONS_ENFORCEMENT).toBe('database');
    expect(getPermissionsEnforcementMode(dbEnv)).toBe('database');

    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        DEV_LOGIN_ENABLED: 'false',
        PERMISSIONS_ENFORCEMENT: 'invalid-mode',
      })
    ).toThrow();
  });

  it('catalog contains all 38 permissions with plain-language labels and zero spec/pilot wording', () => {
    const entries = Object.values(PERMISSION_CATALOG);
    expect(entries).toHaveLength(38);

    const forbiddenPattern = /(\b(?:FR|BR|NFR|SA)-\d{2,3}\b|\bDC-\d{2}\b|post-pilot|\bpilot\b)/i;
    for (const entry of entries) {
      expect(forbiddenPattern.test(entry.label)).toBe(false);
      expect(forbiddenPattern.test(entry.description)).toBe(false);
      if (entry.availabilityLabel) {
        expect(forbiddenPattern.test(entry.availabilityLabel)).toBe(false);
      }
      expect(PERMISSION_CATEGORY[entry.category]).toBeTruthy();
    }
    for (const fam of Object.values(ROLE_FAMILY)) {
      expect(forbiddenPattern.test(fam.label)).toBe(false);
    }

    for (const code of NOT_YET_AVAILABLE_PERMISSIONS) {
      expect(PERMISSION_CATALOG[code].availability).toBe(PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE);
      expect(PERMISSION_CATALOG[code].availabilityLabel).toBe('Not yet available');
    }

    for (const code of RETIRED_PERMISSIONS) {
      expect(PERMISSION_CATALOG[code].availability).toBe(PERMISSION_AVAILABILITY.RETIRED);
    }
    expect(getDefaultPermissionsForRole(ROLE_CODE.COLLEGE_ADMIN)).not.toContain('READ_AUDIT_COLLEGE');
    expect(getDefaultPermissionsForRole(ROLE_CODE.COLLEGE_ADMIN)).toContain('SUBMIT_PROPOSALS');
    expect(getDefaultPermissionsForRole(ROLE_CODE.STUDENT)).toContain('USE_AI_ASSISTANT');
    expect(getDefaultPermissionsForRole(ROLE_CODE.SYSTEM_ADMIN)).toEqual(
      expect.arrayContaining([
        'MANAGE_ROLES_PERMISSIONS',
        'MANAGE_ACADEMIC_STRUCTURE',
        'MANAGE_PROPOSALS',
        'MANAGE_KNOWLEDGE_BASE',
      ])
    );
  });

  it('resolves ONLY the single acting role and NEVER unions multiple role assignments', () => {
    const multiRoleAuth = {
      userId: 50,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      actingRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.DEPARTMENT_OFFICER],
      assignments: [
        { role_code: ROLE_CODE.COLLEGE_ADMIN, college_id: 1, office_id: null },
        { role_code: ROLE_CODE.DEPARTMENT_OFFICER, college_id: 1, office_id: 12 },
      ],
    };

    expect(resolveActingRoleCode(multiRoleAuth)).toBe(ROLE_CODE.COLLEGE_ADMIN);

    // Custom roleResolver can switch only to a role actually held by auth
    expect(
      resolveActingRoleCode(multiRoleAuth, {
        roleResolver: () => ROLE_CODE.DEPARTMENT_OFFICER,
      })
    ).toBe(ROLE_CODE.DEPARTMENT_OFFICER);

    // Spoofing an unheld role via roleResolver fails closed (null)
    expect(
      resolveActingRoleCode(multiRoleAuth, {
        roleResolver: () => ROLE_CODE.SYSTEM_ADMIN,
      })
    ).toBeNull();

    // Multiple roleCodes with no designated primary/acting role fails closed (never unions)
    expect(
      resolveActingRoleCode({
        userId: 51,
        roleCodes: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.DEPARTMENT_OFFICER],
      })
    ).toBeNull();

    // Single roleCode fallback works cleanly
    expect(resolveActingRoleCode({ userId: 52, roleCodes: [ROLE_CODE.STUDENT] })).toBe(
      ROLE_CODE.STUDENT
    );
  });

  it('enforces acting-role isolation in requirePermission (database mode) and delegates cleanly in legacy mode', async () => {
    const db = createMockDb(
      [
        {
          role_id: 1,
          role_code: ROLE_CODE.COLLEGE_ADMIN,
          default_title: 'College Administrator',
          is_approving: 0,
          is_pilot: 1,
          permissions_version: 1,
        },
        {
          role_id: 2,
          role_code: ROLE_CODE.DEPARTMENT_OFFICER,
          default_title: 'Department Officer',
          is_approving: 1,
          is_pilot: 1,
          permissions_version: 1,
        },
      ],
      [
        { role_code: ROLE_CODE.COLLEGE_ADMIN, permission_code: 'MONITOR_COLLEGE_REQUESTS' },
        { role_code: ROLE_CODE.COLLEGE_ADMIN, permission_code: 'READ_AUDIT_COLLEGE' }, // retired — must be stripped
        { role_code: ROLE_CODE.DEPARTMENT_OFFICER, permission_code: 'APPROVE_RETURN_TASK' },
        { role_code: ROLE_CODE.DEPARTMENT_OFFICER, permission_code: 'VIEW_TASK_QUEUE' },
      ]
    );

    const multiRoleAuth = {
      userId: 99,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      actingRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.DEPARTMENT_OFFICER],
      assignments: [
        { role_code: ROLE_CODE.COLLEGE_ADMIN, college_id: 1, office_id: null },
        { role_code: ROLE_CODE.DEPARTMENT_OFFICER, college_id: 1, office_id: 5 },
      ],
    };

    // effectivePermissions reflects ONLY ROLE_COLLEGE_ADMIN, stripping retired READ_AUDIT_COLLEGE
    const eff = await getEffectivePermissionsForAuth(multiRoleAuth, { db });
    expect(eff).toEqual(['MONITOR_COLLEGE_REQUESTS']);
    expect(eff).not.toContain('APPROVE_RETURN_TASK');
    expect(eff).not.toContain('READ_AUDIT_COLLEGE');

    // Database mode denies APPROVE_RETURN_TASK because the user is acting as COLLEGE_ADMIN
    const approveGuardDb = requirePermission('APPROVE_RETURN_TASK', {
      legacyRoles: ['OFFICE_ROLES'],
      getEnforcementMode: () => 'database',
      db,
    });
    const dbErr = await runMiddleware(approveGuardDb, { auth: multiRoleAuth });
    expect(dbErr).toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Database mode allows MONITOR_COLLEGE_REQUESTS for the acting role
    const monitorGuardDb = requirePermission('MONITOR_COLLEGE_REQUESTS', {
      legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      getEnforcementMode: () => 'database',
      db,
    });
    const monitorErr = await runMiddleware(monitorGuardDb, { auth: multiRoleAuth });
    expect(monitorErr).toBeNull();

    // Unauthenticated always returns 401
    const unauthErr = await runMiddleware(monitorGuardDb, {});
    expect(unauthErr).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    // Legacy mode delegates to requireRole without consulting DB
    const legacyGuard = requirePermission('MANAGE_COLLEGES', {
      legacyRoles: [ROLE_CODE.SYSTEM_ADMIN],
      getEnforcementMode: () => 'legacy',
      db,
    });
    const legacyDeny = await runMiddleware(legacyGuard, {
      auth: { primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN, roleCodes: [ROLE_CODE.COLLEGE_ADMIN] },
    });
    expect(legacyDeny).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    const legacyAllow = await runMiddleware(legacyGuard, {
      auth: { primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN, roleCodes: [ROLE_CODE.SYSTEM_ADMIN] },
    });
    expect(legacyAllow).toBeNull();

    // match: 'all' denies if any required permission is missing
    const allGuard = requirePermission(['MONITOR_COLLEGE_REQUESTS', 'REASSIGN_TASK'], {
      legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      match: 'all',
      getEnforcementMode: () => 'database',
      db,
    });
    expect(await runMiddleware(allGuard, { auth: multiRoleAuth })).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('caches permissions, deduplicates concurrent loads, and detects cross-instance version bumps', async () => {
    const db = createMockDb(
      [
        {
          role_id: 1,
          role_code: ROLE_CODE.STUDENT,
          default_title: 'Student',
          is_approving: 0,
          is_pilot: 1,
          permissions_version: 1,
        },
      ],
      [{ role_code: ROLE_CODE.STUDENT, permission_code: 'SUBMIT_REQUEST' }]
    );

    configurePermissionCache({ ttlMs: 30_000, versionCheckIntervalMs: 5_000 });

    // 5 concurrent checks trigger exactly 1 DB load
    const results = await Promise.all([
      hasRolePermission(ROLE_CODE.STUDENT, 'SUBMIT_REQUEST', { db }),
      hasRolePermission(ROLE_CODE.STUDENT, 'SUBMIT_REQUEST', { db }),
      hasRolePermission(ROLE_CODE.STUDENT, 'SUBMIT_REQUEST', { db }),
      hasRolePermission(ROLE_CODE.STUDENT, 'USE_AI_ASSISTANT', { db }),
      hasRolePermission(ROLE_CODE.STUDENT, 'SUBMIT_REQUEST', { db }),
    ]);
    expect(results).toEqual([true, true, true, false, true]);
    expect(getPermissionCacheStats().dbLoads).toBe(1);

    // Another instance updates role_permission and increments permissions_version
    db.setLinks(
      [
        { role_code: ROLE_CODE.STUDENT, permission_code: 'SUBMIT_REQUEST' },
        { role_code: ROLE_CODE.STUDENT, permission_code: 'USE_AI_ASSISTANT' },
      ],
      ROLE_CODE.STUDENT
    );

    // Trigger immediate cross-instance fingerprint check
    configurePermissionCache({ ttlMs: 30_000, versionCheckIntervalMs: 0 });
    const afterRemoteChange = await hasRolePermission(ROLE_CODE.STUDENT, 'USE_AI_ASSISTANT', { db });
    expect(afterRemoteChange).toBe(true);
    expect(getPermissionCacheStats().versionChecks).toBeGreaterThanOrEqual(1);
    expect(getPermissionCacheStats().dbLoads).toBe(2);

    // Local invalidation triggers immediate reload even before versionCheckIntervalMs
    db.setLinks([{ role_code: ROLE_CODE.STUDENT, permission_code: 'SUBMIT_REQUEST' }], ROLE_CODE.STUDENT);
    configurePermissionCache({ ttlMs: 30_000, versionCheckIntervalMs: 60_000 });
    invalidatePermissionCache();
    expect(await hasRolePermission(ROLE_CODE.STUDENT, 'USE_AI_ASSISTANT', { db })).toBe(false);
    expect(getPermissionCacheStats().dbLoads).toBe(3);
  });

  it('includes actingRoleCode and effectivePermissions in buildSessionUser payload', () => {
    const sessionUser = buildSessionUser({
      user: {
        user_id: 10,
        full_name: 'Robel Fekadu',
        university_email: 'robel.ugr-4552-16@aau.edu.et',
        language: 'en',
        photo_file_id: null,
      },
      assignments: [
        {
          assignment_id: 1,
          role_code: ROLE_CODE.COLLEGE_ADMIN,
          default_title: 'College Administrator',
          scope_type: 'COLLEGE',
          college_id: 1,
          college_code: 'CNCS',
          college_name: 'CNCS',
          college_campus: '4 Kilo',
          office_id: null,
          office_title: null,
          valid_from: '2026-01-01',
          valid_until: null,
          status: 'ACTIVE',
        },
        {
          assignment_id: 2,
          role_code: ROLE_CODE.DEPARTMENT_OFFICER,
          default_title: 'Department Officer',
          scope_type: 'OFFICE',
          college_id: 1,
          college_code: 'CNCS',
          college_name: 'CNCS',
          college_campus: '4 Kilo',
          office_id: 9,
          office_title: 'Department Office',
          valid_from: '2026-01-01',
          valid_until: null,
          status: 'ACTIVE',
        },
      ],
      student: null,
      unreadNotifications: 0,
      expiresAt: new Date('2026-12-21T00:00:00.000Z'),
      effectivePermissions: ['MONITOR_COLLEGE_REQUESTS', 'SUBMIT_PROPOSALS'],
    });

    expect(sessionUser.primaryRoleCode).toBe(ROLE_CODE.COLLEGE_ADMIN);
    expect(sessionUser.actingRoleCode).toBe(ROLE_CODE.COLLEGE_ADMIN);
    expect(sessionUser.effectivePermissions).toEqual([
      'MONITOR_COLLEGE_REQUESTS',
      'SUBMIT_PROPOSALS',
    ]);
  });
});
