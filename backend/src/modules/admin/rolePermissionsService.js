import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { getEnv } from '../../config/env.js';
import { OFFICE_ROLES, ROLE_CODE } from '../../config/constants.js';
import { writeAudit } from '../../services/auditService.js';
import { invalidatePermissionCache } from '../../services/permissionService.js';
import {
  APPROVING_PERMISSION_CODES,
  COLLEGE_ADMIN_LOCKED_PERMISSIONS,
  NOT_YET_AVAILABLE_PERMISSIONS,
  PERMISSION_AVAILABILITY,
  PERMISSION_CATALOG,
  PERMISSION_CATEGORY,
  RETIRED_PERMISSIONS,
  ROLE_FAMILY,
  STUDENT_LOCKED_PERMISSIONS,
  SYSTEM_ADMIN_LOCKED_PERMISSIONS,
  WORKFLOW_STRAND_GUARD_PERMISSIONS,
  getDefaultPermissionsForRole,
  getPermissionMeta,
  getRoleFamily,
} from '../../services/permissionCatalog.js';
import { Errors } from '../../utils/errors.js';

const APPROVING_SET = new Set(APPROVING_PERMISSION_CODES);
const NOT_YET_AVAILABLE_SET = new Set(NOT_YET_AVAILABLE_PERMISSIONS);
const RETIRED_SET = new Set(RETIRED_PERMISSIONS);
const OFFICE_ROLES_SET = new Set(OFFICE_ROLES);

function sortByCategoryAndLabel(a, b) {
  const catOrderA = PERMISSION_CATEGORY[a.category]?.order ?? 99;
  const catOrderB = PERMISSION_CATEGORY[b.category]?.order ?? 99;
  if (catOrderA !== catOrderB) return catOrderA - catOrderB;
  return a.label.localeCompare(b.label);
}

function formatPermissionEntry(dbRow) {
  const code = dbRow.permission_code;
  const meta = getPermissionMeta(code);
  const categoryKey = meta?.category || 'PLATFORM_ADMIN';
  const categoryLabel = PERMISSION_CATEGORY[categoryKey]?.label || 'Platform administration';
  return {
    code,
    label: meta?.label || code,
    description: meta?.description || dbRow.description || '',
    category: categoryKey,
    categoryLabel,
    availability: meta?.availability || PERMISSION_AVAILABILITY.AVAILABLE,
    availabilityLabel:
      meta?.availability === PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE
        ? 'Not yet available'
        : null,
    isApprovingPermission: Boolean(meta?.isApprovingPermission),
    allowedFamilies: meta?.allowedFamilies ? [...meta.allowedFamilies] : [],
    allowedRoles: meta?.allowedRoles ? [...meta.allowedRoles] : null,
  };
}

function isPermissionAllowedForRole(roleCode, permCode) {
  const meta = getPermissionMeta(permCode);
  if (!meta) return false;
  if (meta.availability === PERMISSION_AVAILABILITY.RETIRED) return false;
  if (meta.availability === PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE) return false;

  // Approving permissions can never go to System Admin, College Admin, Student, or non-officer roles
  if (APPROVING_SET.has(permCode) && !OFFICE_ROLES_SET.has(roleCode)) {
    return false;
  }

  // Students never receive staff or admin permissions
  if (roleCode === ROLE_CODE.STUDENT) {
    return meta.allowedFamilies.includes('STUDENTS');
  }

  if (Array.isArray(meta.allowedRoles) && meta.allowedRoles.length > 0) {
    return meta.allowedRoles.includes(roleCode);
  }

  const family = getRoleFamily(roleCode);
  return meta.allowedFamilies.includes(family);
}

function buildStrandReason(permLabel, { openTaskCount, activeWorkflowCount }) {
  const parts = [];
  if (activeWorkflowCount > 0) {
    parts.push(
      `${activeWorkflowCount} active clearance ${activeWorkflowCount === 1 ? 'workflow' : 'workflows'}`
    );
  }
  if (openTaskCount > 0) {
    parts.push(`${openTaskCount} open ${openTaskCount === 1 ? 'task' : 'tasks'}`);
  }
  if (parts.length === 0) return null;
  return `${permLabel} cannot be removed because this role is relied on by ${parts.join(' and ')}.`;
}

function buildLostIdPaymentStrandReason(permLabel, { activeLostIdWorkflows, openPaymentCount }) {
  const parts = [];
  if (activeLostIdWorkflows > 0) {
    parts.push('the Lost Student ID clearance workflow is active');
  }
  if (openPaymentCount > 0) {
    parts.push(
      `there ${openPaymentCount === 1 ? 'is 1 open payment verification' : `are ${openPaymentCount} open payment verifications`}`
    );
  }
  if (parts.length === 0) return null;
  return `${permLabel} cannot be removed while ${parts.join(' and ')}.`;
}

function getSystemAdminLockReason(lockedCode) {
  const label = getPermissionMeta(lockedCode)?.label || lockedCode;
  if (lockedCode === 'MONITOR_AGGREGATES') {
    return `${label} is required on System Administrator so the home dashboard stays accessible after sign-in.`;
  }
  if (lockedCode === 'MANAGE_ROLE_ASSIGNMENTS') {
    return `${label} is required on System Administrator so accounts and role assignments can always be managed or restored.`;
  }
  return `${label} is required on System Administrator so role management and audit access cannot be locked out.`;
}

function getCollegeAdminLockReason(lockedCode) {
  const label = getPermissionMeta(lockedCode)?.label || lockedCode;
  return `${label} is required on College Administrator so the college home dashboard and request views stay accessible.`;
}

/**
 * Computes per-role server-side constraints (locked permissions, allowed editable
 * permissions, and read-only state) from real database counts.
 */
export function buildRoleConstraints({
  roleCode,
  currentPermissionCodes,
  openTaskCount = 0,
  activeWorkflowCount = 0,
  activeLostIdWorkflows = 0,
  openPaymentCount = 0,
  allCatalogCodes = Object.keys(PERMISSION_CATALOG),
}) {
  const currentSet = new Set(currentPermissionCodes);
  const lockedPermissions = [];

  // 1. System Admin permanent core/self-lockout protection
  if (roleCode === ROLE_CODE.SYSTEM_ADMIN) {
    for (const lockedCode of SYSTEM_ADMIN_LOCKED_PERMISSIONS) {
      if (currentSet.has(lockedCode)) {
        lockedPermissions.push({
          code: lockedCode,
          reason: getSystemAdminLockReason(lockedCode),
        });
      }
    }
  }

  // 1b. College Admin core dashboard/monitoring protection
  if (roleCode === ROLE_CODE.COLLEGE_ADMIN) {
    for (const lockedCode of COLLEGE_ADMIN_LOCKED_PERMISSIONS) {
      if (currentSet.has(lockedCode)) {
        lockedPermissions.push({
          code: lockedCode,
          reason: getCollegeAdminLockReason(lockedCode),
        });
      }
    }
  }

  // 2. Student core-flow protection: students must always be able to submit and view own requests
  if (roleCode === ROLE_CODE.STUDENT) {
    for (const lockedCode of STUDENT_LOCKED_PERMISSIONS) {
      if (currentSet.has(lockedCode)) {
        const label = getPermissionMeta(lockedCode)?.label || lockedCode;
        lockedPermissions.push({
          code: lockedCode,
          reason: `${label} is required on Student so students can always submit and track their clearance requests.`,
        });
      }
    }
  }

  // 3. Strand guard: cannot remove APPROVE_RETURN_TASK or VIEW_TASK_QUEUE if active
  // workflows depend on this role or open tasks exist for officers of this role.
  if (openTaskCount > 0 || activeWorkflowCount > 0) {
    for (const guardedCode of WORKFLOW_STRAND_GUARD_PERMISSIONS) {
      if (currentSet.has(guardedCode)) {
        const label = getPermissionMeta(guardedCode)?.label || guardedCode;
        const reason = buildStrandReason(label, { openTaskCount, activeWorkflowCount });
        if (reason) {
          lockedPermissions.push({ code: guardedCode, reason });
        }
      }
    }
  }

  // 4. Lost ID payment verification strand guard:
  // Campus Police is the only office that can verify WOREDA_POLICE payments, and
  // Registrar Office is the only office that can verify ID_REPLACEMENT payments.
  if (activeLostIdWorkflows > 0 || openPaymentCount > 0) {
    const paymentPermCode =
      roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER
        ? 'VERIFY_PAYMENT_1'
        : roleCode === ROLE_CODE.REGISTRAR_OFFICER
          ? 'VERIFY_PAYMENT_2'
          : null;
    if (paymentPermCode && currentSet.has(paymentPermCode)) {
      const label = getPermissionMeta(paymentPermCode)?.label || paymentPermCode;
      const reason = buildLostIdPaymentStrandReason(label, {
        activeLostIdWorkflows,
        openPaymentCount,
      });
      if (reason) {
        lockedPermissions.push({ code: paymentPermCode, reason });
      }
    }
  }

  // 5. "Not yet available" permissions are read-only everywhere
  for (const code of currentPermissionCodes) {
    if (NOT_YET_AVAILABLE_SET.has(code)) {
      lockedPermissions.push({
        code,
        reason: 'Not yet available. This permission is read-only until its feature is released.',
      });
    }
  }

  const allowedPermissionCodes = allCatalogCodes
    .filter((code) => isPermissionAllowedForRole(roleCode, code))
    .sort();

  const isEditable = allowedPermissionCodes.length > 0;
  const readOnlyReason = isEditable
    ? null
    : 'This role only contains permissions that are not yet available.';

  return {
    lockedPermissions,
    allowedPermissionCodes,
    isEditable,
    readOnlyReason,
  };
}

/**
 * Pure validator enforcing every server-side permission safety guard.
 * Throws 422 VALIDATION_FAILED or 409 CONFLICT with plain-language messages.
 */
export function validateRolePermissionUpdate({
  roleCode,
  currentPermissionCodes,
  requestedPermissionCodes,
  knownPermissionCodes,
  openTaskCount = 0,
  activeWorkflowCount = 0,
  activeLostIdWorkflows = 0,
  openPaymentCount = 0,
}) {
  const knownSet = new Set(knownPermissionCodes);
  const currentSet = new Set(currentPermissionCodes);
  const requestedUnique = [...new Set(requestedPermissionCodes)];
  const requestedSet = new Set(requestedUnique);

  // 1. Unknown or retired permission codes
  for (const code of requestedUnique) {
    if (!knownSet.has(code)) {
      throw Errors.validation(`Unknown permission "${code}".`, [
        { field: 'permissions', message: `Unknown permission code: ${code}` },
      ]);
    }
    if (RETIRED_SET.has(code)) {
      throw Errors.validation(
        'College audit log access is unavailable. Only the System Administrator can read the global audit log.',
        [{ field: 'permissions', message: `${code} cannot be assigned.` }]
      );
    }
  }

  // 2. "Not yet available" permissions cannot be added or removed
  for (const code of NOT_YET_AVAILABLE_PERMISSIONS) {
    const hadBefore = currentSet.has(code);
    const hasAfter = requestedSet.has(code);
    if (hadBefore !== hasAfter) {
      const label = getPermissionMeta(code)?.label || code;
      throw Errors.validation(
        `"${label}" is not yet available and cannot be changed.`,
        [{ field: 'permissions', message: `${code} is read-only.` }]
      );
    }
  }

  // 3. Check role editability
  const editableCodes = [...knownSet].filter((c) => isPermissionAllowedForRole(roleCode, c));
  if (editableCodes.length === 0) {
    throw Errors.validation('This role only contains permissions that are not yet available and cannot be edited.');
  }

  // 4. Role-family and approving-role isolation rules for every newly added or present available permission
  for (const code of requestedUnique) {
    if (NOT_YET_AVAILABLE_SET.has(code)) continue;
    if (!isPermissionAllowedForRole(roleCode, code)) {
      const label = getPermissionMeta(code)?.label || code;
      if (APPROVING_SET.has(code) && !OFFICE_ROLES_SET.has(roleCode)) {
        throw Errors.validation(
          `"${label}" is an approving permission and can only be assigned to office officer roles.`,
          [{ field: 'permissions', message: `${code} is not allowed for ${roleCode}.` }]
        );
      }
      if (roleCode === ROLE_CODE.STUDENT) {
        throw Errors.validation(
          `Students cannot receive staff or administrative permission "${label}".`,
          [{ field: 'permissions', message: `${code} is not allowed for students.` }]
        );
      }
      const meta = getPermissionMeta(code);
      if (meta?.allowedFamilies?.includes('PLATFORM')) {
        throw Errors.validation(
          `"${label}" is a platform permission and can only be assigned to System Administrator.`,
          [{ field: 'permissions', message: `${code} is restricted to System Administrator.` }]
        );
      }
      if (meta?.allowedFamilies?.includes('COLLEGE') && !meta.allowedFamilies.includes('OFFICE_OFFICERS')) {
        throw Errors.validation(
          `"${label}" is a college management permission and can only be assigned to College Administrator.`,
          [{ field: 'permissions', message: `${code} is restricted to College Administrator.` }]
        );
      }
      throw Errors.validation(
        `"${label}" cannot be assigned to this role.`,
        [{ field: 'permissions', message: `${code} is not permitted on ${roleCode}.` }]
      );
    }
  }

  // 5. System Admin permanent core/self-lockout guard
  if (roleCode === ROLE_CODE.SYSTEM_ADMIN) {
    for (const lockedCode of SYSTEM_ADMIN_LOCKED_PERMISSIONS) {
      if (!requestedSet.has(lockedCode)) {
        throw Errors.validation(getSystemAdminLockReason(lockedCode), [
          { field: 'permissions', message: `${lockedCode} is required on System Administrator.` },
        ]);
      }
    }
  }

  // 5a. College Admin core dashboard/monitoring guard
  if (roleCode === ROLE_CODE.COLLEGE_ADMIN) {
    for (const lockedCode of COLLEGE_ADMIN_LOCKED_PERMISSIONS) {
      if (!requestedSet.has(lockedCode)) {
        throw Errors.validation(getCollegeAdminLockReason(lockedCode), [
          { field: 'permissions', message: `${lockedCode} is required on College Administrator.` },
        ]);
      }
    }
  }

  // 5b. Student core-flow lockout guard
  if (roleCode === ROLE_CODE.STUDENT) {
    for (const lockedCode of STUDENT_LOCKED_PERMISSIONS) {
      if (!requestedSet.has(lockedCode)) {
        const label = getPermissionMeta(lockedCode)?.label || lockedCode;
        throw Errors.validation(
          `Student must keep "${label}" so students can always submit and track their clearance requests.`,
          [{ field: 'permissions', message: `${lockedCode} is required on Student.` }]
        );
      }
    }
  }

  // 6. Strand guard (Addition #1): block removing APPROVE_RETURN_TASK or VIEW_TASK_QUEUE
  // when active workflows depend on the role or officers of this role have open tasks.
  if (openTaskCount > 0 || activeWorkflowCount > 0) {
    for (const guardedCode of WORKFLOW_STRAND_GUARD_PERMISSIONS) {
      if (currentSet.has(guardedCode) && !requestedSet.has(guardedCode)) {
        const label = getPermissionMeta(guardedCode)?.label || guardedCode;
        const reason = buildStrandReason(label, { openTaskCount, activeWorkflowCount });
        throw Errors.conflict('ROLE_PERMISSION_STRAND_GUARD', reason);
      }
    }
  }

  // 6b. Lost ID payment verification strand guard
  if (activeLostIdWorkflows > 0 || openPaymentCount > 0) {
    const paymentPermCode =
      roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER
        ? 'VERIFY_PAYMENT_1'
        : roleCode === ROLE_CODE.REGISTRAR_OFFICER
          ? 'VERIFY_PAYMENT_2'
          : null;
    if (paymentPermCode && currentSet.has(paymentPermCode) && !requestedSet.has(paymentPermCode)) {
      const label = getPermissionMeta(paymentPermCode)?.label || paymentPermCode;
      const reason = buildLostIdPaymentStrandReason(label, {
        activeLostIdWorkflows,
        openPaymentCount,
      });
      throw Errors.conflict('ROLE_PERMISSION_STRAND_GUARD', reason);
    }
  }

  // 7. No active/editable role may be left with zero active permissions
  const availableAfter = requestedUnique.filter(
    (code) => !NOT_YET_AVAILABLE_SET.has(code) && !RETIRED_SET.has(code)
  );
  if (availableAfter.length === 0) {
    throw Errors.validation(
      'This role must keep at least one active permission so signed-in users can continue to work.',
      [{ field: 'permissions', message: 'Select at least one active permission.' }]
    );
  }

  const added = requestedUnique.filter((c) => !currentSet.has(c)).sort();
  const removed = [...currentSet].filter((c) => !requestedSet.has(c)).sort();

  return {
    normalizedCodes: requestedUnique.sort(),
    added,
    removed,
    nextIsApproving: requestedUnique.some((c) => APPROVING_SET.has(c)),
  };
}

async function loadRoleRuntimeMetrics(db, roleId = null) {
  const whereRole = roleId ? 'WHERE r.role_id = ?' : '';
  const params = roleId ? [roleId] : [];

  const [userCounts] = await db.query(
    `SELECT r.role_id, COUNT(DISTINCT ra.user_id) AS active_users
       FROM role r
       LEFT JOIN v_active_role_assignment ra ON ra.role_code = r.role_code
       ${whereRole}
      GROUP BY r.role_id`,
    params
  );

  const [workflowCounts] = await db.query(
    `SELECT r.role_id, COUNT(DISTINCT wd.workflow_id) AS active_workflows
       FROM role r
       LEFT JOIN office_type ot ON ot.default_role_id = r.role_id
       LEFT JOIN workflow_stage ws
         ON ws.responsible_role_id = r.role_id OR ws.office_type_id = ot.office_type_id
       LEFT JOIN workflow_definition wd
         ON wd.workflow_id = ws.workflow_id AND wd.status = 'ACTIVE'
       ${whereRole}
      GROUP BY r.role_id`,
    params
  );

  const [openTaskCounts] = await db.query(
    `SELECT r.role_id, COUNT(DISTINCT ct.task_id) AS open_tasks
       FROM role r
       LEFT JOIN office_type ot ON ot.default_role_id = r.role_id
       LEFT JOIN workflow_stage ws
         ON ws.responsible_role_id = r.role_id OR ws.office_type_id = ot.office_type_id
       LEFT JOIN clearance_task ct
         ON ct.stage_id = ws.stage_id
        AND ct.task_status IN ('WAITING', 'PENDING')
       ${whereRole}
      GROUP BY r.role_id`,
    params
  );

  const [lostIdWfRows] = await db.query(
    `SELECT COUNT(DISTINCT wd.workflow_id) AS cnt
       FROM workflow_definition wd
       JOIN form_type ft ON ft.form_type_id = wd.form_type_id
      WHERE ft.type_code = 'LOST_ID'
        AND wd.status = 'ACTIVE'`
  );
  const activeLostIdWorkflows = Number(lostIdWfRows?.[0]?.cnt ?? 0);

  const [openPaymentRows] = await db.query(
    `SELECT pr.payment_code, COUNT(*) AS cnt
       FROM payment_record pr
       JOIN clearance_request cr ON cr.request_id = pr.request_id
      WHERE pr.verification_status IN ('AWAITING_EVIDENCE', 'SUBMITTED')
        AND cr.status IN ('IN_REVIEW', 'RETURNED')
      GROUP BY pr.payment_code`
  );
  const openPaymentsByCode = new Map(
    openPaymentRows.map((r) => [r.payment_code, Number(r.cnt || 0)])
  );

  const activeUsersByRole = new Map(userCounts.map((r) => [Number(r.role_id), Number(r.active_users || 0)]));
  const workflowsByRole = new Map(
    workflowCounts.map((r) => [Number(r.role_id), Number(r.active_workflows || 0)])
  );
  const openTasksByRole = new Map(
    openTaskCounts.map((r) => [Number(r.role_id), Number(r.open_tasks || 0)])
  );

  return {
    activeUsersByRole,
    workflowsByRole,
    openTasksByRole,
    activeLostIdWorkflows,
    openPaymentsByCode,
  };
}

function getOpenPaymentCountForRole(roleCode, openPaymentsByCode) {
  if (roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER) {
    return openPaymentsByCode.get('WOREDA_POLICE') || 0;
  }
  if (roleCode === ROLE_CODE.REGISTRAR_OFFICER) {
    return openPaymentsByCode.get('ID_REPLACEMENT') || 0;
  }
  return 0;
}

function serializeRoleRow({
  roleRow,
  customTitle,
  assignedPermEntries,
  activeUserCount,
  openTaskCount,
  activeWorkflowCount,
  activeLostIdWorkflows = 0,
  openPaymentCount = 0,
  allCatalogCodes,
}) {
  const familyKey = getRoleFamily(roleRow.role_code);
  const familyLabel = ROLE_FAMILY[familyKey]?.label || 'Office officers';
  const defaultPermissions = getDefaultPermissionsForRole(roleRow.role_code)
    .filter((code) => !RETIRED_SET.has(code))
    .sort();
  const currentCodes = assignedPermEntries.map((p) => p.code).sort();
  const isCustomized =
    currentCodes.length !== defaultPermissions.length ||
    currentCodes.some((code, idx) => code !== defaultPermissions[idx]);

  const constraints = buildRoleConstraints({
    roleCode: roleRow.role_code,
    currentPermissionCodes: currentCodes,
    openTaskCount,
    activeWorkflowCount,
    activeLostIdWorkflows,
    openPaymentCount,
    allCatalogCodes,
  });

  return {
    roleId: Number(roleRow.role_id),
    roleCode: roleRow.role_code,
    defaultTitle: roleRow.default_title,
    displayTitle: customTitle || roleRow.default_title,
    family: familyKey,
    familyLabel,
    isApproving: Boolean(roleRow.is_approving),
    permissionsVersion: Number(roleRow.permissions_version ?? 1),
    updatedAt: roleRow.updated_at ? new Date(roleRow.updated_at).toISOString() : null,
    activeUserCount,
    openTaskCount,
    activeWorkflowCount,
    isCustomized,
    defaultPermissions,
    permissions: [...assignedPermEntries].sort(sortByCategoryAndLabel),
    constraints,
  };
}

export async function getRolePermissionMatrixEnriched({ db = getPool(), env = null } = {}) {
  const [roleRows] = await db.query(
    `SELECT r.role_id, r.role_code, r.default_title, r.is_approving, r.is_pilot,
            r.permissions_version, r.updated_at,
            rt.title AS custom_title
       FROM role r
       LEFT JOIN role_title rt
         ON rt.role_id = r.role_id AND rt.college_id IS NULL AND rt.language = 'en'
      ORDER BY r.role_id`
  );

  const [permRows] = await db.query(
    `SELECT permission_id, permission_code, description
       FROM permission
      ORDER BY permission_code`
  );

  const [linkRows] = await db.query(
    `SELECT rp.role_id, p.permission_code, p.description
       FROM role_permission rp
       JOIN permission p ON p.permission_id = rp.permission_id
      ORDER BY p.permission_code`
  );

  const {
    activeUsersByRole,
    workflowsByRole,
    openTasksByRole,
    activeLostIdWorkflows,
    openPaymentsByCode,
  } = await loadRoleRuntimeMetrics(db);

  const permissionsCatalog = permRows
    .filter((p) => !RETIRED_SET.has(p.permission_code))
    .map(formatPermissionEntry)
    .sort(sortByCategoryAndLabel);

  const allCatalogCodes = permissionsCatalog.map((p) => p.code);

  const byRole = new Map();
  for (const link of linkRows) {
    if (RETIRED_SET.has(link.permission_code)) continue;
    const roleId = Number(link.role_id);
    const list = byRole.get(roleId) || [];
    list.push(formatPermissionEntry(link));
    byRole.set(roleId, list);
  }

  const roles = roleRows.map((r) => {
    const roleId = Number(r.role_id);
    return serializeRoleRow({
      roleRow: r,
      customTitle: r.custom_title || null,
      assignedPermEntries: byRole.get(roleId) || [],
      activeUserCount: activeUsersByRole.get(roleId) || 0,
      openTaskCount: openTasksByRole.get(roleId) || 0,
      activeWorkflowCount: workflowsByRole.get(roleId) || 0,
      activeLostIdWorkflows,
      openPaymentCount: getOpenPaymentCountForRole(r.role_code, openPaymentsByCode),
      allCatalogCodes,
    });
  });

  const families = Object.values(ROLE_FAMILY).sort((a, b) => a.order - b.order);
  const categories = Object.values(PERMISSION_CATEGORY).sort((a, b) => a.order - b.order);

  const activeEnv = env || getEnv();
  return {
    enforcementMode: activeEnv.PERMISSIONS_ENFORCEMENT === 'database' ? 'database' : 'legacy',
    families,
    categories,
    permissions: permissionsCatalog,
    roles,
  };
}

async function applyRolePermissionChange(
  auth,
  roleId,
  { targetCodesProvider, permissionsVersion, reason = null, auditAction },
  { db = getPool() } = {}
) {
  if (!Number.isInteger(roleId) || roleId <= 0) {
    throw Errors.notFound('Role not found.');
  }

  const result = await withTransaction(async (conn) => {
    const [[roleRow]] = await conn.query(
      `SELECT r.role_id, r.role_code, r.default_title, r.is_approving, r.is_pilot,
              r.permissions_version, r.updated_at,
              rt.title AS custom_title
         FROM role r
         LEFT JOIN role_title rt
           ON rt.role_id = r.role_id AND rt.college_id IS NULL AND rt.language = 'en'
        WHERE r.role_id = ?
        FOR UPDATE`,
      [roleId]
    );
    if (!roleRow) {
      throw Errors.notFound('Role not found.');
    }

    const currentVersion = Number(roleRow.permissions_version ?? 1);
    if (Number(permissionsVersion) !== currentVersion) {
      throw Errors.conflict(
        'ROLE_VERSION_CONFLICT',
        'This role was updated by another administrator. Refresh to view the latest permissions before saving.'
      );
    }

    const [allPermRows] = await conn.query(
      'SELECT permission_id, permission_code, description FROM permission'
    );
    const permIdByCode = new Map(allPermRows.map((p) => [p.permission_code, Number(p.permission_id)]));
    const permRowByCode = new Map(allPermRows.map((p) => [p.permission_code, p]));
    const allCatalogCodes = allPermRows
      .filter((p) => !RETIRED_SET.has(p.permission_code))
      .map((p) => p.permission_code);

    const [currentLinkRows] = await conn.query(
      `SELECT p.permission_code
         FROM role_permission rp
         JOIN permission p ON p.permission_id = rp.permission_id
        WHERE rp.role_id = ?`,
      [roleId]
    );
    const currentCodes = currentLinkRows
      .map((r) => r.permission_code)
      .filter((code) => !RETIRED_SET.has(code));

    const {
      activeUsersByRole,
      workflowsByRole,
      openTasksByRole,
      activeLostIdWorkflows,
      openPaymentsByCode,
    } = await loadRoleRuntimeMetrics(conn, roleId);
    const activeUserCount = activeUsersByRole.get(roleId) || 0;
    const activeWorkflowCount = workflowsByRole.get(roleId) || 0;
    const openTaskCount = openTasksByRole.get(roleId) || 0;
    const openPaymentCount = getOpenPaymentCountForRole(roleRow.role_code, openPaymentsByCode);

    const requestedCodes = targetCodesProvider(roleRow.role_code, currentCodes, allCatalogCodes);

    const { normalizedCodes, added, removed, nextIsApproving } = validateRolePermissionUpdate({
      roleCode: roleRow.role_code,
      currentPermissionCodes: currentCodes,
      requestedPermissionCodes: requestedCodes,
      knownPermissionCodes: [...permIdByCode.keys()],
      openTaskCount,
      activeWorkflowCount,
      activeLostIdWorkflows,
      openPaymentCount,
    });

    if (added.length === 0 && removed.length === 0) {
      const assignedPermEntries = currentCodes
        .map((c) => permRowByCode.get(c))
        .filter(Boolean)
        .map(formatPermissionEntry);
      return {
        changed: false,
        added: [],
        removed: [],
        role: serializeRoleRow({
          roleRow,
          customTitle: roleRow.custom_title || null,
          assignedPermEntries,
          activeUserCount,
          openTaskCount,
          activeWorkflowCount,
          activeLostIdWorkflows,
          openPaymentCount,
          allCatalogCodes,
        }),
      };
    }

    if (removed.length > 0) {
      const removedIds = removed.map((c) => permIdByCode.get(c)).filter(Boolean);
      if (removedIds.length > 0) {
        await conn.query(
          `DELETE FROM role_permission
            WHERE role_id = ?
              AND permission_id IN (?)`,
          [roleId, removedIds]
        );
      }
    }

    // Also strip any stray retired permissions if somehow still linked
    for (const retiredCode of RETIRED_PERMISSIONS) {
      const retiredId = permIdByCode.get(retiredCode);
      if (retiredId) {
        await conn.query(
          'DELETE FROM role_permission WHERE role_id = ? AND permission_id = ?',
          [roleId, retiredId]
        );
      }
    }

    for (const addedCode of added) {
      const pid = permIdByCode.get(addedCode);
      if (pid) {
        await conn.query(
          'INSERT IGNORE INTO role_permission (role_id, permission_id) VALUES (?, ?)',
          [roleId, pid]
        );
      }
    }

    const nextVersion = currentVersion + 1;
    await conn.query(
      `UPDATE role
          SET is_approving = ?,
              permissions_version = ?,
              updated_at = CURRENT_TIMESTAMP(3)
        WHERE role_id = ?`,
      [nextIsApproving ? 1 : 0, nextVersion, roleId]
    );

    const [[updatedRoleRow]] = await conn.query(
      `SELECT r.role_id, r.role_code, r.default_title, r.is_approving, r.is_pilot,
              r.permissions_version, r.updated_at,
              rt.title AS custom_title
         FROM role r
         LEFT JOIN role_title rt
           ON rt.role_id = r.role_id AND rt.college_id IS NULL AND rt.language = 'en'
        WHERE r.role_id = ?`,
      [roleId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: auditAction,
        entityType: 'ROLE',
        entityId: roleId,
        detail: {
          roleCode: roleRow.role_code,
          roleTitle: roleRow.custom_title || roleRow.default_title,
          beforePermissions: [...currentCodes].sort(),
          afterPermissions: normalizedCodes,
          addedPermissions: added,
          removedPermissions: removed,
          previousVersion: currentVersion,
          nextVersion,
          isApprovingBefore: Boolean(roleRow.is_approving),
          isApprovingAfter: nextIsApproving,
          ...(reason ? { reason } : {}),
        },
      },
      { db: conn }
    );

    const assignedPermEntries = normalizedCodes
      .map((c) => permRowByCode.get(c))
      .filter(Boolean)
      .map(formatPermissionEntry);

    return {
      changed: true,
      added,
      removed,
      role: serializeRoleRow({
        roleRow: updatedRoleRow,
        customTitle: updatedRoleRow.custom_title || null,
        assignedPermEntries,
        activeUserCount,
        openTaskCount,
        activeWorkflowCount,
        activeLostIdWorkflows,
        openPaymentCount,
        allCatalogCodes,
      }),
    };
  }, { pool: db });

  if (result.changed) {
    invalidatePermissionCache();
  }

  return result;
}

export async function updateRolePermissions(
  auth,
  roleId,
  { permissions, permissionsVersion, reason = null },
  opts = {}
) {
  return applyRolePermissionChange(
    auth,
    roleId,
    {
      targetCodesProvider: () => permissions,
      permissionsVersion,
      reason,
      auditAction: 'ROLE_PERMISSIONS_UPDATED',
    },
    opts
  );
}

export async function resetRolePermissionsToDefault(
  auth,
  roleId,
  { permissionsVersion, reason = null },
  opts = {}
) {
  return applyRolePermissionChange(
    auth,
    roleId,
    {
      targetCodesProvider: (roleCode, _currentCodes, allCatalogCodes) => {
        const known = new Set(allCatalogCodes);
        return getDefaultPermissionsForRole(roleCode).filter((code) => known.has(code));
      },
      permissionsVersion,
      reason,
      auditAction: 'ROLE_PERMISSIONS_RESET',
    },
    opts
  );
}
