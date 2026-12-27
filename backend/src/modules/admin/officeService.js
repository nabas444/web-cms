import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import {
  assertOfficeNotStranded,
  assertOfficerMatchesTargetOfficeType,
  assertUniqueOfficeTitle,
  releaseOfficerOpenTasksToPool,
} from '../../services/officeAssignmentRules.js';
import { relativeDate } from '../../utils/dates.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import {
  isExplicitPagination,
  paginatedResult,
  parsePagination,
} from '../../utils/pagination.js';
import { assertNoAdminRegistrarConflict } from '../college/service.js';
import { assertNoStudentStaffConflict } from '../../services/sessionService.js';

export async function listAdminOffices(query = {}) {
  const db = getPool();
  const where = [];
  const params = [];

  if (query.collegeId && query.collegeId !== 'ALL') {
    if (query.collegeId === 'CROSS_COLLEGE') {
      where.push("o.scope_type = 'CROSS_COLLEGE'");
    } else {
      where.push('o.college_id = ?');
      params.push(Number(query.collegeId));
    }
  }
  if (query.officeTypeId && query.officeTypeId !== 'ALL') {
    where.push('o.office_type_id = ?');
    params.push(Number(query.officeTypeId));
  }
  if (query.departmentId && query.departmentId !== 'ALL') {
    if (query.departmentId === 'COLLEGE_WIDE') {
      where.push('o.department_id IS NULL');
    } else {
      where.push('o.department_id = ?');
      params.push(Number(query.departmentId));
    }
  }
  if (query.status && ['ACTIVE', 'INACTIVE'].includes(String(query.status).toUpperCase())) {
    where.push('o.status = ?');
    params.push(String(query.status).toUpperCase());
  }
  if (query.search && String(query.search).trim()) {
    const like = `%${String(query.search).trim()}%`;
    where.push('(o.title_en LIKE ? OR ot.type_code LIKE ? OR c.name_en LIKE ? OR c.code LIKE ? OR d.name_en LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 200,
    maxPageSize: explicit ? 100 : 200,
  });

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const fromClause = `
       FROM office o
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
       LEFT JOIN college c ON c.college_id = o.college_id
       LEFT JOIN department d ON d.department_id = o.department_id
      ${whereSql}`;
  const [rows] = await db.query(
    `SELECT o.office_id, o.college_id, o.office_type_id, o.department_id, o.scope_type,
            o.title_en, o.status, o.is_locked_by_admin, o.deactivated_reason, o.effective_from,
            ot.type_code, ot.default_title_en,
            c.code AS college_code, c.name_en AS college_name,
            d.name_en AS department_name,
            (SELECT COUNT(*) FROM clearance_task ct WHERE ct.office_id = o.office_id AND ct.task_status IN ('PENDING','WAITING')) AS open_tasks
      ${fromClause}
      ORDER BY o.scope_type DESC, c.code ASC, o.title_en ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const officeIds = rows.map((r) => Number(r.office_id));
  const assignmentsByOffice = new Map();
  if (officeIds.length > 0) {
    const [asgnRows] = await db.query(
      `SELECT ra.assignment_id, ra.office_id, ra.user_id, ra.valid_until, ra.status,
              u.full_name, u.university_email, u.photo_file_id,
              r.role_code, r.default_title AS role_title
         FROM role_assignment ra
         JOIN user_account u ON u.user_id = ra.user_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.office_id IN (?) AND ra.status = 'ACTIVE'
        ORDER BY u.full_name ASC`,
      [officeIds]
    );
    for (const a of asgnRows) {
      const oid = Number(a.office_id);
      if (!assignmentsByOffice.has(oid)) assignmentsByOffice.set(oid, []);
      assignmentsByOffice.get(oid).push({
        assignmentId: Number(a.assignment_id),
        userId: Number(a.user_id),
        fullName: a.full_name,
        email: a.university_email,
        photoUrl: a.photo_file_id ? `/api/v1/files/${Number(a.photo_file_id)}` : null,
        roleCode: a.role_code,
        roleTitle: a.role_title,
        validUntil: a.valid_until ? String(a.valid_until).slice(0, 10) : null,
      });
    }
  }

  const items = rows.map((r) => {
    const oid = Number(r.office_id);
    const officers = assignmentsByOffice.get(oid) || [];
    return {
      officeId: oid,
      collegeId: r.college_id ? Number(r.college_id) : null,
      collegeCode: r.college_code ?? null,
      collegeName: r.college_name ?? null,
      officeTypeId: Number(r.office_type_id),
      officeTypeCode: r.type_code,
      departmentId: r.department_id ? Number(r.department_id) : null,
      departmentName: r.department_name ?? null,
      scopeType: r.scope_type,
      title: r.title_en,
      status: r.status,
      isLockedByAdmin: Boolean(r.is_locked_by_admin),
      deactivatedReason: r.deactivated_reason ?? null,
      effectiveFrom: r.effective_from ? String(r.effective_from).slice(0, 10) : null,
      openTasks: Number(r.open_tasks ?? 0),
      officerCount: officers.length,
      officers,
    };
  });

  if (explicit) {
    const [[countRow]] = await db.query(`SELECT COUNT(*) AS total ${fromClause}`, params);
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function getAdminOfficeLookups() {
  const db = getPool();
  const [[colleges], [departments], [officeTypes], [eligibleUsers], [activeAsgns]] =
    await Promise.all([
      db.query("SELECT college_id, code, name_en FROM college WHERE status = 'ACTIVE' ORDER BY code"),
      db.query(
        "SELECT department_id, college_id, name_en FROM department WHERE status = 'ACTIVE' ORDER BY name_en"
      ),
      db.query('SELECT office_type_id, type_code, default_title_en FROM office_type ORDER BY default_title_en'),
      db.query(
        `SELECT DISTINCT u.user_id, u.full_name, u.university_email, u.status AS user_status,
                (SELECT ra.college_id
                   FROM role_assignment ra
                  WHERE ra.user_id = u.user_id AND ra.college_id IS NOT NULL
                  ORDER BY ra.status = 'ACTIVE' DESC, ra.assignment_id DESC
                  LIMIT 1) AS college_id
           FROM user_account u
          WHERE u.status IN ('ACTIVE', 'INVITED')
            AND NOT EXISTS (SELECT 1 FROM student_profile sp WHERE sp.user_id = u.user_id)
            AND NOT EXISTS (
              SELECT 1 FROM role_assignment ra
                JOIN role r ON r.role_id = ra.role_id
               WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE'
                 AND r.role_code IN ('ROLE_SYSTEM_ADMIN', 'ROLE_STUDENT')
            )
          ORDER BY u.full_name ASC`
      ),
      db.query(
        `SELECT ra.assignment_id, ra.user_id, ra.office_id, ra.college_id, ra.scope_type,
                r.role_code, r.default_title AS role_title,
                o.title_en AS office_title, o.office_type_id, ot.type_code AS office_type_code,
                c.code AS college_code
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
           LEFT JOIN office o ON o.office_id = ra.office_id
           LEFT JOIN office_type ot ON ot.office_type_id = o.office_type_id
           LEFT JOIN college c ON c.college_id = COALESCE(o.college_id, ra.college_id)
          WHERE ra.status = 'ACTIVE'
            AND r.role_code NOT IN ('ROLE_SYSTEM_ADMIN', 'ROLE_STUDENT')
          ORDER BY ra.assignment_id ASC`
      ),
    ]);

  const collegeCodeById = new Map(colleges.map((c) => [Number(c.college_id), c.code]));
  const asgnByUser = new Map();
  const isCollegeAdminSet = new Set();
  for (const a of activeAsgns) {
    const uid = Number(a.user_id);
    if (a.role_code === ROLE_CODE.COLLEGE_ADMIN) {
      isCollegeAdminSet.add(uid);
      continue;
    }
    if (!a.office_id) continue;
    if (!asgnByUser.has(uid)) asgnByUser.set(uid, []);
    asgnByUser.get(uid).push({
      assignmentId: Number(a.assignment_id),
      officeId: Number(a.office_id),
      officeTitle: a.office_title || 'Office',
      officeTypeId: a.office_type_id ? Number(a.office_type_id) : null,
      officeTypeCode: a.office_type_code || null,
      collegeId: a.college_id ? Number(a.college_id) : null,
      collegeCode: a.college_code || null,
      scopeType: a.scope_type,
      roleCode: a.role_code,
      roleTitle: a.role_title,
    });
  }

  return {
    colleges: colleges.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
    })),
    departments: departments.map((d) => ({
      departmentId: Number(d.department_id),
      collegeId: Number(d.college_id),
      name: d.name_en,
    })),
    officeTypes: officeTypes.map((ot) => ({
      officeTypeId: Number(ot.office_type_id),
      typeCode: ot.type_code,
      defaultTitle: ot.default_title_en,
    })),
    eligibleOfficers: eligibleUsers.map((u) => {
      const uid = Number(u.user_id);
      const activeOfficeAssignments = asgnByUser.get(uid) || [];
      const cid = u.college_id ? Number(u.college_id) : null;
      return {
        userId: uid,
        fullName: u.full_name,
        email: u.university_email,
        userStatus: u.user_status,
        collegeId: cid,
        collegeCode: cid ? collegeCodeById.get(cid) || null : null,
        isCollegeAdmin: isCollegeAdminSet.has(uid),
        activeAssignments: activeOfficeAssignments,
      };
    }),
  };
}

export async function createAdminOffice(
  auth,
  {
    scopeType = 'COLLEGE',
    collegeId = null,
    officeTypeId,
    departmentId = null,
    title,
    isLockedByAdmin = true,
  }
) {
  const resolvedScope = scopeType === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'COLLEGE';
  return withTransaction(async (conn) => {
    let col = null;
    let resolvedCollegeId = null;
    let resolvedDeptId = null;

    if (resolvedScope === 'COLLEGE') {
      if (!collegeId) {
        throw Errors.validation('Select a college for a college-scoped office.', [
          { field: 'collegeId', message: 'College is required.' },
        ]);
      }
      const [[colRow]] = await conn.query(
        'SELECT college_id, code, name_en FROM college WHERE college_id = ? LIMIT 1',
        [collegeId]
      );
      if (!colRow) throw Errors.notFound('College not found.');
      col = colRow;
      resolvedCollegeId = Number(colRow.college_id);
    }

    const [[ot]] = await conn.query(
      'SELECT office_type_id, type_code FROM office_type WHERE office_type_id = ? LIMIT 1',
      [officeTypeId]
    );
    if (!ot) {
      throw Errors.validation('Selected office type does not exist.', [
        { field: 'officeTypeId', message: 'Invalid office type.' },
      ]);
    }

    if (resolvedScope === 'COLLEGE' && departmentId) {
      const [[dept]] = await conn.query(
        'SELECT department_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
        [departmentId, resolvedCollegeId]
      );
      if (!dept) {
        throw Errors.validation('Selected department does not belong to that college.', [
          { field: 'departmentId', message: 'Department must belong to the selected college.' },
        ]);
      }
      resolvedDeptId = Number(dept.department_id);
    }

    const cleanTitle = String(title || '').trim();
    await assertUniqueOfficeTitle(conn, {
      scopeType: resolvedScope,
      collegeId: resolvedCollegeId,
      officeTypeId,
      departmentId: resolvedDeptId,
      title: cleanTitle,
    });

    const effectiveFrom = relativeDate(0);
    const lockedInt = resolvedScope === 'CROSS_COLLEGE' ? 1 : isLockedByAdmin ? 1 : 0;
    const [ins] = await conn.query(
      `INSERT INTO office
         (college_id, office_type_id, department_id, title_en, scope_type, status, is_locked_by_admin, effective_from, created_by)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
      [
        resolvedCollegeId,
        officeTypeId,
        resolvedDeptId,
        cleanTitle,
        resolvedScope,
        lockedInt,
        effectiveFrom,
        auth.userId,
      ]
    );
    const officeId = Number(ins.insertId);

    // When a System Admin creates a university-wide (CROSS_COLLEGE) Library office
    // (e.g., Kennedy Library / Library Chief of Circulation), automatically ensure its
    // cross-college routing rules exist for Lost ID, Graduate, and 6 Kilo UG/Evening
    // if no active cross-college Library rule already covers them.
    if (resolvedScope === 'CROSS_COLLEGE' && ot.type_code === 'LIBRARY') {
      const defaultLibraryScopes = [
        ['LOST_ID', 'ALL_COLLEGES', null],
        ['GRADUATE', 'ALL_COLLEGES', null],
        ['UNDERGRADUATE', 'CAMPUS', '6 Kilo'],
        ['EVENING', 'CAMPUS', '6 Kilo'],
      ];
      const [formRows] = await conn.query(
        "SELECT form_type_id, type_code FROM form_type WHERE type_code IN ('LOST_ID','GRADUATE','UNDERGRADUATE','EVENING')"
      );
      const formIdByCode = new Map(formRows.map((f) => [f.type_code, Number(f.form_type_id)]));
      for (const [fCode, appliesTo, campus] of defaultLibraryScopes) {
        const ftId = formIdByCode.get(fCode);
        if (!ftId) continue;
        const [[existingRule]] = await conn.query(
          `SELECT scope_id
             FROM cross_college_scope
            WHERE form_type_id = ?
              AND office_type_id = ?
              AND applies_to = ?
              AND COALESCE(campus, '') = COALESCE(?, '')
              AND status = 'ACTIVE'
            LIMIT 1`,
          [ftId, officeTypeId, appliesTo, campus]
        );
        if (!existingRule) {
          await conn.query(
            `INSERT INTO cross_college_scope (office_id, form_type_id, office_type_id, applies_to, campus, status)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE')`,
            [officeId, ftId, officeTypeId, appliesTo, campus]
          );
        }
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: resolvedCollegeId,
        action: 'OFFICE_CREATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: {
          before: null,
          after: {
            officeId,
            scopeType: resolvedScope,
            collegeId: resolvedCollegeId,
            collegeCode: col?.code || null,
            officeTypeId,
            officeTypeCode: ot.type_code,
            departmentId: resolvedDeptId,
            title: cleanTitle,
            status: 'ACTIVE',
            isLockedByAdmin: Boolean(lockedInt),
            effectiveFrom,
          },
        },
      },
      { db: conn }
    );

    return {
      officeId,
      scopeType: resolvedScope,
      collegeId: resolvedCollegeId,
      title: cleanTitle,
      status: 'ACTIVE',
      isLockedByAdmin: Boolean(lockedInt),
      effectiveFrom,
    };
  });
}

export async function updateAdminOffice(
  auth,
  officeId,
  { scopeType, collegeId, officeTypeId, title, departmentId, isLockedByAdmin }
) {
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT office_id, college_id, office_type_id, scope_type, department_id, title_en, status, is_locked_by_admin FROM office WHERE office_id = ? LIMIT 1 FOR UPDATE',
      [officeId]
    );
    if (!row) throw Errors.notFound('Office not found.');

    const nextScope = scopeType || row.scope_type;
    const nextCollegeId =
      nextScope === 'CROSS_COLLEGE'
        ? null
        : collegeId !== undefined
          ? collegeId
            ? Number(collegeId)
            : null
          : row.college_id
            ? Number(row.college_id)
            : null;
    const nextOfficeTypeId =
      officeTypeId !== undefined ? Number(officeTypeId) : Number(row.office_type_id);
    const nextTitle = title !== undefined ? String(title).trim() : row.title_en;
    const nextLocked =
      nextScope === 'CROSS_COLLEGE'
        ? 1
        : isLockedByAdmin !== undefined
          ? isLockedByAdmin
            ? 1
            : 0
          : Number(row.is_locked_by_admin);

    if (nextScope === 'COLLEGE' && !nextCollegeId) {
      throw Errors.validation('Select a college for a college-scoped office.', [
        { field: 'collegeId', message: 'College is required.' },
      ]);
    }

    const structuralChange =
      nextScope !== row.scope_type ||
      Number(nextCollegeId || 0) !== Number(row.college_id || 0) ||
      nextOfficeTypeId !== Number(row.office_type_id);

    if (structuralChange) {
      const [[openRow]] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM clearance_task WHERE office_id = ? AND task_status IN ('PENDING','WAITING')",
        [officeId]
      );
      if (Number(openRow?.cnt ?? 0) > 0) {
        throw Errors.conflict(
          ERROR_CODES.OFFICE_HAS_OPEN_TASKS,
          'Cannot change office scope, college, or office type while open clearance tasks remain in this office.'
        );
      }
    }

    if (nextScope === 'COLLEGE') {
      const [[colRow]] = await conn.query(
        'SELECT college_id FROM college WHERE college_id = ? LIMIT 1',
        [nextCollegeId]
      );
      if (!colRow) throw Errors.notFound('Selected college not found.');
    }

    const [[otRow]] = await conn.query(
      `SELECT ot.office_type_id, ot.default_role_id, r.role_code
         FROM office_type ot
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE ot.office_type_id = ?
        LIMIT 1`,
      [nextOfficeTypeId]
    );
    if (!otRow) {
      throw Errors.validation('Selected office type does not exist.', [
        { field: 'officeTypeId', message: 'Invalid office type.' },
      ]);
    }

    let nextDeptId =
      nextScope === 'CROSS_COLLEGE'
        ? null
        : row.department_id && Number(nextCollegeId) === Number(row.college_id)
          ? Number(row.department_id)
          : null;
    if (nextScope === 'COLLEGE' && departmentId !== undefined) {
      if (departmentId === null) {
        nextDeptId = null;
      } else {
        const [[dept]] = await conn.query(
          'SELECT department_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
          [departmentId, nextCollegeId]
        );
        if (!dept) {
          throw Errors.validation('Selected department does not belong to this office college.');
        }
        nextDeptId = Number(dept.department_id);
      }
    }

    await assertUniqueOfficeTitle(conn, {
      scopeType: nextScope,
      collegeId: nextCollegeId,
      officeTypeId: nextOfficeTypeId,
      departmentId: nextDeptId,
      title: nextTitle,
      excludingOfficeId: officeId,
    });

    await conn.query(
      `UPDATE office
          SET scope_type = ?, college_id = ?, office_type_id = ?, title_en = ?, department_id = ?, is_locked_by_admin = ?
        WHERE office_id = ?`,
      [nextScope, nextCollegeId, nextOfficeTypeId, nextTitle, nextDeptId, nextLocked, officeId]
    );

    if (structuralChange) {
      const raScope = nextScope === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
      const [officeAssignments] = await conn.query(
        "SELECT assignment_id, user_id FROM role_assignment WHERE office_id = ? AND status = 'ACTIVE'",
        [officeId]
      );
      for (const a of officeAssignments) {
        const [otherRoles] = await conn.query(
          `SELECT r.role_code
             FROM role_assignment ra
             JOIN role r ON r.role_id = ra.role_id
            WHERE ra.user_id = ? AND ra.status = 'ACTIVE' AND ra.assignment_id <> ?`,
          [a.user_id, a.assignment_id]
        );
        assertNoAdminRegistrarConflict(
          otherRoles.map((x) => x.role_code),
          otRow.role_code
        );
      }
      if (officeAssignments.length > 0) {
        await conn.query(
          `UPDATE role_assignment
              SET role_id = ?, scope_type = ?, college_id = ?
            WHERE office_id = ? AND status = 'ACTIVE'`,
          [otRow.default_role_id, raScope, nextCollegeId, officeId]
        );
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: nextCollegeId,
        action: 'OFFICE_UPDATED',
        entityType: 'OFFICE',
        entityId: Number(officeId),
        detail: {
          before: {
            scopeType: row.scope_type,
            collegeId: row.college_id ? Number(row.college_id) : null,
            officeTypeId: Number(row.office_type_id),
            title: row.title_en,
            departmentId: row.department_id ? Number(row.department_id) : null,
            isLockedByAdmin: Boolean(row.is_locked_by_admin),
            status: row.status,
          },
          after: {
            scopeType: nextScope,
            collegeId: nextCollegeId,
            officeTypeId: nextOfficeTypeId,
            title: nextTitle,
            departmentId: nextDeptId,
            isLockedByAdmin: Boolean(nextLocked),
            status: row.status,
          },
        },
      },
      { db: conn }
    );

    return {
      officeId: Number(officeId),
      scopeType: nextScope,
      collegeId: nextCollegeId,
      officeTypeId: nextOfficeTypeId,
      title: nextTitle,
      departmentId: nextDeptId,
      isLockedByAdmin: Boolean(nextLocked),
    };
  });
}

export async function deactivateAdminOffice(auth, officeId, { reason }) {
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT office_id, college_id, title_en, status, is_locked_by_admin FROM office WHERE office_id = ? LIMIT 1',
      [officeId]
    );
    if (!row) throw Errors.notFound('Office not found.');

    const [[openRow]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM clearance_task WHERE office_id = ? AND task_status IN ('PENDING','WAITING')",
      [officeId]
    );
    if (Number(openRow.cnt) > 0) {
      throw Errors.conflict(
        ERROR_CODES.OFFICE_HAS_OPEN_TASKS,
        'Cannot deactivate an office while it still has open clearance tasks.'
      );
    }

    // System Admin deactivation also locks the office so a College Admin cannot override it (Decision #5)
    await conn.query(
      "UPDATE office SET status = 'INACTIVE', is_locked_by_admin = 1, deactivated_by = ?, deactivated_reason = ? WHERE office_id = ?",
      [auth.userId, reason, officeId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: row.college_id ? Number(row.college_id) : null,
        action: 'OFFICE_DEACTIVATED',
        entityType: 'OFFICE',
        entityId: Number(officeId),
        detail: {
          reason,
          before: {
            title: row.title_en,
            status: row.status,
            isLockedByAdmin: Boolean(row.is_locked_by_admin),
          },
          after: {
            title: row.title_en,
            status: 'INACTIVE',
            isLockedByAdmin: true,
            deactivatedReason: reason,
          },
        },
      },
      { db: conn }
    );

    return {
      officeId: Number(officeId),
      status: 'INACTIVE',
      isLockedByAdmin: true,
      deactivatedReason: reason,
    };
  });
}

export async function reactivateAdminOffice(auth, officeId) {
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT office_id, college_id, title_en, status, deactivated_reason FROM office WHERE office_id = ? LIMIT 1',
      [officeId]
    );
    if (!row) throw Errors.notFound('Office not found.');

    await conn.query(
      "UPDATE office SET status = 'ACTIVE', deactivated_by = NULL, deactivated_reason = NULL WHERE office_id = ?",
      [officeId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: row.college_id ? Number(row.college_id) : null,
        action: 'OFFICE_REACTIVATED',
        entityType: 'OFFICE',
        entityId: Number(officeId),
        detail: {
          before: {
            title: row.title_en,
            status: row.status,
            deactivatedReason: row.deactivated_reason ?? null,
          },
          after: { title: row.title_en, status: 'ACTIVE', deactivatedReason: null },
        },
      },
      { db: conn }
    );

    return { officeId: Number(officeId), status: 'ACTIVE' };
  });
}

export async function assignOfficerToAdminOffice(
  auth,
  officeId,
  { userId, validUntil = null, assignmentMode = 'ADD', replaceAssignmentIds = null, reason = null }
) {
  return withTransaction(async (conn) => {
    const [[office]] = await conn.query(
      `SELECT o.office_id, o.college_id, o.scope_type, o.title_en, o.status,
              ot.default_role_id, r.role_code
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE o.office_id = ?
        LIMIT 1`,
      [officeId]
    );
    if (!office) throw Errors.notFound('Office not found.');
    if (office.status !== 'ACTIVE') {
      throw Errors.validation('Cannot assign an officer to an inactive office.');
    }

    const [[user]] = await conn.query(
      'SELECT user_id, university_email, full_name, status FROM user_account WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!user) throw Errors.notFound('Officer account not found.');
    if (!['ACTIVE', 'INVITED'].includes(user.status)) {
      throw Errors.validation('Cannot assign a suspended or deactivated account.');
    }

    const [[studentRow]] = await conn.query(
      'SELECT user_id FROM student_profile WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (studentRow) {
      throw Errors.validation('Student accounts cannot be assigned to clearing offices.');
    }

    const [allAssignments] = await conn.query(
      `SELECT ra.assignment_id, ra.college_id, ra.office_id, ra.scope_type, ra.status,
              r.role_code, o.title_en AS office_title
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
         LEFT JOIN office o ON o.office_id = ra.office_id
        WHERE ra.user_id = ?
        FOR UPDATE`,
      [userId]
    );
    const activeAssignments = allAssignments.filter((a) => a.status === 'ACTIVE');
    const activeRoles = activeAssignments.map((a) => a.role_code);
    if (activeRoles.includes(ROLE_CODE.SYSTEM_ADMIN) || activeRoles.includes(ROLE_CODE.STUDENT)) {
      throw Errors.validation('System Admin or Student accounts cannot be assigned as office officers.');
    }

    const alreadyAssigned = activeAssignments.some((a) => Number(a.office_id) === Number(officeId));
    if (alreadyAssigned) {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        'This officer is already actively assigned to that office.'
      );
    }

    const replacedAssignments = [];
    let releasedTasksTotal = 0;

    if (assignmentMode === 'TRANSFER') {
      const targetReplaceIds =
        Array.isArray(replaceAssignmentIds) && replaceAssignmentIds.length > 0
          ? new Set(replaceAssignmentIds.map((x) => Number(x)))
          : null;
      const toReplace = activeAssignments.filter(
        (a) =>
          a.office_id !== null &&
          Number(a.office_id) !== Number(officeId) &&
          (!targetReplaceIds || targetReplaceIds.has(Number(a.assignment_id)))
      );

      for (const oldAsgn of toReplace) {
        await assertOfficeNotStranded(conn, Number(oldAsgn.office_id), {
          excludingAssignmentId: Number(oldAsgn.assignment_id),
        });
      }
      for (const oldAsgn of toReplace) {
        const released = await releaseOfficerOpenTasksToPool(conn, {
          officeId: Number(oldAsgn.office_id),
          userId: Number(userId),
        });
        releasedTasksTotal += released;
        await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE assignment_id = ?", [
          oldAsgn.assignment_id,
        ]);
        replacedAssignments.push({
          assignmentId: Number(oldAsgn.assignment_id),
          officeId: Number(oldAsgn.office_id),
          officeTitle: oldAsgn.office_title || null,
          roleCode: oldAsgn.role_code,
        });
      }
    }

    const replacedIdSet = new Set(replacedAssignments.map((r) => r.assignmentId));
    const remainingActive = activeAssignments.filter(
      (a) => !replacedIdSet.has(Number(a.assignment_id))
    );

    // Enforce college consistency for COLLEGE-scoped offices against remaining active assignments
    if (office.scope_type === 'COLLEGE' && office.college_id) {
      const otherCollegeActive = remainingActive.some(
        (a) => a.college_id !== null && Number(a.college_id) !== Number(office.college_id)
      );
      if (otherCollegeActive) {
        throw Errors.conflict(
          'OFFICER_ASSIGNED_ELSEWHERE',
          'This officer currently holds an active assignment in another college. Choose "Transfer from current office(s)" to move them here atomically.'
        );
      }
    }

    assertNoAdminRegistrarConflict(
      remainingActive.map((a) => a.role_code),
      office.role_code
    );

    const raScope = office.scope_type === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
    const raCollegeId = raScope === 'CROSS_COLLEGE' ? null : Number(office.college_id);
    const beforeActiveOfficeIds = activeAssignments
      .filter((a) => a.office_id)
      .map((a) => Number(a.office_id));
    const afterActiveOfficeIds = [
      ...remainingActive.filter((a) => a.office_id).map((a) => Number(a.office_id)),
      Number(officeId),
    ];

    const [ins] = await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [userId, office.default_role_id, raScope, raCollegeId, officeId, relativeDate(0), validUntil, auth.userId]
    );
    const assignmentId = Number(ins.insertId);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: raCollegeId,
        action: assignmentMode === 'TRANSFER' && replacedAssignments.length > 0 ? 'OFFICER_MOVED' : 'OFFICER_ASSIGNED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: assignmentId,
        detail: {
          assignmentMode,
          targetUserId: Number(userId),
          email: user.university_email,
          officeId: Number(officeId),
          officeTitle: office.title_en,
          roleCode: office.role_code,
          reason: reason || null,
          replacedAssignments,
          releasedTasksToPool: releasedTasksTotal,
          before: { activeOfficeIds: beforeActiveOfficeIds },
          after: {
            assignmentId,
            activeOfficeIds: afterActiveOfficeIds,
            validUntil,
          },
        },
      },
      { db: conn }
    );

    return {
      assignmentId,
      userId: Number(userId),
      fullName: user.full_name,
      email: user.university_email,
      officeId: Number(officeId),
      roleCode: office.role_code,
      assignmentMode,
      replacedAssignments,
      releasedTasksToPool: releasedTasksTotal,
      status: 'ACTIVE',
    };
  });
}

export async function removeAdminOfficerAssignment(
  auth,
  assignmentId,
  { reason = null, replacementUserId = null } = {}
) {
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT ra.assignment_id, ra.user_id, ra.college_id, ra.office_id, ra.scope_type, ra.role_id, ra.status,
              u.university_email, o.title_en AS office_title, o.office_type_id,
              ot.default_role_id, r.role_code
         FROM role_assignment ra
         JOIN user_account u ON u.user_id = ra.user_id
         JOIN office o ON o.office_id = ra.office_id
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.assignment_id = ?
          AND ra.scope_type IN ('OFFICE', 'CROSS_COLLEGE')
        LIMIT 1
        FOR UPDATE`,
      [assignmentId]
    );
    if (!row) throw Errors.notFound('Officer assignment not found.');
    if (row.status !== 'ACTIVE') {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Assignment is already inactive.');
    }

    const repId = replacementUserId ? Number(replacementUserId) : null;
    if (repId && repId === Number(row.user_id)) {
      throw Errors.validation('Replacement officer must be a different user.');
    }

    await assertOfficeNotStranded(conn, Number(row.office_id), {
      excludingAssignmentId: Number(assignmentId),
      replacementUserId: repId,
    });

    let replacementAssignmentId = null;
    if (repId) {
      const [[repUser]] = await conn.query(
        'SELECT user_id, status FROM user_account WHERE user_id = ? LIMIT 1',
        [repId]
      );
      if (!repUser || repUser.status !== 'ACTIVE') {
        throw Errors.validation('Replacement officer must be an active user account.');
      }
      const [repAssignments] = await conn.query(
        `SELECT ra.college_id, ra.office_id, ra.status, r.role_code
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ?`,
        [repId]
      );
      const repActiveRoles = repAssignments.filter((a) => a.status === 'ACTIVE').map((a) => a.role_code);
      if (repActiveRoles.includes(ROLE_CODE.SYSTEM_ADMIN) || repActiveRoles.includes(ROLE_CODE.STUDENT)) {
        throw Errors.validation('System Admin or Student accounts cannot be assigned as office officers.');
      }
      assertNoAdminRegistrarConflict(repActiveRoles, row.role_code);
      const alreadyInOffice = repAssignments.some(
        (a) => a.status === 'ACTIVE' && Number(a.office_id) === Number(row.office_id)
      );
      if (!alreadyInOffice) {
        const [insRep] = await conn.query(
          `INSERT INTO role_assignment
             (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'ACTIVE', ?)`,
          [
            repId,
            row.default_role_id,
            row.scope_type,
            row.college_id ? Number(row.college_id) : null,
            row.office_id,
            relativeDate(0),
            auth.userId,
          ]
        );
        replacementAssignmentId = Number(insRep.insertId);
      }
    }

    const releasedTasks = await releaseOfficerOpenTasksToPool(conn, {
      officeId: Number(row.office_id),
      userId: Number(row.user_id),
    });

    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE assignment_id = ?", [
      assignmentId,
    ]);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: row.college_id ? Number(row.college_id) : null,
        action: 'OFFICER_UNASSIGNED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: Number(assignmentId),
        detail: {
          targetUserId: Number(row.user_id),
          email: row.university_email,
          officeId: Number(row.office_id),
          officeTitle: row.office_title,
          roleCode: row.role_code,
          reason: reason || null,
          replacementUserId: repId,
          replacementAssignmentId,
          releasedTasksToPool: releasedTasks,
          before: { status: 'ACTIVE', officeId: Number(row.office_id) },
          after: { status: 'INACTIVE', officeId: Number(row.office_id) },
        },
      },
      { db: conn }
    );

    return {
      assignmentId: Number(assignmentId),
      userId: Number(row.user_id),
      status: 'INACTIVE',
      replacementAssignmentId,
      releasedTasksToPool: releasedTasks,
    };
  });
}

export async function moveAdminOfficerAssignment(
  auth,
  assignmentId,
  { targetOfficeId, validUntil = null, replacementUserId = null, reason = null }
) {
  return withTransaction(async (conn) => {
    const [[source]] = await conn.query(
      `SELECT ra.assignment_id, ra.user_id, ra.college_id, ra.office_id, ra.scope_type, ra.role_id, ra.status,
              u.university_email, o.title_en AS office_title, o.office_type_id AS source_office_type_id,
              r.role_code
         FROM role_assignment ra
         JOIN user_account u ON u.user_id = ra.user_id
         JOIN office o ON o.office_id = ra.office_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.assignment_id = ?
          AND ra.scope_type IN ('OFFICE', 'CROSS_COLLEGE')
        LIMIT 1
        FOR UPDATE`,
      [assignmentId]
    );
    if (!source) throw Errors.notFound('Officer assignment not found.');
    if (source.status !== 'ACTIVE') {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Only active assignments can be moved.');
    }
    if (Number(source.office_id) === Number(targetOfficeId)) {
      throw Errors.validation('Officer is already assigned to that office.');
    }

    const [[targetOffice]] = await conn.query(
      `SELECT o.office_id, o.college_id, o.scope_type, o.title_en, o.status, o.office_type_id,
              ot.default_role_id, r.role_code
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE o.office_id = ? AND o.status = 'ACTIVE'
        LIMIT 1`,
      [targetOfficeId]
    );
    if (!targetOffice) throw Errors.notFound('Target active office not found.');

    assertOfficerMatchesTargetOfficeType({
      sourceOfficeTypeId: source.source_office_type_id,
      sourceRoleId: source.role_id,
      targetOfficeTypeId: targetOffice.office_type_id,
      targetRoleId: targetOffice.default_role_id,
    });

    const repId = replacementUserId ? Number(replacementUserId) : null;
    if (repId && repId === Number(source.user_id)) {
      throw Errors.validation('Replacement officer must be a different user.');
    }

    await assertOfficeNotStranded(conn, Number(source.office_id), {
      excludingAssignmentId: Number(assignmentId),
      replacementUserId: repId,
    });

    let replacementAssignmentId = null;
    if (repId) {
      const [[repUser]] = await conn.query(
        'SELECT user_id, status FROM user_account WHERE user_id = ? LIMIT 1',
        [repId]
      );
      if (!repUser || repUser.status !== 'ACTIVE') {
        throw Errors.validation('Replacement officer must be an active user account.');
      }
      const [[repStudent]] = await conn.query(
        'SELECT user_id FROM student_profile WHERE user_id = ? LIMIT 1',
        [repId]
      );
      const [repAssignments] = await conn.query(
        `SELECT ra.college_id, ra.office_id, ra.status, r.role_code
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ?`,
        [repId]
      );
      const repActiveRoles = repAssignments
        .filter((a) => a.status === 'ACTIVE')
        .map((a) => a.role_code);
      assertNoStudentStaffConflict(repActiveRoles, source.role_code, {
        hasStudentProfile: Boolean(repStudent),
      });
      if (repActiveRoles.includes(ROLE_CODE.SYSTEM_ADMIN)) {
        throw Errors.validation('System Admin accounts cannot be assigned as office officers.');
      }
      assertNoAdminRegistrarConflict(repActiveRoles, source.role_code);
      const alreadyInSourceOffice = repAssignments.some(
        (a) => a.status === 'ACTIVE' && Number(a.office_id) === Number(source.office_id)
      );
      if (!alreadyInSourceOffice) {
        const [insRep] = await conn.query(
          `INSERT INTO role_assignment
             (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'ACTIVE', ?)`,
          [
            repId,
            source.role_id,
            source.scope_type,
            source.college_id ? Number(source.college_id) : null,
            source.office_id,
            relativeDate(0),
            auth.userId,
          ]
        );
        replacementAssignmentId = Number(insRep.insertId);
      }
    }

    const releasedTasks = await releaseOfficerOpenTasksToPool(conn, {
      officeId: Number(source.office_id),
      userId: Number(source.user_id),
    });

    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE assignment_id = ?", [
      assignmentId,
    ]);

    const raScope = targetOffice.scope_type === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
    const raCollegeId = raScope === 'CROSS_COLLEGE' ? null : Number(targetOffice.college_id);
    const [ins] = await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [
        source.user_id,
        targetOffice.default_role_id,
        raScope,
        raCollegeId,
        targetOfficeId,
        relativeDate(0),
        validUntil,
        auth.userId,
      ]
    );
    const newAssignmentId = Number(ins.insertId);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: raCollegeId,
        action: 'OFFICER_MOVED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: newAssignmentId,
        detail: {
          targetUserId: Number(source.user_id),
          email: source.university_email,
          fromAssignmentId: Number(assignmentId),
          fromOfficeId: Number(source.office_id),
          fromOfficeTitle: source.office_title,
          toAssignmentId: newAssignmentId,
          toOfficeId: Number(targetOfficeId),
          toOfficeTitle: targetOffice.title_en,
          roleCode: targetOffice.role_code,
          reason: reason || null,
          replacementUserId: repId,
          replacementAssignmentId,
          releasedTasksToPool: releasedTasks,
        },
      },
      { db: conn }
    );

    return {
      previousAssignmentId: Number(assignmentId),
      assignmentId: newAssignmentId,
      userId: Number(source.user_id),
      officeId: Number(targetOfficeId),
      officeTitle: targetOffice.title_en,
      roleCode: targetOffice.role_code,
      replacementAssignmentId,
      releasedTasksToPool: releasedTasks,
      status: 'ACTIVE',
    };
  });
}
