import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { writeAudit } from '../../services/auditService.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import { getCallerCollegeId } from './service.js';

function formatStaffCode(userId) {
  return `AAU-STF-${String(userId).padStart(5, '0')}`;
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Pure helper enforcing strict college isolation when a query attempts to pass collegeId.
 */
export function assertCollegeScopeMatch(callerCollegeId, requestedCollegeId) {
  if (
    requestedCollegeId !== undefined &&
    requestedCollegeId !== null &&
    String(requestedCollegeId).trim() !== '' &&
    Number(requestedCollegeId) !== Number(callerCollegeId)
  ) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Cross-college access is not allowed. College Admins may only view their own college.'
    );
  }
}

/**
 * GET /api/v1/college/people
 * Read-only, strictly server-scoped roster for the College Admin's own college (BR-007).
 */
export async function getCollegePeople(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  assertCollegeScopeMatch(collegeId, query.collegeId);

  const db = getPool();
  const tab = ['students', 'officers', 'departments'].includes(String(query.tab || '').toLowerCase())
    ? String(query.tab).toLowerCase()
    : 'students';

  const [[college]] = await db.query(
    'SELECT college_id, code, name_en, campus FROM college WHERE college_id = ? LIMIT 1',
    [collegeId]
  );
  if (!college) throw Errors.notFound();

  // KPIs & counts strictly within this college (never System Admins)
  const [[studentKpi]] = await db.query(
    `SELECT
       COUNT(*) AS total_students,
       SUM(u.status = 'ACTIVE') AS active_students
       FROM student_profile sp
       JOIN user_account u ON u.user_id = sp.user_id
      WHERE sp.college_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM role_assignment ra_sa
          JOIN role r_sa ON r_sa.role_id = ra_sa.role_id
          WHERE ra_sa.user_id = u.user_id AND r_sa.role_code = ?
        )`,
    [collegeId, ROLE_CODE.SYSTEM_ADMIN]
  );

  const [[staffKpi]] = await db.query(
    `SELECT
       COUNT(DISTINCT u.user_id) AS total_staff,
       COUNT(DISTINCT CASE WHEN u.status = 'ACTIVE' THEN u.user_id END) AS active_staff
       FROM user_account u
       JOIN role_assignment ra ON ra.user_id = u.user_id
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN office o ON o.office_id = ra.office_id
      WHERE (ra.college_id = ? OR o.college_id = ?)
        AND r.role_code NOT IN (?, ?)
        AND NOT EXISTS (
          SELECT 1 FROM role_assignment ra_sa
          JOIN role r_sa ON r_sa.role_id = ra_sa.role_id
          WHERE ra_sa.user_id = u.user_id AND r_sa.role_code = ?
        )`,
    [collegeId, collegeId, ROLE_CODE.STUDENT, ROLE_CODE.SYSTEM_ADMIN, ROLE_CODE.SYSTEM_ADMIN]
  );

  const [[officeCoverage]] = await db.query(
    `SELECT
       COUNT(DISTINCT o.office_id) AS total_active_offices,
       COUNT(DISTINCT CASE WHEN ra.assignment_id IS NOT NULL THEN o.office_id END) AS covered_offices
       FROM office o
       LEFT JOIN role_assignment ra
         ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
       LEFT JOIN user_account u
         ON u.user_id = ra.user_id AND u.status = 'ACTIVE'
      WHERE o.college_id = ? AND o.status = 'ACTIVE'`,
    [collegeId]
  );

  const [[deptCountRow]] = await db.query(
    "SELECT COUNT(*) AS cnt FROM department WHERE college_id = ? AND status = 'ACTIVE'",
    [collegeId]
  );

  // Chart: Students by department
  const [studentsByDeptRows] = await db.query(
    `SELECT
       d.department_id,
       d.name_en AS department_name,
       COUNT(sp.user_id) AS students_count
       FROM department d
       LEFT JOIN student_profile sp ON sp.department_id = d.department_id AND sp.college_id = ?
      WHERE d.college_id = ? AND d.status = 'ACTIVE'
      GROUP BY d.department_id, d.name_en
      ORDER BY students_count DESC, d.name_en ASC`,
    [collegeId, collegeId]
  );

  // Filter lookup options scoped to this college
  const [departmentsLookup] = await db.query(
    "SELECT department_id, name_en FROM department WHERE college_id = ? AND status = 'ACTIVE' ORDER BY name_en",
    [collegeId]
  );
  const [officesLookup] = await db.query(
    "SELECT office_id, title_en FROM office WHERE college_id = ? AND status = 'ACTIVE' ORDER BY title_en",
    [collegeId]
  );
  const [yearsLookup] = await db.query(
    'SELECT DISTINCT year_class FROM student_profile WHERE college_id = ? AND year_class IS NOT NULL ORDER BY year_class',
    [collegeId]
  );

  const { page, pageSize, offset } = parsePagination(query, 20, 100);
  const q = String(query.q || '').trim();
  const statusFilter = query.status && query.status !== 'ALL' ? String(query.status) : null;
  const departmentId = query.departmentId && query.departmentId !== 'ALL' ? Number(query.departmentId) : null;
  const officeId = query.officeId && query.officeId !== 'ALL' ? Number(query.officeId) : null;
  const yearClass = query.yearClass && query.yearClass !== 'ALL' ? Number(query.yearClass) : null;

  let listPayload;
  if (tab === 'students') {
    listPayload = await queryStudentsTab(db, {
      collegeId,
      q,
      statusFilter,
      departmentId,
      yearClass,
      page,
      pageSize,
      offset,
    });
  } else if (tab === 'officers') {
    listPayload = await queryOfficersTab(db, {
      collegeId,
      q,
      statusFilter,
      officeId,
      page,
      pageSize,
      offset,
    });
  } else {
    listPayload = await queryDepartmentsTab(db, {
      collegeId,
      q,
      page,
      pageSize,
      offset,
    });
  }

  return {
    college: {
      collegeId: Number(college.college_id),
      code: college.code,
      name: college.name_en,
      campus: college.campus,
    },
    kpis: {
      students: Number(studentKpi?.total_students ?? 0),
      officersAndStaff: Number(staffKpi?.total_staff ?? 0),
      active: Number(studentKpi?.active_students ?? 0) + Number(staffKpi?.active_staff ?? 0),
      officesCovered: Number(officeCoverage?.covered_offices ?? 0),
      totalActiveOffices: Number(officeCoverage?.total_active_offices ?? 0),
    },
    counts: {
      students: Number(studentKpi?.total_students ?? 0),
      officers: Number(staffKpi?.total_staff ?? 0),
      departments: Number(deptCountRow?.cnt ?? 0),
    },
    studentsByDepartment: studentsByDeptRows.map((r) => ({
      departmentId: Number(r.department_id),
      department: r.department_name,
      students: Number(r.students_count ?? 0),
    })),
    filters: {
      departments: departmentsLookup.map((d) => ({
        departmentId: Number(d.department_id),
        name: d.name_en,
      })),
      offices: officesLookup.map((o) => ({
        officeId: Number(o.office_id),
        title: o.title_en,
      })),
      years: yearsLookup.map((y) => Number(y.year_class)),
    },
    tab,
    ...listPayload,
  };
}

async function queryStudentsTab(
  db,
  { collegeId, q, statusFilter, departmentId, yearClass, page, pageSize, offset }
) {
  const where = [
    'sp.college_id = ?',
    `NOT EXISTS (
      SELECT 1 FROM role_assignment ra_sa
      JOIN role r_sa ON r_sa.role_id = ra_sa.role_id
      WHERE ra_sa.user_id = u.user_id AND r_sa.role_code = ?
    )`,
  ];
  const params = [collegeId, ROLE_CODE.SYSTEM_ADMIN];

  if (q) {
    where.push('(u.full_name LIKE ? OR u.university_email LIKE ? OR sp.student_number LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (statusFilter) {
    where.push('u.status = ?');
    params.push(statusFilter);
  }
  if (departmentId) {
    where.push('sp.department_id = ?');
    params.push(departmentId);
  }
  if (yearClass) {
    where.push('sp.year_class = ?');
    params.push(yearClass);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const [[countRow]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM student_profile sp
       JOIN user_account u ON u.user_id = sp.user_id
       ${whereSql}`,
    params
  );

  // Summary-only clearance progress (latest request status + step counts, zero request details)
  const [rows] = await db.query(
    `SELECT
       u.user_id,
       u.full_name,
       u.university_email,
       u.status,
       u.photo_file_id,
       sp.student_number,
       sp.level,
       sp.modality,
       sp.year_class,
       sp.academic_status,
       d.name_en AS department_name,
       p.name_en AS program_name,
       latest_cr.status AS clearance_status,
       (SELECT COUNT(*) FROM clearance_task ct
         WHERE ct.request_id = latest_cr.request_id
           AND ct.task_status IN ('APPROVED', 'NOT_APPLICABLE')) AS cleared_steps,
       (SELECT COUNT(*) FROM clearance_task ct
         WHERE ct.request_id = latest_cr.request_id) AS total_steps
       FROM student_profile sp
       JOIN user_account u ON u.user_id = sp.user_id
       LEFT JOIN department d ON d.department_id = sp.department_id
       LEFT JOIN program p ON p.program_id = sp.program_id
       LEFT JOIN clearance_request latest_cr
         ON latest_cr.request_id = (
           SELECT cr2.request_id
             FROM clearance_request cr2
            WHERE cr2.student_id = u.user_id AND cr2.college_id = sp.college_id
            ORDER BY cr2.created_at DESC, cr2.request_id DESC
            LIMIT 1
         )
       ${whereSql}
      ORDER BY u.full_name ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => {
    const totalSteps = Number(r.total_steps ?? 0);
    const clearedSteps = Number(r.cleared_steps ?? 0);
    const pct = totalSteps > 0 ? Math.round((clearedSteps / totalSteps) * 100) : 0;
    return {
      userId: Number(r.user_id),
      fullName: r.full_name,
      email: r.university_email,
      photoUrl: r.photo_file_id ? `/api/v1/files/${r.photo_file_id}` : null,
      studentNumber: r.student_number,
      departmentName: r.department_name || '—',
      programName: r.program_name || '—',
      level: r.level,
      modality: r.modality,
      yearClass: r.year_class ? Number(r.year_class) : null,
      academicStatus: r.academic_status,
      status: r.status,
      clearanceSummary: {
        state: r.clearance_status || 'NOT_STARTED',
        clearedSteps,
        totalSteps,
        percent: r.clearance_status === 'COMPLETED' ? 100 : pct,
      },
    };
  });

  return paginatedResult({
    page,
    pageSize,
    total: Number(countRow?.total ?? 0),
    items,
  });
}

async function queryOfficersTab(
  db,
  { collegeId, q, statusFilter, officeId, page, pageSize, offset }
) {
  const where = [
    '(ra.college_id = ? OR o.college_id = ?)',
    'r.role_code NOT IN (?, ?)',
    `NOT EXISTS (
      SELECT 1 FROM role_assignment ra_sa
      JOIN role r_sa ON r_sa.role_id = ra_sa.role_id
      WHERE ra_sa.user_id = u.user_id AND r_sa.role_code = ?
    )`,
  ];
  const params = [collegeId, collegeId, ROLE_CODE.STUDENT, ROLE_CODE.SYSTEM_ADMIN, ROLE_CODE.SYSTEM_ADMIN];

  if (q) {
    where.push('(u.full_name LIKE ? OR u.university_email LIKE ? OR o.title_en LIKE ? OR r.default_title LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (statusFilter) {
    where.push('u.status = ?');
    params.push(statusFilter);
  }
  if (officeId) {
    where.push('ra.office_id = ?');
    params.push(officeId);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const [[countRow]] = await db.query(
    `SELECT COUNT(DISTINCT u.user_id) AS total
       FROM user_account u
       JOIN role_assignment ra ON ra.user_id = u.user_id
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN office o ON o.office_id = ra.office_id
       ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT
       u.user_id,
       u.full_name,
       u.university_email,
       u.phone,
       u.status,
       u.photo_file_id,
       u.last_sign_in_at,
       GROUP_CONCAT(DISTINCT COALESCE(o.title_en, 'College Office') ORDER BY o.title_en SEPARATOR ', ') AS offices,
       GROUP_CONCAT(DISTINCT r.default_title ORDER BY r.default_title SEPARATOR ', ') AS roles
       FROM user_account u
       JOIN role_assignment ra ON ra.user_id = u.user_id
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN office o ON o.office_id = ra.office_id
       ${whereSql}
      GROUP BY u.user_id, u.full_name, u.university_email, u.phone, u.status, u.photo_file_id, u.last_sign_in_at
      ORDER BY u.full_name ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    userId: Number(r.user_id),
    staffCode: formatStaffCode(r.user_id),
    fullName: r.full_name,
    email: r.university_email,
    officePhone: r.phone || null,
    photoUrl: r.photo_file_id ? `/api/v1/files/${r.photo_file_id}` : null,
    officeTitle: r.offices || 'College Administration',
    roleTitle: r.roles || 'Staff',
    status: r.status,
    lastSignInAt: r.last_sign_in_at,
  }));

  return paginatedResult({
    page,
    pageSize,
    total: Number(countRow?.total ?? 0),
    items,
  });
}

async function queryDepartmentsTab(db, { collegeId, q, page, pageSize, offset }) {
  const where = ['d.college_id = ?', "d.status = 'ACTIVE'"];
  const params = [collegeId];

  if (q) {
    where.push('d.name_en LIKE ?');
    params.push(`%${q}%`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const [[countRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM department d ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT
       d.department_id,
       d.name_en,
       (SELECT COUNT(*) FROM student_profile sp
         WHERE sp.department_id = d.department_id AND sp.college_id = d.college_id) AS students_count,
       (SELECT COUNT(DISTINCT ra.user_id)
          FROM office o
          JOIN role_assignment ra ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
          JOIN user_account u ON u.user_id = ra.user_id AND u.status = 'ACTIVE'
         WHERE o.department_id = d.department_id AND o.college_id = d.college_id AND o.status = 'ACTIVE') AS officers_count,
       (SELECT u.full_name
          FROM office o
          JOIN office_type ot ON ot.office_type_id = o.office_type_id
          JOIN role_assignment ra ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
          JOIN user_account u ON u.user_id = ra.user_id AND u.status = 'ACTIVE'
         WHERE o.department_id = d.department_id
           AND o.college_id = d.college_id
           AND o.status = 'ACTIVE'
           AND ot.type_code = 'DEPARTMENT'
         ORDER BY ra.valid_from DESC, ra.assignment_id DESC
         LIMIT 1) AS head_name
       FROM department d
       ${whereSql}
      ORDER BY d.name_en ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    departmentId: Number(r.department_id),
    departmentName: r.name_en,
    studentsCount: Number(r.students_count ?? 0),
    officersCount: Number(r.officers_count ?? 0),
    headName: r.head_name || null,
  }));

  return paginatedResult({
    page,
    pageSize,
    total: Number(countRow?.total ?? 0),
    items,
  });
}

/**
 * GET /api/v1/college/people/:userId
 * Read-only profile summary drawer strictly scoped to the caller's own college.
 */
export async function getCollegePersonDetail(auth, targetUserId) {
  const collegeId = getCallerCollegeId(auth);
  const uid = Number(targetUserId);
  if (!Number.isInteger(uid) || uid <= 0) throw Errors.notFound();

  const db = getPool();
  const [[user]] = await db.query(
    `SELECT user_id, full_name, university_email, phone, photo_file_id, status, last_sign_in_at
       FROM user_account
      WHERE user_id = ?
      LIMIT 1`,
    [uid]
  );
  if (!user) throw Errors.notFound();

  // Never allow viewing System Admin accounts from College People
  const [[sysAdminCheck]] = await db.query(
    `SELECT 1 AS is_sa
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
      WHERE ra.user_id = ? AND r.role_code = ?
      LIMIT 1`,
    [uid, ROLE_CODE.SYSTEM_ADMIN]
  );
  if (sysAdminCheck) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'You do not have permission to view this account.'
    );
  }

  // Check student membership in caller's college
  const [[student]] = await db.query(
    `SELECT
       sp.student_number,
       sp.college_id,
       sp.level,
       sp.modality,
       sp.year_class,
       sp.academic_status,
       c.code AS college_code,
       c.name_en AS college_name,
       d.name_en AS department_name,
       p.name_en AS program_name,
       latest_cr.status AS clearance_status,
       (SELECT COUNT(*) FROM clearance_task ct
         WHERE ct.request_id = latest_cr.request_id
           AND ct.task_status IN ('APPROVED', 'NOT_APPLICABLE')) AS cleared_steps,
       (SELECT COUNT(*) FROM clearance_task ct
         WHERE ct.request_id = latest_cr.request_id) AS total_steps
       FROM student_profile sp
       JOIN college c ON c.college_id = sp.college_id
       LEFT JOIN department d ON d.department_id = sp.department_id
       LEFT JOIN program p ON p.program_id = sp.program_id
       LEFT JOIN clearance_request latest_cr
         ON latest_cr.request_id = (
           SELECT cr2.request_id
             FROM clearance_request cr2
            WHERE cr2.student_id = sp.user_id AND cr2.college_id = sp.college_id
            ORDER BY cr2.created_at DESC, cr2.request_id DESC
            LIMIT 1
         )
      WHERE sp.user_id = ? AND sp.college_id = ?
      LIMIT 1`,
    [uid, collegeId]
  );

  // Check staff assignments strictly inside caller's college
  const [assignments] = await db.query(
    `SELECT
       ra.assignment_id,
       ra.status,
       ra.valid_from,
       ra.valid_until,
       r.role_code,
       r.default_title AS role_title,
       o.office_id,
       o.title_en AS office_title,
       d.name_en AS department_name
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN office o ON o.office_id = ra.office_id
       LEFT JOIN department d ON d.department_id = o.department_id
      WHERE ra.user_id = ?
        AND (ra.college_id = ? OR o.college_id = ?)
        AND r.role_code NOT IN (?, ?)
      ORDER BY ra.status ASC, ra.valid_from DESC`,
    [uid, collegeId, collegeId, ROLE_CODE.STUDENT, ROLE_CODE.SYSTEM_ADMIN]
  );

  if (!student && assignments.length === 0) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'This user does not belong to your college.'
    );
  }

  const isStaff = assignments.length > 0;
  const totalSteps = Number(student?.total_steps ?? 0);
  const clearedSteps = Number(student?.cleared_steps ?? 0);

  return {
    userId: Number(user.user_id),
    personType: isStaff ? 'STAFF' : 'STUDENT',
    fullName: user.full_name,
    email: user.university_email,
    officePhone: isStaff ? user.phone || null : null,
    photoUrl: user.photo_file_id ? `/api/v1/files/${user.photo_file_id}` : null,
    status: user.status,
    lastSignInAt: user.last_sign_in_at,
    roleLabel: isStaff ? assignments[0].role_title : 'Student',
    staffCode: isStaff ? formatStaffCode(user.user_id) : null,
    student: student
      ? {
          studentNumber: student.student_number,
          collegeCode: student.college_code,
          collegeName: student.college_name,
          departmentName: student.department_name || '—',
          programName: student.program_name || '—',
          level: student.level,
          modality: student.modality,
          yearClass: student.year_class ? Number(student.year_class) : null,
          academicStatus: student.academic_status,
          clearanceSummary: {
            state: student.clearance_status || 'NOT_STARTED',
            clearedSteps,
            totalSteps,
            percent:
              student.clearance_status === 'COMPLETED'
                ? 100
                : totalSteps > 0
                  ? Math.round((clearedSteps / totalSteps) * 100)
                  : 0,
          },
        }
      : null,
    assignments: assignments.map((a) => ({
      assignmentId: Number(a.assignment_id),
      roleCode: a.role_code,
      roleTitle: a.role_title,
      officeId: a.office_id ? Number(a.office_id) : null,
      officeTitle: a.office_title || 'College Administration',
      departmentName: a.department_name || null,
      status: a.status,
      validFrom: a.valid_from,
      validUntil: a.valid_until,
    })),
  };
}

/**
 * GET /api/v1/college/people/export
 * Audited CSV export scoped strictly to the College Admin's own college.
 */
export async function exportCollegePeopleCsv(auth, query = {}, meta = {}) {
  const collegeId = getCallerCollegeId(auth);
  assertCollegeScopeMatch(collegeId, query.collegeId);

  const tab = ['students', 'officers', 'departments'].includes(String(query.tab || '').toLowerCase())
    ? String(query.tab).toLowerCase()
    : 'students';

  const result = await getCollegePeople(auth, {
    ...query,
    tab,
    page: 1,
    pageSize: 100,
  });

  let headers;
  let rows;
  if (tab === 'students') {
    headers = ['Full Name', 'Official Email', 'Student ID', 'Department', 'Program', 'Level', 'Year', 'Status', 'Clearance Status'];
    rows = result.items.map((r) => [
      r.fullName,
      r.email,
      r.studentNumber,
      r.departmentName,
      r.programName,
      r.level,
      r.yearClass ?? '',
      r.status,
      r.clearanceSummary.state,
    ]);
  } else if (tab === 'officers') {
    headers = ['Full Name', 'Official Email', 'Staff ID', 'Office', 'Role', 'Office Phone', 'Status'];
    rows = result.items.map((r) => [
      r.fullName,
      r.email,
      r.staffCode,
      r.officeTitle,
      r.roleTitle,
      r.officePhone || '',
      r.status,
    ]);
  } else {
    headers = ['Department', 'Students', 'Officers', 'Department Head'];
    rows = result.items.map((r) => [
      r.departmentName,
      r.studentsCount,
      r.officersCount,
      r.headName || 'Unassigned',
    ]);
  }

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((line) => line.map(escapeCsvCell).join(',')),
  ];

  await writeAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    actorTitle: auth.primaryRoleTitle || 'College Administrator',
    collegeId,
    action: 'COLLEGE_PEOPLE_CSV_EXPORTED',
    entityType: 'COLLEGE',
    entityId: collegeId,
    detail: {
      tab,
      rowCount: result.items.length,
      filters: {
        q: query.q || null,
        status: query.status || null,
        departmentId: query.departmentId || null,
        officeId: query.officeId || null,
        yearClass: query.yearClass || null,
      },
      ipAddress: meta.ipAddress || null,
    },
  });

  return {
    fileName: `aau-${result.college.code.toLowerCase()}-${tab}.csv`,
    csv: `\uFEFF${lines.join('\r\n')}`,
  };
}
