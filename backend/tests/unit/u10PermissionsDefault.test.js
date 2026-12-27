import { describe, it, expect, beforeEach } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import {
  getPermissionsEnforcementMode,
  requirePermission,
} from '../../src/middleware/requirePermission.js';
import {
  invalidatePermissionCache,
  resetPermissionCacheConfig,
} from '../../src/services/permissionService.js';

describe('U10 — PERMISSIONS_ENFORCEMENT defaults to database mode', () => {
  beforeEach(() => {
    invalidatePermissionCache();
    resetPermissionCacheConfig();
  });

  it('defaults PERMISSIONS_ENFORCEMENT to database when unset in production and non-production', () => {
    const devEnv = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: undefined,
    });
    expect(devEnv.PERMISSIONS_ENFORCEMENT).toBe('database');
    expect(getPermissionsEnforcementMode(devEnv)).toBe('database');
    expect(getPermissionsEnforcementMode({})).toBe('database');

    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      DEV_LOGIN_ENABLED: 'false',
      SESSION_JWT_SECRET: 'a-very-strong-unique-production-secret-string-0123456789',
      EMAIL_MODE: 'resend',
      RESEND_API_KEY: 're_test_valid_key_format_123456',
      PERMISSIONS_ENFORCEMENT: undefined,
    });
    expect(prodEnv.PERMISSIONS_ENFORCEMENT).toBe('database');
  });

  it('enforces database role_permission rows by default even when legacyRoles would allow access', async () => {
    const mockDb = {
      query: async (sql) => {
        if (sql.includes('FROM role_permission')) {
          // Deliberately omit MANAGE_SETTINGS from ROLE_SYSTEM_ADMIN
          return [[{ role_code: 'ROLE_SYSTEM_ADMIN', permission_code: 'READ_AUDIT_GLOBAL' }]];
        }
        return [[{ role_id: 1, role_code: 'ROLE_SYSTEM_ADMIN', default_title: 'System Admin', is_approving: 0, is_pilot: 1, permissions_version: 1 }]];
      },
    };

    const guard = requirePermission('MANAGE_SETTINGS', {
      legacyRoles: ['ROLE_SYSTEM_ADMIN'],
      env: {},
      db: mockDb,
    });

    const req = {
      auth: {
        userId: 1,
        primaryRoleCode: 'ROLE_SYSTEM_ADMIN',
        roleCodes: ['ROLE_SYSTEM_ADMIN'],
      },
    };

    const err = await new Promise((resolve) => {
      guard(req, {}, (nextErr) => resolve(nextErr || null));
    });

    expect(err).toBeTruthy();
    expect(err.status).toBe(403);
  });
});
