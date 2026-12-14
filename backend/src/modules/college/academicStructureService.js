import { getPool } from '../../db/pool.js';
import { writeAudit } from '../../services/auditService.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import {
  getAcademicEntityDetail,
  listAcademicDepartments,
  listAcademicModalities,
  listAcademicPrograms,
} from '../admin/academicStructureService.js';

function requireCollegeId(auth) {
  const collegeId = Number(auth?.primaryAssignment?.college_id);
  if (!Number.isInteger(collegeId) || collegeId <= 0) {
    throw Errors.forbidden(ERROR_CODES.FORBIDDEN, 'No college assignment found for this account.');
  }
  return collegeId;
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(headers, rows) {
  const head = headers.map(csvCell).join(',');
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  return `\uFEFF${head}\r\n${body}`;
}

/**
 * College-scoped Academic Structure overview (read-only, strictly scoped to own college).
 */
export async function getCollegeAcademicOverview(auth, db = getPool()) {
  const collegeId = requireCollegeId(auth);

  const [[col]] = await db.query(
    'SELECT college_id, code, name_en, campus, unit_type, status FROM college WHERE college_id = ? LIMIT 1',
    [collegeId]
  );
  if (!col) throw Errors.notFound('Assigned college not found.');

  const [[deptAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'ACTIVE') AS active_count
       FROM department
      WHERE college_id = ?`,
    [collegeId]
  );
  const [[progAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'ACTIVE') AS active_count
       FROM program
      WHERE college_id = ?`,
    [collegeId]
  );
  const [[studAgg]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(sp.modality = 'REGULAR') AS regular_count,
            SUM(sp.modality = 'EVENING') AS evening_count
       FROM student_profile sp
       JOIN user_account u ON u.user_id = sp.user_id
      WHERE sp.college_id = ? AND u.status IN ('ACTIVE', 'INVITED')`,
    [collegeId]
  );
  const [[officeAgg]] = await db.query(
    "SELECT COUNT(*) AS active_count FROM office WHERE college_id = ? AND status = 'ACTIVE'",
    [collegeId]
  );

  const [deptChartRows] = await db.query(
    `SELECT d.department_id, d.name_en,
            COUNT(sp.user_id) AS student_count,
            (SELECT COUNT(*) FROM program p WHERE p.department_id = d.department_id AND p.status = 'ACTIVE') AS program_count
       FROM department d
       LEFT JOIN student_profile sp ON sp.department_id = d.department_id
       LEFT JOIN user_account u ON u.user_id = sp.user_id AND u.status IN ('ACTIVE', 'INVITED')
      WHERE d.college_id = ? AND d.status = 'ACTIVE'
      GROUP BY d.department_id, d.name_en
      ORDER BY student_count DESC, program_count DESC, d.name_en ASC
      LIMIT 8`,
    [collegeId]
  );

  const regularStudents = Number(studAgg?.regular_count ?? 0);
  const eveningStudents = Number(studAgg?.evening_count ?? 0);

  return {
    college: {
      collegeId: Number(col.college_id),
      code: col.code,
      name: col.name_en,
      campus: col.campus,
      unitType: col.unit_type || 'COLLEGE',
      status: col.status,
    },
    kpis: {
      departmentsTotal: Number(deptAgg?.total ?? 0),
      departmentsActive: Number(deptAgg?.active_count ?? 0),
      programsTotal: Number(progAgg?.total ?? 0),
      programsActive: Number(progAgg?.active_count ?? 0),
      studentsTotal: Number(studAgg?.total ?? 0),
      regularStudents,
      eveningStudents,
      activeOffices: Number(officeAgg?.active_count ?? 0),
    },
    charts: {
      studentsByDepartment: deptChartRows.map((r) => ({
        departmentId: Number(r.department_id),
        shortName: r.name_en.replace(/^Department of\s+/i, '').slice(0, 14),
        name: r.name_en,
        students: Number(r.student_count ?? 0),
        programs: Number(r.program_count ?? 0),
      })),
      modalitySplit: [
        { key: 'REGULAR', label: 'Regular', value: regularStudents },
        { key: 'EVENING', label: 'Evening', value: eveningStudents },
      ],
    },
  };
}

export async function listCollegeAcademicDepartments(auth, query = {}, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  return listAcademicDepartments({ ...query, collegeId }, db);
}

export async function listCollegeAcademicPrograms(auth, query = {}, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  return listAcademicPrograms({ ...query, collegeId }, db);
}

export async function listCollegeAcademicModalities(auth, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  return listAcademicModalities({ collegeId }, db);
}

export async function getCollegeAcademicTree(auth, query = {}, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  const statusFilter = query.status && query.status !== 'ALL' ? String(query.status).toUpperCase() : null;
  const qLower = query.q ? String(query.q).trim().toLowerCase() : '';

  const [[col]] = await db.query(
    `SELECT c.college_id, c.code, c.name_en, c.campus, c.unit_type, c.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.college_id = c.college_id) AS student_count
       FROM college c
      WHERE c.college_id = ?
      LIMIT 1`,
    [collegeId]
  );
  if (!col) throw Errors.notFound('Assigned college not found.');

  const [departments] = await db.query(
    `SELECT d.department_id, d.name_en, d.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.department_id = d.department_id) AS student_count
       FROM department d
      WHERE d.college_id = ? ${statusFilter ? 'AND d.status = ?' : ''}
      ORDER BY d.name_en`,
    statusFilter ? [collegeId, statusFilter] : [collegeId]
  );

  const [programs] = await db.query(
    `SELECT p.program_id, p.department_id, p.name_en, p.program_code, p.level, p.modality, p.status,
            (SELECT COUNT(*) FROM student_profile sp WHERE sp.program_id = p.program_id) AS student_count
       FROM program p
      WHERE p.college_id = ? ${statusFilter ? 'AND p.status = ?' : ''}
      ORDER BY p.name_en`,
    statusFilter ? [collegeId, statusFilter] : [collegeId]
  );

  const progsByDept = new Map();
  let directPrograms = [];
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
      directPrograms.push(item);
    }
  }

  let deptNodes = departments.map((d) => ({
    departmentId: Number(d.department_id),
    name: d.name_en,
    status: d.status,
    studentCount: Number(d.student_count ?? 0),
    programs: progsByDept.get(Number(d.department_id)) || [],
  }));

  if (qLower) {
    deptNodes = deptNodes
      .map((d) => {
        const dMatch = d.name.toLowerCase().includes(qLower);
        const matchedProgs = dMatch
          ? d.programs
          : d.programs.filter((p) => p.name.toLowerCase().includes(qLower));
        return dMatch || matchedProgs.length > 0 ? { ...d, programs: matchedProgs } : null;
      })
      .filter(Boolean);
    directPrograms = directPrograms.filter((p) => p.name.toLowerCase().includes(qLower));
  }

  const totalProgs =
    directPrograms.length + deptNodes.reduce((sum, d) => sum + d.programs.length, 0);

  return {
    items: [
      {
        collegeId: Number(col.college_id),
        code: col.code,
        name: col.name_en,
        campus: col.campus,
        unitType: col.unit_type || 'COLLEGE',
        status: col.status,
        studentCount: Number(col.student_count ?? 0),
        departmentCount: deptNodes.length,
        programCount: totalProgs,
        departments: deptNodes,
        directPrograms,
      },
    ],
  };
}

/**
 * Returns detail only if entity belongs to the College Admin's college;
 * returns 404 for any other college's entity (no cross-college existence leak).
 */
export async function getCollegeAcademicDetail(auth, entityType, entityId, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  return getAcademicEntityDetail(entityType, entityId, { scopedCollegeId: collegeId }, db);
}

/**
 * Audited college-scoped CSV export (zero personal data).
 */
export async function exportCollegeAcademicCsv(auth, query = {}, db = getPool()) {
  const collegeId = requireCollegeId(auth);
  const tab = String(query.tab || 'departments').toLowerCase();
  const statusFilter = query.status && query.status !== 'ALL' ? String(query.status).toUpperCase() : null;
  const q = query.q ? `%${String(query.q).trim()}%` : null;

  let fileName = `aau-college-academic-${tab}.csv`;
  let csv = '';
  let rowCount = 0;

  if (tab === 'departments') {
    const where = ['d.college_id = ?'];
    const params = [collegeId];
    if (q) {
      where.push('d.name_en LIKE ?');
      params.push(q);
    }
    if (statusFilter) {
      where.push('d.status = ?');
      params.push(statusFilter);
    }
    const [rows] = await db.query(
      `SELECT c.code AS college_code, c.name_en AS college_name, d.name_en, d.status,
              (SELECT COUNT(*) FROM program p WHERE p.department_id = d.department_id) AS program_count,
              (SELECT COUNT(*) FROM student_profile sp WHERE sp.department_id = d.department_id) AS student_count,
              (SELECT COUNT(*) FROM office o WHERE o.department_id = d.department_id AND o.status = 'ACTIVE') AS office_count
         FROM department d
         JOIN college c ON c.college_id = d.college_id
        WHERE ${where.join(' AND ')}
        ORDER BY d.name_en`,
      params
    );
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
    const where = ['p.college_id = ?'];
    const params = [collegeId];
    if (q) {
      where.push('(p.name_en LIKE ? OR p.program_code LIKE ? OR d.name_en LIKE ?)');
      params.push(q, q, q);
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
    if (statusFilter) {
      where.push('p.status = ?');
      params.push(statusFilter);
    }
    const [rows] = await db.query(
      `SELECT c.code AS college_code, d.name_en AS department_name, p.name_en, p.program_code,
              p.level, p.modality, p.duration_years, p.status,
              (SELECT COUNT(*) FROM student_profile sp WHERE sp.program_id = p.program_id) AS student_count
         FROM program p
         JOIN college c ON c.college_id = p.college_id
         LEFT JOIN department d ON d.department_id = p.department_id
        WHERE ${where.join(' AND ')}
        ORDER BY p.name_en`,
      params
    );
    rowCount = rows.length;
    csv = buildCsv(
      ['College Code', 'Department', 'Program', 'Program Code', 'Level', 'Modality', 'Duration (Years)', 'Students', 'Status'],
      rows.map((r) => [
        r.college_code,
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
  } else {
    const modData = await listAcademicModalities({ collegeId }, db);
    const rows = modData.workflowModalities;
    rowCount = rows.length;
    fileName = 'aau-college-academic-modalities.csv';
    csv = buildCsv(
      ['Modality Code', 'Label', 'Active Programs', 'Students', 'Mapped Clearance Forms'],
      rows.map((m) => [
        m.code,
        m.label,
        m.programCount,
        m.studentCount,
        m.mappedForms.map((f) => f.typeCode).join('; '),
      ])
    );
  }

  await writeAudit(
    {
      actorId: auth.userId,
      actorRoleCode: auth.primaryRoleCode,
      collegeId,
      action: 'COLLEGE_ACADEMIC_STRUCTURE_EXPORTED',
      entityType: 'ACADEMIC_STRUCTURE',
      detail: {
        tab,
        rowCount,
        collegeId,
      },
    },
    { db }
  );

  return { fileName, csv };
}
