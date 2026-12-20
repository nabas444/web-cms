import { getEnv } from '../config/env.js';
import { requireRole } from './requireRole.js';
import {
  hasRolePermission,
  resolveActingRoleCode,
} from '../services/permissionService.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

export function getPermissionsEnforcementMode(env = getEnv()) {
  return env?.PERMISSIONS_ENFORCEMENT === 'database' ? 'database' : 'legacy';
}

function normalizeLegacyRoles(legacyRoles) {
  if (!legacyRoles) return [];
  return Array.isArray(legacyRoles) ? legacyRoles.filter(Boolean) : [legacyRoles];
}

function normalizeRequiredPermissions(requiredPermissions) {
  if (!requiredPermissions) return [];
  return (Array.isArray(requiredPermissions) ? requiredPermissions : [requiredPermissions]).filter(
    (code) => typeof code === 'string' && code.length > 0
  );
}

/**
 * Route guard supporting gradual database-driven permission enforcement behind
 * the PERMISSIONS_ENFORCEMENT safety switch ('legacy' | 'database').
 *
 * - In 'legacy' mode: delegates to existing requireRole(...legacyRoles) with zero
 *   behaviour change.
 * - In 'database' mode: resolves ONLY the caller's single acting role (never the
 *   union of multiple role assignments) and verifies its database-backed
 *   permissions via permissionService. Denies by default on missing permissions.
 * - Scope rules (own college, own office, own student, workflow routing) remain
 *   enforced separately in middleware and services and are never bypassed.
 */
export function requirePermission(
  requiredPermissions,
  {
    legacyRoles = null,
    match = 'any',
    roleResolver = null,
    env = null,
    getEnforcementMode = null,
    db = null,
  } = {}
) {
  const codes = normalizeRequiredPermissions(requiredPermissions);
  const legacyList = normalizeLegacyRoles(legacyRoles);
  const legacyGuard = legacyList.length > 0 ? requireRole(...legacyList) : null;

  return async (req, res, next) => {
    if (!req.auth) {
      return next(Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Sign in required.'));
    }

    const mode =
      typeof getEnforcementMode === 'function'
        ? getEnforcementMode()
        : getPermissionsEnforcementMode(env || getEnv());

    if (mode !== 'database') {
      if (!legacyGuard) {
        return next(
          Errors.forbidden(ERROR_CODES.FORBIDDEN, 'You do not have permission for this action.')
        );
      }
      return legacyGuard(req, res, next);
    }

    try {
      if (codes.length === 0) {
        return next(
          Errors.forbidden(ERROR_CODES.FORBIDDEN, 'You do not have permission for this action.')
        );
      }

      const actingRoleCode = resolveActingRoleCode(req.auth, { req, roleResolver });
      if (!actingRoleCode) {
        return next(
          Errors.forbidden(ERROR_CODES.FORBIDDEN, 'You do not have permission for this action.')
        );
      }

      const allowed = await hasRolePermission(actingRoleCode, codes, { match, db });
      if (!allowed) {
        return next(
          Errors.forbidden(ERROR_CODES.FORBIDDEN, 'You do not have permission for this action.')
        );
      }

      req.actingRoleCode = actingRoleCode;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
