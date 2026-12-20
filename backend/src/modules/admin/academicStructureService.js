import { MODALITY, STUDY_LEVEL } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

export const MAX_BULK_STATUS_IDS = 100;

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(headers, rows) {
  const head = headers.map(csvCell).join(',');
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  return `${head}\r\n${body}`;
}

async function hasTable(db, tableName) {
  const [[row]] = await db.query(
    `SELECT TABLE_NAME AS tbl
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
      LIMIT 1`,
    [tableName]
  );
  return Boolean(row);
}

/**
 * Shared System Admin Academic Structure overview:
 * - 4 KPI totals (Colleges, Departments, Programs, Active students + modality split)
 * - Bar chart: Active students by college
 * - Donut chart: Active students by study modality
 * - Data health strip counts (all computed from live MySQL rows)
 */
export async function getAcademicStructureOverview(db = getPool()) {
  const [[colAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'ACTIVE') AS active_count,
            SUM(status = 'INACTIVE') AS inactive_count
       FROM college`
  );
  const [[deptAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'ACTIVE') AS active_count,
            SUM(status = 'INACTIVE') AS inactive_count
       FROM department`
  );
  const [[progAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'ACTIVE') AS active_count,
            SUM(status = 'INACTIVE') AS inactive_count
       FROM program`
  );
  const [[studAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(sp.modality = 'REGULAR') AS regular_count,
            SUM(sp.modality = 'EVENING') AS evening_count
       FROM student_profile sp
       JOIN user_account u ON u.user_id = sp.user_id
      WHERE u.status IN ('ACTIVE', 'INVITED')`
  );

  const [studentsByCollegeRows] = await db.query(
    `SELECT c.college_id, c.code, c.name_en,
            COUNT(sp.user_id) AS student_count,
            (SELECT COUNT(*) FROM program p WHERE p.college_id = c.college_id AND p.status = 'ACTIVE') AS program_count
       FROM college c
       LEFT JOIN student_profile sp ON sp.college_id = c.college_id
       LEFT JOIN user_account u ON u.user_id = sp.user_id AND u.status IN ('ACTIVE', 'INVITED')
      WHERE c.status = 'ACTIVE'
      GROUP BY c.college_id, c.code, c.name_en
      ORDER BY student_count DESC, program_count DESC, c.code ASC
      LIMIT 8`
  );

  // Data health badges (computed purely from real DB rows)
  const [[health]] = await db.query(
    `SELECT
       (SELECT COUNT(*)
          FROM college c
         WHERE c.status = 'ACTIVE'
           AND NOT EXISTS (
             SELECT 1
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
              WHERE ra.college_id = c.college_id
                AND r.role_code = 'ROLE_COLLEGE_ADMIN'
                AND ra.status = 'ACTIVE'
           )) AS colleges_without_admin,
       (SELECT COUNT(*)
          FROM department d
         WHERE d.status = 'ACTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM program p WHERE p.department_id = d.department_id AND p.status = 'ACTIVE'
           )) AS departments_without_programs,
       (SELECT COUNT(*)
          FROM program p
         WHERE p.status = 'ACTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM student_profile sp WHERE sp.program_id = p.program_id
           )) AS programs_without_students`
  );

  const regularStudents = Number(studAgg?.regular_count ?? 0);
  const eveningStudents = Number(studAgg?.evening_count ?? 0);
  const inactiveColleges = Number(colAgg?.inactive_count ?? 0);
  const inactiveDepartments = Number(deptAgg?.inactive_count ?? 0);
  const inactivePrograms = Number(progAgg?.inactive_count ?? 0);

  return {
    kpis: {
      collegesTotal: Number(colAgg?.total ?? 0),
      collegesActive: Number(colAgg?.active_count ?? 0),
      departmentsTotal: Number(deptAgg?.total ?? 0),
      departmentsActive: Number(deptAgg?.active_count ?? 0),
      programsTotal: Number(progAgg?.total ?? 0),
      programsActive: Number(progAgg?.active_count ?? 0),
      studentsTotal: Number(studAgg?.total ?? 0),
      regularStudents,
      eveningStudents,
    },
    charts: {
      studentsByCollege: studentsByCollegeRows.map((r) => ({
        collegeId: Number(r.college_id),
        code: r.code,
        name: r.name_en,
        students: Number(r.student_count ?? 0),
        programs: Number(r.program_count ?? 0),
      })),
      modalitySplit: [
        { key: 'REGULAR', label: 'Regular', value: regularStudents },
        { key: 'EVENING', label: 'Evening', value: eveningStudents },
      ],
    },
    dataHealth: {
      collegesWithoutAdmin: Number(health?.colleges_without_admin ?? 0),
      departmentsWithoutPrograms: Number(health?.departments_without_programs ?? 0),
      programsWithoutStudents: Number(health?.programs_without_students ?? 0),
      inactiveColleges,
      inactiveDepartments,
      inactivePrograms,
      inactiveTotal: inactiveColleges + inactiveDepartments + inactivePrograms,
    },
  };
}

// =========================================================================
// TAB 1: COLLEGES (server-side search, filter, sort, pagination)
// =========================================================================

const COLLEGE_SORT_MAP = {
  code: 'c.code',
  name: 'c.name_en',
  campus: 'c.campus',
  status: 'c.status',
  departmentCount: 'department_count',
  programCount: 'program_count',
  studentCount: 'student_count',
};

function buildCollegeFilter(query = {}) {
  const where = ['1=1'];
  const params = [];
  if (query.q) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(c.code LIKE ? OR c.name_en LIKE ? OR c.campus LIKE ?)');
    params.push(q, q, q);
  }
  if (query.campus && query.campus !== 'ALL') {
    where.push('c.campus = ?');
    params.push(String(query.campus).trim());
  }
  if (query.status && query.status !== 'ALL') {
    where.push('c.status = ?');
    params.push(String(query.status).toUpperCase());
  }
  if (query.health === 'NO_ADMIN') {
    where.push(
      `c.status = 'ACTIVE' AND NOT EXISTS (
         SELECT 1 FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.college_id = c.college_id AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
       )`
    );
  } else if (query.health === 'INACTIVE') {
    where.push("c.status = 'INACTIVE'");
  }
  return { whereSql: where.join(' AND '), params };
}

export async function listAcademicColleges(query = {}, db = getPool()) {
  const { page, pageSize, offset } = parsePagination(query);
  const { whereSql, params } = buildCollegeFilter(query);
  const sortCol = COLLEGE_SORT_MAP[query.sortBy] || 'c.code';
  const sortDir = String(query.sortDir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM college c WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT c.college_id, c.code, c.name_en, c.campus, c.unit_type, c.status, c.created_at,
            (SELECT u.full_name
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
               JOIN user_account u ON u.user_id = ra.user_id
              WHERE ra.college_id = c.college_id AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
              LIMIT 1) AS admin_name,
            (SELECT COUNT(*) FROM department d WHERE d.college_id = c.college_id) AS department_count,
            (SELECT COUNT(*) FROM program p WHERE p.college_id = c.college_id) AS program_count,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.college_id = c.college_id) AS student_count,
            (SELECT COUNT(*) FROM office o WHERE o.college_id = c.college_id AND o.status = 'ACTIVE') AS office_count
       FROM college c
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, c.college_id ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    collegeId: Number(r.college_id),
    code: r.code,
    name: r.name_en,
    campus: r.campus,
    unitType: r.unit_type || 'COLLEGE',
    status: r.status,
    collegeAdminName: r.admin_name ?? null,
    departmentCount: Number(r.department_count ?? 0),
    programCount: Number(r.program_count ?? 0),
    studentCount: Number(r.student_count ?? 0),
    officeCount: Number(r.office_count ?? 0),
  }));

  const totalNum = Number(total);
  return {
    ...paginatedResult({ page, pageSize, total: totalNum, items }),
    pagination: {
      page,
      pageSize,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    },
  };
}

// =========================================================================
// TAB 2: DEPARTMENTS (server-side search, filter, sort, pagination)
// =========================================================================

const DEPT_SORT_MAP = {
  name: 'd.name_en',
  collegeName: 'c.name_en',
  status: 'd.status',
  programCount: 'program_count',
  studentCount: 'student_count',
};

function buildDepartmentFilter(query = {}) {
  const where = ['1=1'];
  const params = [];
  if (query.q) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(d.name_en LIKE ? OR c.name_en LIKE ? OR c.code LIKE ?)');
    params.push(q, q, q);
  }
  if (query.collegeId && query.collegeId !== 'ALL') {
    const cid = Number(query.collegeId);
    if (Number.isInteger(cid) && cid > 0) {
      where.push('d.college_id = ?');
      params.push(cid);
    }
  }
  if (query.status && query.status !== 'ALL') {
    where.push('d.status = ?');
    params.push(String(query.status).toUpperCase());
  }
  if (query.health === 'NO_PROGRAMS') {
    where.push(
      `d.status = 'ACTIVE' AND NOT EXISTS (
         SELECT 1 FROM program p WHERE p.department_id = d.department_id AND p.status = 'ACTIVE'
       )`
    );
  } else if (query.health === 'INACTIVE') {
    where.push("d.status = 'INACTIVE'");
  }
  return { whereSql: where.join(' AND '), params };
}

export async function listAcademicDepartments(query = {}, db = getPool()) {
  const { page, pageSize, offset } = parsePagination(query);
  const { whereSql, params } = buildDepartmentFilter(query);
  const sortCol = DEPT_SORT_MAP[query.sortBy] || 'd.name_en';
  const sortDir = String(query.sortDir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM department d
       JOIN college c ON c.college_id = d.college_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT d.department_id, d.college_id, d.name_en, d.status,
            c.code AS college_code, c.name_en AS college_name,
            (SELECT GROUP_CONCAT(DISTINCT u.full_name ORDER BY u.full_name SEPARATOR ', ')
               FROM office o
               JOIN role_assignment ra ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
               JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_DEPARTMENT_OFFICER'
               JOIN user_account u ON u.user_id = ra.user_id AND u.status = 'ACTIVE'
              WHERE o.department_id = d.department_id AND o.status = 'ACTIVE') AS officer_names,
            (SELECT COUNT(*) FROM program p WHERE p.department_id = d.department_id) AS program_count,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.department_id = d.department_id) AS student_count,
            (SELECT COUNT(*) FROM office o WHERE o.department_id = d.department_id AND o.status = 'ACTIVE') AS office_count
       FROM department d
       JOIN college c ON c.college_id = d.college_id
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, d.department_id ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    departmentId: Number(r.department_id),
    collegeId: Number(r.college_id),
    collegeCode: r.college_code,
    collegeName: r.college_name,
    name: r.name_en,
    status: r.status,
    departmentOfficer: r.officer_names ?? null,
    programCount: Number(r.program_count ?? 0),
    studentCount: Number(r.student_count ?? 0),
    officeCount: Number(r.office_count ?? 0),
  }));

  const totalNum = Number(total);
  return {
    ...paginatedResult({ page, pageSize, total: totalNum, items }),
    pagination: {
      page,
      pageSize,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    },
  };
}

// =========================================================================
// TAB 3: PROGRAMS (server-side search, filter, sort, pagination)
// =========================================================================

const PROG_SORT_MAP = {
  name: 'p.name_en',
  collegeName: 'c.name_en',
  departmentName: 'd.name_en',
  level: 'p.level',
  modality: 'p.modality',
  status: 'p.status',
  studentCount: 'student_count',
};

function buildProgramFilter(query = {}) {
  const where = ['1=1'];
  const params = [];
  if (query.q) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(p.name_en LIKE ? OR p.program_code LIKE ? OR c.name_en LIKE ? OR c.code LIKE ? OR d.name_en LIKE ?)');
    params.push(q, q, q, q, q);
  }
  if (query.collegeId && query.collegeId !== 'ALL') {
    const cid = Number(query.collegeId);
    if (Number.isInteger(cid) && cid > 0) {
      where.push('p.college_id = ?');
      params.push(cid);
    }
  }
  if (query.departmentId && query.departmentId !== 'ALL') {
    const did = Number(query.departmentId);
    if (Number.isInteger(did) && did > 0) {
      where.push('p.department_id = ?');
      params.push(did);
    }
  }
  if (query.level && query.level !== 'ALL') {
    where.push('p.level = ?');
    params.push(String(query.level).toUpperCase());
  }
  if (query.modality && query.modality !== 'ALL') {
    where.push('p.modality = ?');
    params.push(String(query.modality).toUpperCase());
  }
  if (query.status && query.status !== 'ALL') {
    where.push('p.status = ?');
    params.push(String(query.status).toUpperCase());
  }
  if (query.health === 'NO_STUDENTS') {
    where.push(
      `p.status = 'ACTIVE' AND NOT EXISTS (
         SELECT 1 FROM student_profile sp WHERE sp.program_id = p.program_id
       )`
    );
  } else if (query.health === 'INACTIVE') {
    where.push("p.status = 'INACTIVE'");
  }
  return { whereSql: where.join(' AND '), params };
}

export async function listAcademicPrograms(query = {}, db = getPool()) {
  const { page, pageSize, offset } = parsePagination(query);
  const { whereSql, params } = buildProgramFilter(query);
  const sortCol = PROG_SORT_MAP[query.sortBy] || 'p.name_en';
  const sortDir = String(query.sortDir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM program p
       JOIN college c ON c.college_id = p.college_id
       LEFT JOIN department d ON d.department_id = p.department_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT p.program_id, p.college_id, p.department_id, p.name_en, p.program_code,
            p.level, p.modality, p.track, p.duration_years, p.status,
            c.code AS college_code, c.name_en AS college_name,
            d.name_en AS department_name,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.program_id = p.program_id) AS student_count
       FROM program p
       JOIN college c ON c.college_id = p.college_id
       LEFT JOIN department d ON d.department_id = p.department_id
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, p.program_id ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    programId: Number(r.program_id),
    collegeId: Number(r.college_id),
    collegeCode: r.college_code,
    collegeName: r.college_name,
    departmentId: r.department_id ? Number(r.department_id) : null,
    departmentName: r.department_name ?? null,
    name: r.name_en,
    programCode: r.program_code ?? null,
    level: r.level,
    modality: r.modality,
    track: r.track ?? null,
    durationYears: r.duration_years !== null && r.duration_years !== undefined ? Number(r.duration_years) : null,
    status: r.status,
    studentCount: Number(r.student_count ?? 0),
  }));

  const totalNum = Number(total);
  return {
    ...paginatedResult({ page, pageSize, total: totalNum, items }),
    pagination: {
      page,
      pageSize,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    },
  };
}

// =========================================================================
// TAB 4: MODALITIES (Read-only controlled reference data + BR-021 form mapping)
// =========================================================================

export async function listAcademicModalities({ collegeId = null } = {}, db = getPool()) {
  const [formTypes] = await db.query(
    `SELECT type_code, name_en, official_form_no, form_no_status, suggest_level, suggest_modality
       FROM form_type
      WHERE status = 'ACTIVE'
      ORDER BY form_type_id`
  );

  const colWhere = collegeId ? 'AND college_id = ?' : '';
  const colParams = collegeId ? [Number(collegeId)] : [];

  const [progCounts] = await db.query(
    `SELECT modality, COUNT(*) AS cnt, SUM(status = 'ACTIVE') AS active_cnt
       FROM program
      WHERE 1=1 ${colWhere}
      GROUP BY modality`,
    colParams
  );
  const [studCounts] = await db.query(
    `SELECT modality, COUNT(*) AS cnt
       FROM student_profile
      WHERE 1=1 ${colWhere}
      GROUP BY modality`,
    colParams
  );

  const progByMod = new Map(progCounts.map((r) => [r.modality, { total: Number(r.cnt), active: Number(r.active_cnt) }]));
  const studByMod = new Map(studCounts.map((r) => [r.modality, Number(r.cnt)]));

  const formsForModality = (legacyMod) =>
    formTypes
      .filter((ft) => ft.suggest_modality === null || ft.suggest_modality === legacyMod)
      .map((ft) => ({
        typeCode: ft.type_code,
        name: ft.name_en,
        officialFormNo: ft.official_form_no ?? null,
        suggestLevel: ft.suggest_level ?? null,
      }));

  const workflowModalities = [
    {
      code: MODALITY.REGULAR,
      label: 'Regular',
      kind: 'WORKFLOW_MODALITY',
      description: 'Standard daytime full-time study modality driving clearance form suggestion (BR-021).',
      legacyModality: MODALITY.REGULAR,
      programCount: progByMod.get(MODALITY.REGULAR)?.active ?? 0,
      studentCount: studByMod.get(MODALITY.REGULAR) ?? 0,
      mappedForms: formsForModality(MODALITY.REGULAR),
      readOnly: true,
    },
    {
      code: MODALITY.EVENING,
      label: 'Evening',
      kind: 'WORKFLOW_MODALITY',
      description: 'Evening / continuing study modality driving Evening clearance form routing (BR-021).',
      legacyModality: MODALITY.EVENING,
      programCount: progByMod.get(MODALITY.EVENING)?.active ?? 0,
      studentCount: studByMod.get(MODALITY.EVENING) ?? 0,
      mappedForms: formsForModality(MODALITY.EVENING),
      readOnly: true,
    },
  ];

  // Also include verified AAU delivery modalities from ref_delivery_modality if populated
  let deliveryModalities = [];
  if (await hasTable(db, 'ref_delivery_modality')) {
    const [refRows] = await db.query(
      `SELECT rm.code, rm.label_en, rm.legacy_modality, rm.is_umbrella, rm.description, rm.verification_status,
              (SELECT COUNT(DISTINCT po.program_id)
                 FROM program_offering po
                 JOIN program p ON p.program_id = po.program_id
                WHERE po.delivery_modality_code = rm.code AND po.is_active = 1 AND p.status = 'ACTIVE'
                  ${collegeId ? 'AND p.college_id = ?' : ''}) AS offering_program_count,
              (SELECT COUNT(*)
                 FROM student_profile sp
                WHERE sp.delivery_modality_code = rm.code
                  ${collegeId ? 'AND sp.college_id = ?' : ''}) AS tagged_student_count
         FROM ref_delivery_modality rm
        WHERE rm.is_active = 1
        ORDER BY rm.sort_order`,
      collegeId ? [Number(collegeId), Number(collegeId)] : []
    );
    deliveryModalities = refRows.map((r) => ({
      code: r.code,
      label: r.label_en,
      kind: r.is_umbrella ? 'UMBRELLA_CATEGORY' : 'DELIVERY_MODALITY',
      legacyModality: r.legacy_modality,
      description: r.description ?? null,
      verificationStatus: r.verification_status,
      programCount: Number(r.offering_program_count ?? 0),
      studentCount: Number(r.tagged_student_count ?? 0),
      mappedForms: formsForModality(r.legacy_modality),
      readOnly: true,
    }));
  }

  return {
    controlledNotice:
      'Study modalities are controlled university reference data mapped to clearance forms (BR-021) and cannot be added or renamed here.',
    workflowModalities,
    deliveryModalities,
  };
}

// =========================================================================
// HIERARCHY TREE (College -> Departments -> Programs with counts)
// =========================================================================

export async function getAcademicHierarchyTree(query = {}, db = getPool()) {
  const statusFilter = query.status && query.status !== 'ALL' ? String(query.status).toUpperCase() : null;
  const qLower = query.q ? String(query.q).trim().toLowerCase() : '';

  const [colleges] = await db.query(
    `SELECT c.college_id, c.code, c.name_en, c.campus, c.unit_type, c.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.college_id = c.college_id) AS student_count
       FROM college c
      ${statusFilter ? 'WHERE c.status = ?' : ''}
      ORDER BY c.code`,
    statusFilter ? [statusFilter] : []
  );
  const [departments] = await db.query(
    `SELECT d.department_id, d.college_id, d.name_en, d.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.department_id = d.department_id) AS student_count
       FROM department d
      ${statusFilter ? 'WHERE d.status = ?' : ''}
      ORDER BY d.name_en`,
    statusFilter ? [statusFilter] : []
  );
  const [programs] = await db.query(
    `SELECT p.program_id, p.college_id, p.department_id, p.name_en, p.program_code, p.level, p.modality, p.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.program_id = p.program_id) AS student_count
       FROM program p
      ${statusFilter ? 'WHERE p.status = ?' : ''}
      ORDER BY p.name_en`,
    statusFilter ? [statusFilter] : []
  );

  const progsByDept = new Map();
  const directProgsByCol = new Map();
  for (const p of programs) {
    const item = {
      programId: Number(p.program_id),
      name: p.name_en,
      programCode: p.program_code ?? null,
      level: p.level,
      modality: p.modality,
      status: p.status,
      studentCount: Number(p.student_count ?? 0),
    };
    if (p.department_id) {
      const k = Number(p.department_id);
      if (!progsByDept.has(k)) progsByDept.set(k, []);
      progsByDept.get(k).push(item);
    } else {
      const k = Number(p.college_id);
      if (!directProgsByCol.has(k)) directProgsByCol.set(k, []);
      directProgsByCol.get(k).push(item);
    }
  }

  const deptsByCol = new Map();
  for (const d of departments) {
    const k = Number(d.college_id);
    if (!deptsByCol.has(k)) deptsByCol.set(k, []);
    deptsByCol.get(k).push({
      departmentId: Number(d.department_id),
      name: d.name_en,
      status: d.status,
      studentCount: Number(d.student_count ?? 0),
      programs: progsByDept.get(Number(d.department_id)) || [],
    });
  }

  const tree = [];
  for (const c of colleges) {
    const cid = Number(c.college_id);
    let colDepts = deptsByCol.get(cid) || [];
    let colDirectProgs = directProgsByCol.get(cid) || [];

    if (qLower) {
      const colMatches =
        c.code.toLowerCase().includes(qLower) ||
        c.name_en.toLowerCase().includes(qLower) ||
        c.campus.toLowerCase().includes(qLower);

      if (!colMatches) {
        colDepts = colDepts
          .map((d) => {
            const dMatch = d.name.toLowerCase().includes(qLower);
            const matchedProgs = dMatch
              ? d.programs
              : d.programs.filter((p) => p.name.toLowerCase().includes(qLower));
            return dMatch || matchedProgs.length > 0 ? { ...d, programs: matchedProgs } : null;
          })
          .filter(Boolean);
        colDirectProgs = colDirectProgs.filter((p) => p.name.toLowerCase().includes(qLower));
        if (colDepts.length === 0 && colDirectProgs.length === 0) continue;
      }
    }

    const totalProgs =
      colDirectProgs.length + colDepts.reduce((sum, d) => sum + d.programs.length, 0);

    tree.push({
      collegeId: cid,
      code: c.code,
      name: c.name_en,
      campus: c.campus,
      unitType: c.unit_type || 'COLLEGE',
      status: c.status,
      studentCount: Number(c.student_count ?? 0),
      departmentCount: colDepts.length,
      programCount: totalProgs,
      departments: colDepts,
      directPrograms: colDirectProgs,
    });
  }

  return { items: tree };
}

// =========================================================================
// ENTITY DETAIL DRAWER + AUDIT TIMELINE
// =========================================================================

async function loadAuditTimeline(db, entityTypeUpper, entityId) {
  const [rows] = await db.query(
    `SELECT al.audit_ref, al.action, al.actor_role_code, al.detail, al.occurred_at,
            u.full_name AS actor_name
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
      WHERE al.entity_type = ? AND al.entity_id = ?
      ORDER BY al.occurred_at DESC
      LIMIT 20`,
    [entityTypeUpper, Number(entityId)]
  );
  return rows.map((r) => {
    let parsed = null;
    try {
      parsed = typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail;
    } catch {
      parsed = null;
    }
    return {
      auditRef: r.audit_ref,
      action: r.action,
      actorName: r.actor_name || 'System',
      actorRoleCode: r.actor_role_code,
      reason: parsed?.reason ?? null,
      detail: parsed,
      createdAt: new Date(r.occurred_at).toISOString(),
    };
  });
}

export async function getAcademicEntityDetail(entityType, entityId, { scopedCollegeId = null } = {}, db = getPool()) {
  const type = String(entityType || '').toLowerCase();
  const id = Number(entityId);
  if (!Number.isInteger(id) || id <= 0) throw Errors.notFound('Entity not found.');

  if (type === 'college') {
    if (scopedCollegeId !== null && Number(scopedCollegeId) !== id) {
      throw Errors.notFound('Not found.');
    }
    const [[col]] = await db.query('SELECT * FROM college WHERE college_id = ? LIMIT 1', [id]);
    if (!col) throw Errors.notFound('College not found.');

    const [[counts]] = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM department WHERE college_id = ?) AS departments,
         (SELECT COUNT(*) FROM program WHERE college_id = ?) AS programs,
         (SELECT COUNT(*) FROM student_profile WHERE college_id = ?) AS students,
         (SELECT COUNT(*) FROM office WHERE college_id = ? AND status = 'ACTIVE') AS offices,
         (SELECT COUNT(*) FROM clearance_request WHERE college_id = ? AND status IN ('IN_REVIEW','RETURNED')) AS open_requests`,
      [id, id, id, id, id]
    );
    const [[admin]] = await db.query(
      `SELECT u.full_name, u.university_email
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
         JOIN user_account u ON u.user_id = ra.user_id
        WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
        LIMIT 1`,
      [id]
    );
    const [offices] = await db.query(
      "SELECT office_id, title_en, status FROM office WHERE college_id = ? AND status = 'ACTIVE' ORDER BY title_en LIMIT 12",
      [id]
    );
    const activity = scopedCollegeId === null ? await loadAuditTimeline(db, 'COLLEGE', id) : [];

    return {
      entityType: 'college',
      id,
      code: col.code,
      name: col.name_en,
      campus: col.campus,
      unitType: col.unit_type || 'COLLEGE',
      status: col.status,
      parent: { label: 'University', name: 'Addis Ababa University' },
      collegeAdmin: admin ? { fullName: admin.full_name, email: admin.university_email } : null,
      offices: offices.map((o) => ({ officeId: Number(o.office_id), title: o.title_en, status: o.status })),
      counts: {
        departments: Number(counts.departments ?? 0),
        programs: Number(counts.programs ?? 0),
        students: Number(counts.students ?? 0),
        offices: Number(counts.offices ?? 0),
        openRequests: Number(counts.open_requests ?? 0),
      },
      activity,
    };
  }

  if (type === 'department') {
    const [[dept]] = await db.query(
      `SELECT d.*, c.code AS college_code, c.name_en AS college_name, c.campus
         FROM department d
         JOIN college c ON c.college_id = d.college_id
        WHERE d.department_id = ?
        LIMIT 1`,
      [id]
    );
    if (!dept) throw Errors.notFound('Department not found.');
    if (scopedCollegeId !== null && Number(dept.college_id) !== Number(scopedCollegeId)) {
      throw Errors.notFound('Not found.');
    }

    const [[counts]] = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM program WHERE department_id = ?) AS programs,
         (SELECT COUNT(*) FROM student_profile WHERE department_id = ?) AS students,
         (SELECT COUNT(*) FROM office WHERE department_id = ? AND status = 'ACTIVE') AS offices,
         (SELECT COUNT(*)
            FROM clearance_request cr
            JOIN student_profile sp ON sp.user_id = cr.student_id
           WHERE sp.department_id = ? AND cr.status IN ('IN_REVIEW','RETURNED')) AS open_requests`,
      [id, id, id, id]
    );
    const [officers] = await db.query(
      `SELECT DISTINCT u.full_name, o.title_en AS office_title
         FROM office o
         JOIN role_assignment ra ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_DEPARTMENT_OFFICER'
         JOIN user_account u ON u.user_id = ra.user_id AND u.status = 'ACTIVE'
        WHERE o.department_id = ? AND o.status = 'ACTIVE'
        ORDER BY u.full_name`,
      [id]
    );
    const activity = scopedCollegeId === null ? await loadAuditTimeline(db, 'DEPARTMENT', id) : [];

    return {
      entityType: 'department',
      id,
      code: null,
      name: dept.name_en,
      campus: dept.campus,
      status: dept.status,
      parent: {
        label: 'College',
        collegeId: Number(dept.college_id),
        code: dept.college_code,
        name: dept.college_name,
      },
      departmentOfficers: officers.map((o) => ({ fullName: o.full_name, officeTitle: o.office_title })),
      counts: {
        programs: Number(counts.programs ?? 0),
        students: Number(counts.students ?? 0),
        offices: Number(counts.offices ?? 0),
        openRequests: Number(counts.open_requests ?? 0),
      },
      activity,
    };
  }

  if (type === 'program') {
    const [[prog]] = await db.query(
      `SELECT p.*, c.code AS college_code, c.name_en AS college_name, c.campus,
              d.name_en AS department_name
         FROM program p
         JOIN college c ON c.college_id = p.college_id
         LEFT JOIN department d ON d.department_id = p.department_id
        WHERE p.program_id = ?
        LIMIT 1`,
      [id]
    );
    if (!prog) throw Errors.notFound('Program not found.');
    if (scopedCollegeId !== null && Number(prog.college_id) !== Number(scopedCollegeId)) {
      throw Errors.notFound('Not found.');
    }

    const [[counts]] = await db.query(
      `SELECT
         (SELECT COUNT(*) FROM student_profile WHERE program_id = ?) AS students,
         (SELECT COUNT(*)
            FROM clearance_request cr
            JOIN student_profile sp ON sp.user_id = cr.student_id
           WHERE sp.program_id = ? AND cr.status IN ('IN_REVIEW','RETURNED')) AS open_requests`,
      [id, id]
    );

    let offerings = [];
    if (await hasTable(db, 'program_offering')) {
      const [offRows] = await db.query(
        `SELECT rm.code AS modalityCode, rm.label_en AS modalityLabel,
                rs.label_en AS scheduleLabel, rt.label_en AS termLabel
           FROM program_offering po
           JOIN ref_delivery_modality rm ON rm.code = po.delivery_modality_code
           JOIN ref_study_schedule rs ON rs.code = po.schedule_code
           JOIN ref_academic_term_category rt ON rt.code = po.term_category_code
          WHERE po.program_id = ? AND po.is_active = 1
          ORDER BY rm.sort_order`,
        [id]
      );
      offerings = offRows;
    }

    const activity = scopedCollegeId === null ? await loadAuditTimeline(db, 'PROGRAM', id) : [];

    return {
      entityType: 'program',
      id,
      code: prog.program_code ?? null,
      name: prog.name_en,
      level: prog.level,
      modality: prog.modality,
      track: prog.track ?? null,
      durationYears:
        prog.duration_years !== null && prog.duration_years !== undefined ? Number(prog.duration_years) : null,
      campus: prog.campus,
      status: prog.status,
      parent: {
        label: prog.department_name ? 'College · Department' : 'College',
        collegeId: Number(prog.college_id),
        code: prog.college_code,
        name: prog.department_name ? `${prog.college_name} · ${prog.department_name}` : prog.college_name,
      },
      offerings,
      counts: {
        students: Number(counts.students ?? 0),
        openRequests: Number(counts.open_requests ?? 0),
      },
      activity,
    };
  }

  throw Errors.notFound('Unknown entity type.');
}

// =========================================================================
// CREATE / EDIT / STATUS CHANGE (Transactional + Duplicate & Recode Guards + Audit)
// =========================================================================

export async function updateCollegeEntity(auth, collegeId, body, { db = getPool() } = {}) {
  const id = Number(collegeId);
  return withTransaction(async (conn) => {
    const [[before]] = await conn.query('SELECT * FROM college WHERE college_id = ? LIMIT 1', [id]);
    if (!before) throw Errors.notFound('College not found.');

    const nextCode = body.code ? body.code.trim().toUpperCase() : before.code;
    const nextName = body.name ? body.name.trim() : before.name_en;
    const nextCampus = body.campus ? body.campus.trim() : before.campus;
    const nextUnitType = body.unitType || before.unit_type || 'COLLEGE';

    const isRecode = nextCode !== before.code;
    if (isRecode) {
      if (!body.confirmRecode) {
        throw Errors.validation(
          'Changing a college code affects future CSV imports and display references. Confirm recoding to continue.',
          [{ field: 'confirmRecode', message: 'Confirmation is required when changing a code.' }]
        );
      }
      const [[dup]] = await conn.query(
        'SELECT college_id FROM college WHERE code = ? AND college_id <> ? LIMIT 1',
        [nextCode, id]
      );
      if (dup) {
        throw Errors.conflict(ERROR_CODES.DUPLICATE_CODE, `College code "${nextCode}" already exists.`, [
          { field: 'code', message: 'Duplicate college code.' },
        ]);
      }
    }

    const [[dupName]] = await conn.query(
      'SELECT college_id FROM college WHERE LOWER(name_en) = LOWER(?) AND college_id <> ? LIMIT 1',
      [nextName, id]
    );
    if (dupName) {
      throw Errors.conflict(ERROR_CODES.DUPLICATE_CODE, `A college named "${nextName}" already exists.`, [
        { field: 'name', message: 'Duplicate college name.' },
      ]);
    }

    await conn.query(
      'UPDATE college SET code = ?, name_en = ?, campus = ?, unit_type = ? WHERE college_id = ?',
      [nextCode, nextName, nextCampus, nextUnitType, id]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: id,
        action: isRecode ? 'COLLEGE_RECODED' : 'COLLEGE_UPDATED',
        entityType: 'COLLEGE',
        entityId: id,
        detail: {
          before: { code: before.code, name: before.name_en, campus: before.campus, unitType: before.unit_type },
          after: { code: nextCode, name: nextName, campus: nextCampus, unitType: nextUnitType },
          reason: body.reason || null,
        },
      },
      { db: conn }
    );

    return {
      collegeId: id,
      code: nextCode,
      name: nextName,
      campus: nextCampus,
      unitType: nextUnitType,
      status: before.status,
      recoded: isRecode,
    };
  }, { pool: db });
}

export async function createDepartmentEntity(auth, { collegeId, name }, { db = getPool() } = {}) {
  const cid = Number(collegeId);
  const cleanName = String(name || '').trim();
  return withTransaction(async (conn) => {
    const [[col]] = await conn.query('SELECT college_id FROM college WHERE college_id = ? LIMIT 1', [cid]);
    if (!col) throw Errors.notFound('Selected college was not found.');

    const [[dup]] = await conn.query(
      'SELECT department_id FROM department WHERE college_id = ? AND LOWER(name_en) = LOWER(?) LIMIT 1',
      [cid, cleanName]
    );
    if (dup) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `Department "${cleanName}" already exists in this college.`,
        [{ field: 'name', message: 'Duplicate department name within this college.' }]
      );
    }

    const [ins] = await conn.query(
      "INSERT INTO department (college_id, name_en, status) VALUES (?, ?, 'ACTIVE')",
      [cid, cleanName]
    );
    const departmentId = Number(ins.insertId);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: cid,
        action: 'DEPARTMENT_CREATED',
        entityType: 'DEPARTMENT',
        entityId: departmentId,
        detail: { after: { collegeId: cid, name: cleanName, status: 'ACTIVE' } },
      },
      { db: conn }
    );

    return { departmentId, collegeId: cid, name: cleanName, status: 'ACTIVE' };
  }, { pool: db });
}

export async function updateDepartmentEntity(auth, departmentId, body, { db = getPool() } = {}) {
  const id = Number(departmentId);
  return withTransaction(async (conn) => {
    const [[before]] = await conn.query('SELECT * FROM department WHERE department_id = ? LIMIT 1', [id]);
    if (!before) throw Errors.notFound('Department not found.');

    const nextCollegeId = body.collegeId ? Number(body.collegeId) : Number(before.college_id);
    const nextName = body.name ? body.name.trim() : before.name_en;

    const [[dup]] = await conn.query(
      'SELECT department_id FROM department WHERE college_id = ? AND LOWER(name_en) = LOWER(?) AND department_id <> ? LIMIT 1',
      [nextCollegeId, nextName, id]
    );
    if (dup) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `Department "${nextName}" already exists in the selected college.`,
        [{ field: 'name', message: 'Duplicate department name within this college.' }]
      );
    }

    await conn.query('UPDATE department SET college_id = ?, name_en = ? WHERE department_id = ?', [
      nextCollegeId,
      nextName,
      id,
    ]);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: nextCollegeId,
        action: 'DEPARTMENT_UPDATED',
        entityType: 'DEPARTMENT',
        entityId: id,
        detail: {
          before: { collegeId: Number(before.college_id), name: before.name_en },
          after: { collegeId: nextCollegeId, name: nextName },
          reason: body.reason || null,
        },
      },
      { db: conn }
    );

    return { departmentId: id, collegeId: nextCollegeId, name: nextName, status: before.status };
  }, { pool: db });
}

async function resolveQualificationCode(conn, level, requestedCode = null) {
  const cleaned = requestedCode ? String(requestedCode).trim().toUpperCase() : null;
  const candidate = cleaned || (level === 'GRADUATE' ? 'MASTERS' : 'BACHELORS');
  if (!(await hasTable(conn, 'ref_qualification_type'))) {
    return cleaned || null;
  }
  const [[row]] = await conn.query(
    'SELECT code, study_level_code FROM ref_qualification_type WHERE code = ? LIMIT 1',
    [candidate]
  );
  if (!row) {
    if (cleaned) {
      throw Errors.validation('Selected qualification type is not recognized.', [
        { field: 'qualificationCode', message: 'Choose a valid qualification type.' },
      ]);
    }
    return null;
  }
  if (cleaned && row.study_level_code && row.study_level_code !== level) {
    throw Errors.validation('Qualification type does not match the selected study level.', [
      { field: 'qualificationCode', message: 'Qualification must match the study level.' },
    ]);
  }
  return row.code;
}

export async function createProgramEntity(
  auth,
  {
    collegeId,
    schoolUnitId = null,
    departmentId = null,
    name,
    programCode = null,
    level,
    qualificationCode = null,
    modality,
    track = null,
    durationYears = null,
  },
  { db = getPool() } = {}
) {
  const cid = Number(collegeId);
  const did = departmentId ? Number(departmentId) : null;
  const cleanName = String(name || '').trim();
  const cleanCode = programCode ? String(programCode).trim().toUpperCase() : null;

  return withTransaction(async (conn) => {
    const [[col]] = await conn.query('SELECT college_id FROM college WHERE college_id = ? LIMIT 1', [cid]);
    if (!col) throw Errors.notFound('Selected college was not found.');

    let resolvedSchoolUnitId = schoolUnitId ? Number(schoolUnitId) : null;
    if (resolvedSchoolUnitId && (await hasTable(conn, 'academic_unit'))) {
      const [[school]] = await conn.query(
        "SELECT unit_id FROM academic_unit WHERE unit_id = ? AND college_id = ? AND unit_type = 'SCHOOL' LIMIT 1",
        [resolvedSchoolUnitId, cid]
      );
      if (!school) {
        throw Errors.validation('Selected constituent school does not belong to the chosen college.', [
          { field: 'schoolUnitId', message: 'Constituent school must belong to the selected college.' },
        ]);
      }
    }

    if (did) {
      const [[dept]] = await conn.query(
        'SELECT department_id, school_unit_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
        [did, cid]
      );
      if (!dept) {
        throw Errors.validation('Selected department does not belong to the chosen college.', [
          { field: 'departmentId', message: 'Department must belong to the selected college.' },
        ]);
      }
      if (!resolvedSchoolUnitId && dept.school_unit_id) {
        resolvedSchoolUnitId = Number(dept.school_unit_id);
      }
    }

    const [[dup]] = await conn.query(
      'SELECT program_id FROM program WHERE college_id = ? AND LOWER(name_en) = LOWER(?) AND level = ? AND modality = ? LIMIT 1',
      [cid, cleanName, level, modality]
    );
    if (dup) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `Program "${cleanName}" (${level} · ${modality}) already exists in this college.`,
        [{ field: 'name', message: 'Duplicate program in this college for the selected level and modality.' }]
      );
    }

    const resolvedQualificationCode = await resolveQualificationCode(conn, level, qualificationCode);

    const [ins] = await conn.query(
      `INSERT INTO program
         (college_id, school_unit_id, department_id, name_en, program_code, level, qualification_code, modality, track, duration_years, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [
        cid,
        resolvedSchoolUnitId,
        did,
        cleanName,
        cleanCode,
        level,
        resolvedQualificationCode,
        modality,
        track || null,
        durationYears ?? null,
      ]
    );
    const programId = Number(ins.insertId);

    // Keep program_offering in sync when table exists
    if (await hasTable(conn, 'program_offering')) {
      await conn.query(
        `INSERT IGNORE INTO program_offering
           (program_id, delivery_modality_code, schedule_code, term_category_code, duration_years, verification_status, is_active)
         VALUES (?, ?, ?, 'REGULAR_SEMESTER', ?, 'OFFICIALLY_VERIFIED', 1)`,
        [
          programId,
          modality === MODALITY.EVENING ? 'EXTENSION' : 'REGULAR',
          modality === MODALITY.EVENING ? 'EVENING' : 'DAYTIME',
          durationYears ?? null,
        ]
      );
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: cid,
        action: 'PROGRAM_CREATED',
        entityType: 'PROGRAM',
        entityId: programId,
        detail: {
          after: {
            collegeId: cid,
            schoolUnitId: resolvedSchoolUnitId,
            departmentId: did,
            name: cleanName,
            programCode: cleanCode,
            level,
            qualificationCode: resolvedQualificationCode,
            modality,
            durationYears: durationYears ?? null,
            status: 'ACTIVE',
          },
        },
      },
      { db: conn }
    );

    return {
      programId,
      collegeId: cid,
      schoolUnitId: resolvedSchoolUnitId,
      departmentId: did,
      name: cleanName,
      programCode: cleanCode,
      level,
      qualificationCode: resolvedQualificationCode,
      modality,
      durationYears: durationYears ?? null,
      status: 'ACTIVE',
    };
  }, { pool: db });
}

export async function updateProgramEntity(auth, programId, body, { db = getPool() } = {}) {
  const id = Number(programId);
  return withTransaction(async (conn) => {
    const [[before]] = await conn.query('SELECT * FROM program WHERE program_id = ? LIMIT 1', [id]);
    if (!before) throw Errors.notFound('Program not found.');

    const nextCollegeId = body.collegeId ? Number(body.collegeId) : Number(before.college_id);
    const nextDeptId =
      body.departmentId !== undefined ? (body.departmentId ? Number(body.departmentId) : null) : before.department_id;
    const nextName = body.name ? body.name.trim() : before.name_en;
    const nextCode =
      body.programCode !== undefined ? (body.programCode ? body.programCode.trim().toUpperCase() : null) : before.program_code;
    const nextLevel = body.level || before.level;
    const nextModality = body.modality || before.modality;
    const nextTrack = body.track !== undefined ? (body.track?.trim() || null) : before.track;
    const nextDuration =
      body.durationYears !== undefined ? (body.durationYears ? Number(body.durationYears) : null) : before.duration_years;

    const isRecode = nextCode !== before.program_code && Boolean(before.program_code);
    if (isRecode && !body.confirmRecode) {
      throw Errors.validation(
        'Changing a program code affects catalog and import references. Confirm recoding to continue.',
        [{ field: 'confirmRecode', message: 'Confirmation is required when changing a code.' }]
      );
    }

    let nextSchoolUnitId =
      body.schoolUnitId !== undefined
        ? body.schoolUnitId
          ? Number(body.schoolUnitId)
          : null
        : before.school_unit_id ?? null;

    if (nextDeptId) {
      const [[dept]] = await conn.query(
        'SELECT department_id, school_unit_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
        [nextDeptId, nextCollegeId]
      );
      if (!dept) {
        throw Errors.validation('Selected department does not belong to the chosen college.', [
          { field: 'departmentId', message: 'Department must belong to the selected college.' },
        ]);
      }
      if (body.schoolUnitId === undefined && !nextSchoolUnitId && dept.school_unit_id) {
        nextSchoolUnitId = Number(dept.school_unit_id);
      }
    }

    const requestedQual =
      body.qualificationCode !== undefined
        ? body.qualificationCode
        : nextLevel !== before.level
          ? null
          : before.qualification_code;
    const nextQualificationCode = await resolveQualificationCode(conn, nextLevel, requestedQual);

    const [[dup]] = await conn.query(
      `SELECT program_id FROM program
        WHERE college_id = ? AND LOWER(name_en) = LOWER(?) AND level = ? AND modality = ? AND program_id <> ?
        LIMIT 1`,
      [nextCollegeId, nextName, nextLevel, nextModality, id]
    );
    if (dup) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `Program "${nextName}" (${nextLevel} · ${nextModality}) already exists in this college.`,
        [{ field: 'name', message: 'Duplicate program in this college.' }]
      );
    }

    await conn.query(
      `UPDATE program
          SET college_id = ?, school_unit_id = ?, department_id = ?, name_en = ?, program_code = ?,
              level = ?, qualification_code = ?, modality = ?, track = ?, duration_years = ?
        WHERE program_id = ?`,
      [
        nextCollegeId,
        nextSchoolUnitId,
        nextDeptId,
        nextName,
        nextCode,
        nextLevel,
        nextQualificationCode,
        nextModality,
        nextTrack,
        nextDuration,
        id,
      ]
    );

    if (await hasTable(conn, 'program_offering')) {
      await conn.query(
        `INSERT IGNORE INTO program_offering
           (program_id, delivery_modality_code, schedule_code, term_category_code, duration_years, verification_status, is_active)
         VALUES (?, ?, ?, 'REGULAR_SEMESTER', ?, 'OFFICIALLY_VERIFIED', 1)`,
        [
          id,
          nextModality === MODALITY.EVENING ? 'EXTENSION' : 'REGULAR',
          nextModality === MODALITY.EVENING ? 'EVENING' : 'DAYTIME',
          nextDuration ?? null,
        ]
      );
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: nextCollegeId,
        action: isRecode ? 'PROGRAM_RECODED' : 'PROGRAM_UPDATED',
        entityType: 'PROGRAM',
        entityId: id,
        detail: {
          before: {
            collegeId: Number(before.college_id),
            departmentId: before.department_id ? Number(before.department_id) : null,
            name: before.name_en,
            programCode: before.program_code ?? null,
            level: before.level,
            modality: before.modality,
            durationYears: before.duration_years !== null ? Number(before.duration_years) : null,
          },
          after: {
            collegeId: nextCollegeId,
            departmentId: nextDeptId,
            name: nextName,
            programCode: nextCode,
            level: nextLevel,
            modality: nextModality,
            durationYears: nextDuration !== null ? Number(nextDuration) : null,
          },
          reason: body.reason || null,
        },
      },
      { db: conn }
    );

    return {
      programId: id,
      collegeId: nextCollegeId,
      departmentId: nextDeptId,
      name: nextName,
      programCode: nextCode,
      level: nextLevel,
      modality: nextModality,
      durationYears: nextDuration !== null ? Number(nextDuration) : null,
      status: before.status,
    };
  }, { pool: db });
}

async function applyStatusChangeInTx(conn, auth, entityType, id, nextStatus, reason) {
  const type = String(entityType).toLowerCase();
  const cleanReason = String(reason || '').trim();
  if (nextStatus === 'INACTIVE' && cleanReason.length < 3) {
    throw Errors.validation('A short reason (at least 3 characters) is required to deactivate.', [
      { field: 'reason', message: 'Reason is required for deactivation.' },
    ]);
  }

  if (type === 'college') {
    const [[before]] = await conn.query('SELECT college_id, code, name_en, status FROM college WHERE college_id = ? LIMIT 1', [id]);
    if (!before) throw Errors.notFound(`College #${id} not found.`);
    const [[linked]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM student_profile WHERE college_id = ?) AS students,
         (SELECT COUNT(*) FROM program WHERE college_id = ? AND status = 'ACTIVE') AS programs,
         (SELECT COUNT(*) FROM office WHERE college_id = ? AND status = 'ACTIVE') AS offices`,
      [id, id, id]
    );
    await conn.query('UPDATE college SET status = ? WHERE college_id = ?', [nextStatus, id]);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: id,
        action: nextStatus === 'INACTIVE' ? 'COLLEGE_DEACTIVATED' : 'COLLEGE_ACTIVATED',
        entityType: 'COLLEGE',
        entityId: id,
        detail: {
          before: { status: before.status },
          after: { status: nextStatus },
          reason: cleanReason || null,
          linkedCounts: {
            students: Number(linked.students ?? 0),
            programs: Number(linked.programs ?? 0),
            offices: Number(linked.offices ?? 0),
          },
        },
      },
      { db: conn }
    );
    return { entityType: 'college', id, status: nextStatus, linkedCounts: linked };
  }

  if (type === 'department') {
    const [[before]] = await conn.query(
      'SELECT department_id, college_id, name_en, status FROM department WHERE department_id = ? LIMIT 1',
      [id]
    );
    if (!before) throw Errors.notFound(`Department #${id} not found.`);
    const [[linked]] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM student_profile WHERE department_id = ?) AS students,
         (SELECT COUNT(*) FROM program WHERE department_id = ? AND status = 'ACTIVE') AS programs,
         (SELECT COUNT(*) FROM office WHERE department_id = ? AND status = 'ACTIVE') AS offices`,
      [id, id, id]
    );
    await conn.query('UPDATE department SET status = ? WHERE department_id = ?', [nextStatus, id]);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: Number(before.college_id),
        action: nextStatus === 'INACTIVE' ? 'DEPARTMENT_DEACTIVATED' : 'DEPARTMENT_ACTIVATED',
        entityType: 'DEPARTMENT',
        entityId: id,
        detail: {
          before: { status: before.status },
          after: { status: nextStatus },
          reason: cleanReason || null,
          linkedCounts: {
            students: Number(linked.students ?? 0),
            programs: Number(linked.programs ?? 0),
            offices: Number(linked.offices ?? 0),
          },
        },
      },
      { db: conn }
    );
    return { entityType: 'department', id, status: nextStatus, linkedCounts: linked };
  }

  if (type === 'program') {
    const [[before]] = await conn.query(
      'SELECT program_id, college_id, name_en, status FROM program WHERE program_id = ? LIMIT 1',
      [id]
    );
    if (!before) throw Errors.notFound(`Program #${id} not found.`);
    const [[linked]] = await conn.query(
      'SELECT COUNT(*) AS students FROM student_profile WHERE program_id = ?',
      [id]
    );
    await conn.query('UPDATE program SET status = ? WHERE program_id = ?', [nextStatus, id]);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: Number(before.college_id),
        action: nextStatus === 'INACTIVE' ? 'PROGRAM_DEACTIVATED' : 'PROGRAM_ACTIVATED',
        entityType: 'PROGRAM',
        entityId: id,
        detail: {
          before: { status: before.status },
          after: { status: nextStatus },
          reason: cleanReason || null,
          linkedCounts: { students: Number(linked.students ?? 0) },
        },
      },
      { db: conn }
    );
    return { entityType: 'program', id, status: nextStatus, linkedCounts: { students: Number(linked.students ?? 0) } };
  }

  throw Errors.validation('Invalid entity type.');
}

export async function changeAcademicEntityStatus(auth, entityType, id, { status, reason = null }, { db = getPool() } = {}) {
  return withTransaction((conn) => applyStatusChangeInTx(conn, auth, entityType, Number(id), status, reason), {
    pool: db,
  });
}

export async function bulkChangeAcademicStatus(
  auth,
  { entityType, ids, status, reason = null },
  { db = getPool() } = {}
) {
  const uniqueIds = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (uniqueIds.length === 0) {
    throw Errors.validation('Select at least one record.');
  }
  if (uniqueIds.length > MAX_BULK_STATUS_IDS) {
    throw Errors.validation(`Bulk status changes are limited to ${MAX_BULK_STATUS_IDS} records at a time.`);
  }
  if (status === 'INACTIVE' && String(reason || '').trim().length < 3) {
    throw Errors.validation('A short reason (at least 3 characters) is required to deactivate records.', [
      { field: 'reason', message: 'Reason is required for deactivation.' },
    ]);
  }

  return withTransaction(async (conn) => {
    const updated = [];
    for (const id of uniqueIds) {
      const res = await applyStatusChangeInTx(conn, auth, entityType, id, status, reason);
      updated.push(res);
    }
    return { entityType, status, updatedCount: updated.length };
  }, { pool: db });
}

// =========================================================================
// AUDITED CSV EXPORTS (Zero Personal Data, Capped to Filtered Result)
// =========================================================================

export async function exportAcademicStructureCsv(auth, query = {}, { db = getPool() } = {}) {
  const tab = String(query.tab || 'full').toLowerCase();
  let fileName = 'aau-academic-structure.csv';
  let csv = '';
  let rowCount = 0;

  if (tab === 'colleges') {
    const { whereSql, params } = buildCollegeFilter(query);
    const [rows] = await db.query(
      `SELECT c.code, c.name_en, c.campus, c.unit_type, c.status,
              (SELECT COUNT(*) FROM department d WHERE d.college_id = c.college_id) AS department_count,
              (SELECT COUNT(*) FROM program p WHERE p.college_id = c.college_id) AS program_count,
              (SELECT COUNT(*) FROM student_profile sp WHERE sp.college_id = c.college_id) AS student_count,
              (SELECT COUNT(*) FROM office o WHERE o.college_id = c.college_id AND o.status = 'ACTIVE') AS office_count
         FROM college c
        WHERE ${whereSql}
        ORDER BY c.code`,
      params
    );
    fileName = 'aau-colleges.csv';
    rowCount = rows.length;
    csv = buildCsv(
      ['Code', 'College / Unit', 'Type', 'Campus', 'Departments', 'Programs', 'Students', 'Active Offices', 'Status'],
      rows.map((r) => [
        r.code,
        r.name_en,
        r.unit_type || 'COLLEGE',
        r.campus,
        Number(r.department_count ?? 0),
        Number(r.program_count ?? 0),
        Number(r.student_count ?? 0),
        Number(r.office_count ?? 0),
        r.status,
      ])
    );
  } else if (tab === 'departments') {
    const { whereSql, params } = buildDepartmentFilter(query);
    const [rows] = await db.query(
      `SELECT c.code AS college_code, c.name_en AS college_name, d.name_en, d.status,
              (SELECT COUNT(*) FROM program p WHERE p.department_id = d.department_id) AS program_count,
              (SELECT COUNT(*) FROM student_profile sp WHERE sp.department_id = d.department_id) AS student_count,
              (SELECT COUNT(*) FROM office o WHERE o.department_id = d.department_id AND o.status = 'ACTIVE') AS office_count
         FROM department d
         JOIN college c ON c.college_id = d.college_id
        WHERE ${whereSql}
        ORDER BY c.code, d.name_en`,
      params
    );
    fileName = 'aau-departments.csv';
    rowCount = rows.length;
    csv = buildCsv(
      ['College Code', 'College', 'Department', 'Programs', 'Students', 'Active Offices', 'Status'],
      rows.map((r) => [
        r.college_code,
        r.college_name,
        r.name_en,
        Number(r.program_count ?? 0),
        Number(r.student_count ?? 0),
        Number(r.office_count ?? 0),
        r.status,
      ])
    );
  } else if (tab === 'programs') {
    const { whereSql, params } = buildProgramFilter(query);
    const [rows] = await db.query(
      `SELECT c.code AS college_code, c.name_en AS college_name, d.name_en AS department_name,
              p.name_en, p.program_code, p.level, p.modality, p.duration_years, p.status,
              (SELECT COUNT(*) FROM student_profile sp WHERE sp.program_id = p.program_id) AS student_count
         FROM program p
         JOIN college c ON c.college_id = p.college_id
         LEFT JOIN department d ON d.department_id = p.department_id
        WHERE ${whereSql}
        ORDER BY c.code, d.name_en, p.name_en`,
      params
    );
    fileName = 'aau-programs.csv';
    rowCount = rows.length;
    csv = buildCsv(
      ['College Code', 'College', 'Department', 'Program', 'Program Code', 'Level', 'Modality', 'Duration (Years)', 'Students', 'Status'],
      rows.map((r) => [
        r.college_code,
        r.college_name,
        r.department_name || '',
        r.name_en,
        r.program_code || '',
        r.level,
        r.modality,
        r.duration_years ?? '',
        Number(r.student_count ?? 0),
        r.status,
      ])
    );
  } else if (tab === 'modalities') {
    const data = await listAcademicModalities({}, db);
    const combined = [...data.workflowModalities, ...data.deliveryModalities];
    fileName = 'aau-modalities.csv';
    rowCount = combined.length;
    csv = buildCsv(
      ['Code', 'Modality', 'Kind', 'Clearance Forms (BR-021)', 'Programs', 'Students'],
      combined.map((m) => [
        m.code,
        m.label,
        m.kind,
        (m.mappedForms || []).map((f) => f.typeCode).join('; '),
        m.programCount,
        m.studentCount,
      ])
    );
  } else {
    // Full flat academic structure export (zero personal data)
    const { whereSql, params } = buildProgramFilter(query);
    const [rows] = await db.query(
      `SELECT c.code AS college_code, c.name_en AS college_name, c.campus,
              COALESCE(d.name_en, '') AS department_name,
              p.name_en AS program_name,
              COALESCE(p.program_code, '') AS program_code,
              p.level, p.modality,
              COALESCE(p.duration_years, '') AS duration_years,
              p.status
         FROM program p
         JOIN college c ON c.college_id = p.college_id
         LEFT JOIN department d ON d.department_id = p.department_id
        WHERE ${whereSql}
        ORDER BY c.code, d.name_en, p.name_en`,
      params
    );
    fileName = 'aau-academic-structure-full.csv';
    rowCount = rows.length;
    csv = buildCsv(
      ['College Code', 'College', 'Campus', 'Department', 'Program', 'Program Code', 'Level', 'Modality', 'Duration (Years)', 'Status'],
      rows.map((r) => [
        r.college_code,
        r.college_name,
        r.campus,
        r.department_name,
        r.program_name,
        r.program_code,
        r.level,
        r.modality,
        r.duration_years,
        r.status,
      ])
    );
  }

  await writeAudit(
    {
      actorId: auth.userId,
      actorRoleCode: auth.primaryRoleCode,
      action: 'ACADEMIC_STRUCTURE_EXPORTED',
      entityType: 'ACADEMIC_STRUCTURE',
      detail: {
        tab,
        rowCount,
        filters: {
          q: query.q || null,
          collegeId: query.collegeId || null,
          departmentId: query.departmentId || null,
          level: query.level || null,
          modality: query.modality || null,
          status: query.status || null,
          health: query.health || null,
        },
      },
    },
    { db }
  );

  return { fileName, csv, rowCount };
}

export { STUDY_LEVEL };
