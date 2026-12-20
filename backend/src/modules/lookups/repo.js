import { getPool } from '../../db/pool.js';

export async function findOfficeTypes(db = getPool()) {
  const [rows] = await db.query(
    `SELECT ot.type_code AS typeCode,
            ot.default_title_en AS defaultTitle,
            r.role_code AS defaultRoleCode,
            ot.is_department_scoped AS isDepartmentScoped
       FROM office_type ot
       JOIN role r ON r.role_id = ot.default_role_id
      ORDER BY ot.office_type_id`
  );
  return rows;
}

export async function findPilotRoles(db = getPool()) {
  const [rows] = await db.query(
    `SELECT role_code AS roleCode, default_title AS title, is_approving AS isApproving
       FROM role
      WHERE is_pilot = 1
      ORDER BY role_id`
  );
  return rows;
}

export async function findActiveColleges(collegeId = null, db = getPool()) {
  const where = ["c.status = 'ACTIVE'"];
  const params = [];
  if (collegeId !== null) {
    where.push('c.college_id = ?');
    params.push(collegeId);
  }
  const [rows] = await db.query(
    `SELECT c.college_id AS collegeId,
            c.code,
            c.name_en AS name,
            c.campus,
            c.unit_type AS unitType,
            c.verification_status AS verificationStatus,
            c.source_url AS sourceUrl,
            (SELECT COUNT(*) FROM academic_unit au
              WHERE au.college_id = c.college_id AND au.unit_type = 'SCHOOL'
                AND au.status = 'ACTIVE'
                AND au.parent_unit_id IS NOT NULL
                AND au.parent_unit_id <> (SELECT unit_id FROM academic_unit WHERE unit_type = 'UNIVERSITY' LIMIT 1)) AS schoolCount,
            (SELECT COUNT(*) FROM department d WHERE d.college_id = c.college_id AND d.status = 'ACTIVE') AS departmentCount,
            (SELECT COUNT(*) FROM program p WHERE p.college_id = c.college_id AND p.status = 'ACTIVE') AS programCount
       FROM college c
      WHERE ${where.join(' AND ')}
      ORDER BY FIELD(c.unit_type, 'COLLEGE', 'SCHOOL', 'INSTITUTE'), c.name_en`,
    params
  );
  return rows;
}

export async function findSchoolsByCollege(collegeId = null, db = getPool()) {
  const where = [
    "au.status = 'ACTIVE'",
    "au.unit_type = 'SCHOOL'",
    'au.college_id IS NOT NULL',
    "au.parent_unit_id IS NOT NULL",
    "parent.unit_type <> 'UNIVERSITY'",
  ];
  const params = [];
  if (collegeId !== null) {
    where.push('au.college_id = ?');
    params.push(Number(collegeId));
  }
  const [rows] = await db.query(
    `SELECT au.unit_id AS schoolUnitId,
            au.college_id AS collegeId,
            au.name_en AS name,
            au.campus,
            au.verification_status AS verificationStatus,
            au.source_url AS sourceUrl
       FROM academic_unit au
       JOIN academic_unit parent ON parent.unit_id = au.parent_unit_id
      WHERE ${where.join(' AND ')}
      ORDER BY au.name_en`,
    params
  );
  return rows;
}

export async function findDepartmentsFiltered({ collegeId = null, schoolUnitId = null } = {}, db = getPool()) {
  const where = ["d.status = 'ACTIVE'"];
  const params = [];
  if (collegeId !== null) {
    where.push('d.college_id = ?');
    params.push(Number(collegeId));
  }
  if (schoolUnitId !== null) {
    where.push('d.school_unit_id = ?');
    params.push(Number(schoolUnitId));
  }
  const [rows] = await db.query(
    `SELECT d.department_id AS departmentId,
            d.college_id AS collegeId,
            d.school_unit_id AS schoolUnitId,
            d.name_en AS name,
            d.unit_type AS unitType,
            d.verification_status AS verificationStatus,
            d.source_url AS sourceUrl
       FROM department d
      WHERE ${where.join(' AND ')}
      ORDER BY d.name_en`,
    params
  );
  return rows;
}

export async function findProgramsFiltered(
  { collegeId = null, schoolUnitId = null, departmentId = null, level = null, qualificationCode = null } = {},
  db = getPool()
) {
  const where = ["p.status = 'ACTIVE'"];
  const params = [];
  if (collegeId !== null) {
    where.push('p.college_id = ?');
    params.push(Number(collegeId));
  }
  if (schoolUnitId !== null) {
    where.push('COALESCE(p.school_unit_id, d.school_unit_id) = ?');
    params.push(Number(schoolUnitId));
  }
  if (departmentId !== null) {
    where.push('p.department_id = ?');
    params.push(Number(departmentId));
  }
  if (level) {
    where.push('p.level = ?');
    params.push(String(level).toUpperCase());
  }
  if (qualificationCode) {
    where.push('p.qualification_code = ?');
    params.push(String(qualificationCode).toUpperCase());
  }

  const [programs] = await db.query(
    `SELECT p.program_id AS programId,
            p.college_id AS collegeId,
            COALESCE(p.school_unit_id, d.school_unit_id) AS schoolUnitId,
            p.department_id AS departmentId,
            p.name_en AS name,
            p.program_code AS programCode,
            p.moe_code AS moeCode,
            p.name_am AS nameAm,
            p.level,
            p.qualification_code AS qualificationCode,
            p.modality,
            p.duration_years AS durationYears,
            p.calendar_category_code AS calendarCategoryCode,
            p.academic_year_tag AS academicYearTag,
            p.verification_status AS verificationStatus,
            p.source_url AS sourceUrl,
            p.research_notes AS researchNotes
       FROM program p
       LEFT JOIN department d ON d.department_id = p.department_id
      WHERE ${where.join(' AND ')}
      ORDER BY p.name_en`,
    params
  );

  if (programs.length === 0) return [];

  const progIds = programs.map((p) => Number(p.programId));
  const [offerings] = await db.query(
    `SELECT po.offering_id AS offeringId,
            po.program_id AS programId,
            po.delivery_modality_code AS deliveryModalityCode,
            rm.label_en AS deliveryModalityLabel,
            rm.legacy_modality AS legacyModality,
            po.schedule_code AS scheduleCode,
            rs.label_en AS scheduleLabel,
            po.term_category_code AS termCategoryCode,
            rt.label_en AS termCategoryLabel,
            po.duration_years AS durationYears,
            po.academic_year_tag AS academicYearTag,
            po.verification_status AS verificationStatus
       FROM program_offering po
       JOIN ref_delivery_modality rm ON rm.code = po.delivery_modality_code
       JOIN ref_study_schedule rs ON rs.code = po.schedule_code
       JOIN ref_academic_term_category rt ON rt.code = po.term_category_code
      WHERE po.is_active = 1
        AND po.program_id IN (${progIds.map(() => '?').join(',')})
      ORDER BY rm.sort_order, rs.sort_order, rt.sort_order`,
    progIds
  );

  const offeringsByProg = new Map();
  for (const o of offerings) {
    const pid = Number(o.programId);
    if (!offeringsByProg.has(pid)) offeringsByProg.set(pid, []);
    offeringsByProg.get(pid).push({
      offeringId: Number(o.offeringId),
      deliveryModalityCode: o.deliveryModalityCode,
      deliveryModalityLabel: o.deliveryModalityLabel,
      legacyModality: o.legacyModality,
      scheduleCode: o.scheduleCode,
      scheduleLabel: o.scheduleLabel,
      termCategoryCode: o.termCategoryCode,
      termCategoryLabel: o.termCategoryLabel,
      durationYears: o.durationYears !== null ? Number(o.durationYears) : null,
      academicYearTag: o.academicYearTag ?? null,
      verificationStatus: o.verificationStatus,
    });
  }

  return programs.map((p) => ({
    programId: Number(p.programId),
    collegeId: Number(p.collegeId),
    schoolUnitId: p.schoolUnitId ? Number(p.schoolUnitId) : null,
    departmentId: p.departmentId ? Number(p.departmentId) : null,
    name: p.name,
    programCode: p.programCode ?? null,
    moeCode: p.moeCode ?? null,
    nameAm: p.nameAm ?? null,
    level: p.level,
    qualificationCode: p.qualificationCode ?? null,
    modality: p.modality,
    durationYears: p.durationYears !== null ? Number(p.durationYears) : null,
    calendarCategoryCode: p.calendarCategoryCode ?? null,
    academicYearTag: p.academicYearTag ?? null,
    verificationStatus: p.verificationStatus,
    sourceUrl: p.sourceUrl ?? null,
    researchNotes: p.researchNotes ?? null,
    offerings: offeringsByProg.get(Number(p.programId)) || [],
  }));
}

export async function findProgramOfferings(programId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT po.offering_id AS offeringId,
            po.program_id AS programId,
            po.delivery_modality_code AS deliveryModalityCode,
            rm.label_en AS deliveryModalityLabel,
            rm.legacy_modality AS legacyModality,
            po.schedule_code AS scheduleCode,
            rs.label_en AS scheduleLabel,
            po.term_category_code AS termCategoryCode,
            rt.label_en AS termCategoryLabel,
            po.duration_years AS durationYears,
            po.academic_year_tag AS academicYearTag,
            po.verification_status AS verificationStatus,
            po.source_url AS sourceUrl
       FROM program_offering po
       JOIN ref_delivery_modality rm ON rm.code = po.delivery_modality_code
       JOIN ref_study_schedule rs ON rs.code = po.schedule_code
       JOIN ref_academic_term_category rt ON rt.code = po.term_category_code
      WHERE po.program_id = ? AND po.is_active = 1
      ORDER BY rm.sort_order, rs.sort_order, rt.sort_order`,
    [Number(programId)]
  );
  return rows.map((o) => ({
    offeringId: Number(o.offeringId),
    programId: Number(o.programId),
    deliveryModalityCode: o.deliveryModalityCode,
    deliveryModalityLabel: o.deliveryModalityLabel,
    legacyModality: o.legacyModality,
    scheduleCode: o.scheduleCode,
    scheduleLabel: o.scheduleLabel,
    termCategoryCode: o.termCategoryCode,
    termCategoryLabel: o.termCategoryLabel,
    durationYears: o.durationYears !== null ? Number(o.durationYears) : null,
    academicYearTag: o.academicYearTag ?? null,
    verificationStatus: o.verificationStatus,
    sourceUrl: o.sourceUrl ?? null,
  }));
}

export async function findAcademicReferenceClassifications(db = getPool()) {
  const [
    [studyLevels],
    [qualificationTypes],
    [deliveryModalities],
    [studySchedules],
    [academicTermCategories],
    [studentPopulations],
    [admissionPathways],
    [programArrangements],
    [academicStatuses],
    [sources],
  ] = await Promise.all([
    db.query(
      'SELECT code, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_study_level WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, study_level_code AS studyLevelCode, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_qualification_type WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, is_umbrella AS isUmbrella, is_selectable AS isSelectable, legacy_modality AS legacyModality, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_delivery_modality WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_study_schedule WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, calendar_kind AS calendarKind, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_academic_term_category WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, dimension_group AS dimensionGroup, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_student_population WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_admission_pathway WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_program_arrangement WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT code, label_en AS label, description, source_ref AS sourceRef, source_url AS sourceUrl, verification_status AS verificationStatus FROM ref_academic_status WHERE is_active = 1 ORDER BY sort_order'
    ),
    db.query(
      'SELECT source_code AS sourceCode, title, url, authority_level AS authorityLevel, access_status AS accessStatus, verification_status AS verificationStatus, notes FROM ref_source_register ORDER BY source_code'
    ),
  ]);

  return {
    studyLevels,
    qualificationTypes,
    deliveryModalities: deliveryModalities.map((m) => ({
      ...m,
      isUmbrella: Boolean(m.isUmbrella),
      isSelectable: Boolean(m.isSelectable),
    })),
    studySchedules,
    academicTermCategories,
    studentPopulations,
    admissionPathways,
    programArrangements,
    academicStatuses,
    sources,
  };
}
