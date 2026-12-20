import { getPool } from '../db/pool.js';
import { RETIRED_PERMISSIONS } from './permissionCatalog.js';

const RETIRED_SET = new Set(RETIRED_PERMISSIONS);

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_VERSION_CHECK_INTERVAL_MS = 5_000;

let config = {
  ttlMs: DEFAULT_TTL_MS,
  versionCheckIntervalMs: DEFAULT_VERSION_CHECK_INTERVAL_MS,
};

let cache = {
  loadedAt: 0,
  versionCheckedAt: 0,
  fingerprint: null,
  byRoleCode: null,
  inFlight: null,
};

let metrics = {
  dbLoads: 0,
  versionChecks: 0,
};

/**
 * Configures cache intervals (primarily for deterministic testing).
 */
export function configurePermissionCache({ ttlMs, versionCheckIntervalMs } = {}) {
  if (typeof ttlMs === 'number' && ttlMs >= 0) {
    config.ttlMs = ttlMs;
  }
  if (typeof versionCheckIntervalMs === 'number' && versionCheckIntervalMs >= 0) {
    config.versionCheckIntervalMs = versionCheckIntervalMs;
  }
}

/**
 * Resets cache configuration back to production defaults.
 */
export function resetPermissionCacheConfig() {
  config = {
    ttlMs: DEFAULT_TTL_MS,
    versionCheckIntervalMs: DEFAULT_VERSION_CHECK_INTERVAL_MS,
  };
}

/**
 * Immediately clears the in-memory permission cache on this instance.
 * Called right after any role permission update or reset commits.
 */
export function invalidatePermissionCache() {
  cache = {
    loadedAt: 0,
    versionCheckedAt: 0,
    fingerprint: null,
    byRoleCode: null,
    inFlight: null,
  };
}

export function getPermissionCacheStats() {
  return {
    cached: Boolean(cache.byRoleCode),
    loadedAt: cache.loadedAt,
    fingerprint: cache.fingerprint,
    roleCount: cache.byRoleCode ? cache.byRoleCode.size : 0,
    dbLoads: metrics.dbLoads,
    versionChecks: metrics.versionChecks,
  };
}

export function resetPermissionCacheStats() {
  metrics = { dbLoads: 0, versionChecks: 0 };
}

async function queryRoleFingerprint(db) {
  metrics.versionChecks += 1;
  try {
    const [rows] = await db.query(
      `SELECT COALESCE(SUM(permissions_version), 0) AS versionSum,
              COALESCE(MAX(permissions_version), 0) AS maxVersion,
              COUNT(*) AS roleCount
         FROM role`
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return null;
    return `${Number(row.versionSum)}:${Number(row.maxVersion)}:${Number(row.roleCount)}`;
  } catch (err) {
    // Graceful compatibility during rolling deploy before migration finishes
    if (err?.code === 'ER_BAD_FIELD_ERROR') {
      return null;
    }
    throw err;
  }
}

async function loadRolePermissionMapFromDb(db) {
  metrics.dbLoads += 1;
  let roles;
  try {
    [roles] = await db.query(
      `SELECT role_id, role_code, default_title, is_approving, is_pilot, permissions_version
         FROM role
        ORDER BY role_id`
    );
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') {
      throw err;
    }
    [roles] = await db.query(
      `SELECT role_id, role_code, default_title, is_approving, is_pilot, 1 AS permissions_version
         FROM role
        ORDER BY role_id`
    );
  }

  const [links] = await db.query(
    `SELECT r.role_code, p.permission_code
       FROM role_permission rp
       JOIN role r ON r.role_id = rp.role_id
       JOIN permission p ON p.permission_id = rp.permission_id`
  );

  const byRoleCode = new Map();
  let versionSum = 0;
  let maxVersion = 0;

  for (const r of roles) {
    const ver = Number(r.permissions_version ?? 1);
    versionSum += ver;
    if (ver > maxVersion) maxVersion = ver;
    byRoleCode.set(r.role_code, {
      roleId: Number(r.role_id),
      roleCode: r.role_code,
      defaultTitle: r.default_title,
      isApproving: Boolean(r.is_approving),
      isPilot: Boolean(r.is_pilot),
      permissionsVersion: ver,
      permissions: new Set(),
    });
  }

  for (const link of links) {
    if (RETIRED_SET.has(link.permission_code)) continue;
    const entry = byRoleCode.get(link.role_code);
    if (entry) {
      entry.permissions.add(link.permission_code);
    }
  }

  const fingerprint = `${versionSum}:${maxVersion}:${roles.length}`;
  return { byRoleCode, fingerprint };
}

async function getRolePermissionMap({ db = null, bypassCache = false } = {}) {
  const pool = db || getPool();
  if (bypassCache) {
    const fresh = await loadRolePermissionMapFromDb(pool);
    return fresh.byRoleCode;
  }

  const now = Date.now();
  const isFreshByTtl = cache.byRoleCode && now - cache.loadedAt < config.ttlMs;

  if (isFreshByTtl) {
    if (now - cache.versionCheckedAt < config.versionCheckIntervalMs) {
      return cache.byRoleCode;
    }
    // Lightweight multi-instance consistency check via role.permissions_version sum
    const dbFingerprint = await queryRoleFingerprint(pool);
    cache.versionCheckedAt = Date.now();
    if (!dbFingerprint || dbFingerprint === cache.fingerprint) {
      return cache.byRoleCode;
    }
  }

  if (!cache.inFlight) {
    cache.inFlight = loadRolePermissionMapFromDb(pool)
      .then(({ byRoleCode, fingerprint }) => {
        const ts = Date.now();
        cache = {
          loadedAt: ts,
          versionCheckedAt: ts,
          fingerprint,
          byRoleCode,
          inFlight: null,
        };
        return byRoleCode;
      })
      .catch((err) => {
        cache.inFlight = null;
        throw err;
      });
  }

  return cache.inFlight;
}

/**
 * Resolves the SINGLE acting role code for an authenticated caller.
 * Never returns a union across multiple role assignments:
 * - If a route-specific roleResolver is provided, verifies the resolved role is
 *   actually held by auth before accepting it (fails closed otherwise).
 * - Otherwise uses auth.actingRoleCode or auth.primaryRoleCode (or
 *   auth.primaryAssignment.role_code).
 * - Only falls back to auth.roleCodes[0] when the caller holds exactly ONE role.
 */
export function resolveActingRoleCode(auth, { req = null, roleResolver = null } = {}) {
  if (!auth) return null;

  const heldRoles = new Set();
  if (Array.isArray(auth.assignments)) {
    for (const a of auth.assignments) {
      if (a?.role_code) heldRoles.add(a.role_code);
    }
  }
  if (Array.isArray(auth.roleCodes)) {
    for (const c of auth.roleCodes) {
      if (c) heldRoles.add(c);
    }
  }
  if (auth.actingRoleCode) heldRoles.add(auth.actingRoleCode);
  if (auth.primaryRoleCode) heldRoles.add(auth.primaryRoleCode);
  if (auth.primaryAssignment?.role_code) heldRoles.add(auth.primaryAssignment.role_code);

  if (typeof roleResolver === 'function') {
    const resolved = roleResolver(req, auth);
    if (typeof resolved !== 'string' || !resolved) return null;
    if (!heldRoles.has(resolved)) return null;
    return resolved;
  }

  if (typeof auth.actingRoleCode === 'string' && auth.actingRoleCode) {
    return auth.actingRoleCode;
  }
  if (typeof auth.primaryRoleCode === 'string' && auth.primaryRoleCode) {
    return auth.primaryRoleCode;
  }
  if (typeof auth.primaryAssignment?.role_code === 'string' && auth.primaryAssignment.role_code) {
    return auth.primaryAssignment.role_code;
  }
  if (Array.isArray(auth.roleCodes) && auth.roleCodes.length === 1 && auth.roleCodes[0]) {
    return auth.roleCodes[0];
  }
  return null;
}

/**
 * Returns a defensive copy of the permission Set for a single role code.
 */
export async function getPermissionsForRole(roleCode, { db = null, bypassCache = false } = {}) {
  if (!roleCode) return new Set();
  const map = await getRolePermissionMap({ db, bypassCache });
  const entry = map.get(roleCode);
  return entry ? new Set(entry.permissions) : new Set();
}

/**
 * Returns the sorted array of effective permission codes for a single role.
 */
export async function getEffectivePermissionsForRole(
  roleCode,
  { db = null, bypassCache = false } = {}
) {
  const set = await getPermissionsForRole(roleCode, { db, bypassCache });
  return [...set].sort();
}

/**
 * Returns the sorted array of effective permission codes for an authenticated
 * caller based strictly on their acting role (never the union of all roles).
 */
export async function getEffectivePermissionsForAuth(
  auth,
  { req = null, roleResolver = null, db = null, bypassCache = false } = {}
) {
  const actingRoleCode = resolveActingRoleCode(auth, { req, roleResolver });
  if (!actingRoleCode) return [];
  return getEffectivePermissionsForRole(actingRoleCode, { db, bypassCache });
}

/**
 * Checks whether a single role currently holds the required permission(s).
 * Deny by default: unknown roles, empty requirements, or retired codes return false.
 */
export async function hasRolePermission(
  roleCode,
  requiredCodeOrCodes,
  { match = 'any', db = null, bypassCache = false } = {}
) {
  if (!roleCode) return false;
  const codes = (Array.isArray(requiredCodeOrCodes) ? requiredCodeOrCodes : [requiredCodeOrCodes])
    .filter((c) => typeof c === 'string' && c.length > 0 && !RETIRED_SET.has(c));
  if (codes.length === 0) return false;

  const perms = await getPermissionsForRole(roleCode, { db, bypassCache });
  if (match === 'all') {
    return codes.every((code) => perms.has(code));
  }
  return codes.some((code) => perms.has(code));
}

/**
 * Checks whether an authenticated caller's acting role holds the required permission(s).
 */
export async function hasAuthPermission(
  auth,
  requiredCodeOrCodes,
  { req = null, roleResolver = null, match = 'any', db = null, bypassCache = false } = {}
) {
  const actingRoleCode = resolveActingRoleCode(auth, { req, roleResolver });
  if (!actingRoleCode) return false;
  return hasRolePermission(actingRoleCode, requiredCodeOrCodes, { match, db, bypassCache });
}
