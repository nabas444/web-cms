import { Errors, ERROR_CODES } from '../utils/errors.js';

/**
 * Shared office assignment and strand-protection rules used by both
 * College Administrators and System Administrators (Fix 11).
 */

/**
 * Ensures an officer move stays within the exact same office type / role.
 * Moving an officer to an office with a different office type requires
 * System Admin Change Role, never an office move.
 */
export function assertOfficerMatchesTargetOfficeType({
  sourceOfficeTypeId,
  sourceRoleId,
  targetOfficeTypeId,
  targetRoleId,
}) {
  if (
    Number(sourceOfficeTypeId) !== Number(targetOfficeTypeId) ||
    Number(sourceRoleId) !== Number(targetRoleId)
  ) {
    throw Errors.validation(
      'This officer role does not match the target office type. A System Administrator must change the officer role first.',
      [{ field: 'targetOfficeId', message: 'Target office type must match the officer role.' }]
    );
  }
}

/**
 * Checks whether removing/moving/deactivating an officer would leave an office
 * with open (PENDING/WAITING) clearance tasks and zero active officers.
 *
 * If a valid replacementUserId is supplied (and will be assigned in the same transaction),
 * the office is not stranded.
 */
export async function assertOfficeNotStranded(
  conn,
  officeId,
  { excludingAssignmentId = null, excludingUserId = null, replacementUserId = null } = {}
) {
  const [[openRow]] = await conn.query(
    "SELECT COUNT(*) AS cnt FROM clearance_task WHERE office_id = ? AND task_status IN ('PENDING','WAITING')",
    [officeId]
  );
  const openTasks = Number(openRow?.cnt ?? 0);
  if (openTasks === 0) {
    return { openTasks: 0, remainingOfficers: null };
  }

  const where = [
    'ra.office_id = ?',
    "ra.status = 'ACTIVE'",
    "u.status = 'ACTIVE'",
  ];
  const params = [officeId];
  if (excludingAssignmentId) {
    where.push('ra.assignment_id <> ?');
    params.push(Number(excludingAssignmentId));
  }
  if (excludingUserId) {
    where.push('ra.user_id <> ?');
    params.push(Number(excludingUserId));
  }

  const [[activeRow]] = await conn.query(
    `SELECT COUNT(DISTINCT ra.user_id) AS cnt
       FROM role_assignment ra
       JOIN user_account u ON u.user_id = ra.user_id
      WHERE ${where.join(' AND ')}`,
    params
  );
  const remainingOfficers = Number(activeRow?.cnt ?? 0);

  if (remainingOfficers === 0 && !replacementUserId) {
    throw Errors.conflict(
      'OFFICE_WOULD_BE_STRANDED',
      `Cannot complete this action: the office has ${openTasks} open clearance task${
        openTasks === 1 ? '' : 's'
      } and no other active officer. Assign a replacement officer first or choose a replacement.`
    );
  }

  return { openTasks, remainingOfficers };
}

/**
 * Releases any open tasks directly claimed by/assigned to the departing officer
 * back to the office pool (officer_id = NULL) so remaining office officers can process them.
 */
export async function releaseOfficerOpenTasksToPool(conn, { officeId = null, userId }) {
  if (!userId) return 0;
  const where = ['officer_id = ?', "task_status IN ('PENDING','WAITING')"];
  const params = [Number(userId)];
  if (officeId) {
    where.push('office_id = ?');
    params.push(Number(officeId));
  }
  const [res] = await conn.query(
    `UPDATE clearance_task SET officer_id = NULL WHERE ${where.join(' AND ')}`,
    params
  );
  return Number(res?.affectedRows ?? 0);
}

/**
 * Validates that an office has no active duplicate in the same scope
 * (COLLEGE: college + office_type + department + title; CROSS_COLLEGE: office_type + title).
 */
export async function assertUniqueOfficeTitle(
  conn,
  { scopeType, collegeId = null, officeTypeId, departmentId = null, title, excludingOfficeId = null }
) {
  const cleanTitle = String(title || '').trim();
  const where = ['office_type_id = ?', 'LOWER(TRIM(title_en)) = LOWER(?)'];
  const params = [Number(officeTypeId), cleanTitle];

  if (scopeType === 'CROSS_COLLEGE') {
    where.push("scope_type = 'CROSS_COLLEGE'");
  } else {
    where.push("scope_type = 'COLLEGE'", 'college_id = ?', 'COALESCE(department_id, 0) = COALESCE(?, 0)');
    params.push(Number(collegeId), departmentId ? Number(departmentId) : null);
  }
  if (excludingOfficeId) {
    where.push('office_id <> ?');
    params.push(Number(excludingOfficeId));
  }

  const [[dup]] = await conn.query(
    `SELECT office_id FROM office WHERE ${where.join(' AND ')} LIMIT 1`,
    params
  );
  if (dup) {
    throw Errors.conflict(
      ERROR_CODES.DUPLICATE_CODE,
      `An office named "${cleanTitle}" already exists for this office type and scope.`,
      [{ field: 'title', message: 'Duplicate office name in this scope.' }]
    );
  }
}
