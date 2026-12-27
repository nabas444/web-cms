import { beforeEach, expect } from 'vitest';
import { ROLE_CODE } from '../../src/config/constants.js';
import { getDefaultPermissionsForRole } from '../../src/services/permissionCatalog.js';
import {
  getEffectivePermissionsForRole,
  invalidatePermissionCache,
} from '../../src/services/permissionService.js';

function buildCanonicalCatalogDb() {
  const roleCodes = Object.values(ROLE_CODE);
  const roleRows = roleCodes.map((roleCode, idx) => {
    const defaults = getDefaultPermissionsForRole(roleCode) || [];
    const isApproving =
      defaults.includes('APPROVE_RETURN_TASK') || defaults.includes('VERIFY_PAYMENT') ? 1 : 0;
    return {
      role_id: idx + 1,
      role_code: roleCode,
      default_title: roleCode,
      is_approving: isApproving,
      is_pilot: 1,
      permissions_version: 1,
    };
  });

  const linkRows = [];
  for (const roleCode of roleCodes) {
    for (const permCode of getDefaultPermissionsForRole(roleCode) || []) {
      linkRows.push({ role_code: roleCode, permission_code: permCode });
    }
  }

  return {
    async query(sql) {
      if (sql.includes('FROM role_permission')) {
        return [linkRows];
      }
      if (sql.includes('SUM(permissions_version)')) {
        return [
          [
            {
              versionSum: roleRows.length,
              maxVersion: 1,
              roleCount: roleRows.length,
            },
          ],
        ];
      }
      return [roleRows];
    },
  };
}

export async function preloadCanonicalPermissionsCache() {
  invalidatePermissionCache();
  const db = buildCanonicalCatalogDb();
  await getEffectivePermissionsForRole(ROLE_CODE.SYSTEM_ADMIN, { db });
}

beforeEach(async () => {
  const testPath = expect.getState().testPath || '';
  if (/[\\/]tests[\\/]integration[\\/]/.test(testPath) || /\.db\.test\.js$/i.test(testPath)) {
    invalidatePermissionCache();
    return;
  }
  await preloadCanonicalPermissionsCache();
});
