import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool } from '../db/pool.js';
import { runIdempotentMigrations } from '../db/migrations.js';
import {
  ACADEMIC_STATUSES,
  ACADEMIC_TERM_CATEGORIES,
  ADMISSION_PATHWAYS,
  DELIVERY_MODALITIES,
  PROGRAM_ARRANGEMENTS,
  QUALIFICATION_TYPES,
  SOURCE_REGISTER,
  STUDENT_POPULATIONS,
  STUDY_LEVELS,
  STUDY_SCHEDULES,
} from './aauClassifications.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_PATH = path.join(__dirname, 'data', 'aauReferenceCatalog.json');

export function loadAauReferenceCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
}

function legacyModalityForOfferings(offerings = []) {
  const hasRegular = offerings.some((o) => o.deliveryModalityCode === 'REGULAR');
  return hasRegular ? 'REGULAR' : 'EVENING';
}

async function upsertAcademicUnit(
  conn,
  {
    parentUnitId = null,
    collegeId = null,
    code = null,
    nameEn,
    unitType,
    campus = null,
    isAcademic = 1,
    sourceUrl = null,
    verificationStatus = 'OFFICIALLY_VERIFIED',
    researchNotes = null,
  }
) {
  await conn.query(
    `INSERT INTO academic_unit
       (parent_unit_id, college_id, code, name_en, unit_type, campus, is_academic,
        source_url, verification_status, research_notes, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
     ON DUPLICATE KEY UPDATE
       college_id = COALESCE(VALUES(college_id), college_id),
       code = COALESCE(VALUES(code), code),
       campus = COALESCE(VALUES(campus), campus),
       source_url = COALESCE(VALUES(source_url), source_url),
       verification_status = VALUES(verification_status),
       research_notes = COALESCE(VALUES(research_notes), research_notes),
       status = 'ACTIVE'`,
    [
      parentUnitId,
      collegeId,
      code,
      nameEn,
      unitType,
      campus,
      isAcademic,
      sourceUrl,
      verificationStatus,
      researchNotes,
    ]
  );

  const [[row]] = await conn.query(
    `SELECT unit_id
       FROM academic_unit
      WHERE parent_key = IFNULL(?, 0)
        AND unit_type = ?
        AND name_en = ?
      LIMIT 1`,
    [parentUnitId, unitType, nameEn]
  );
  return Number(row.unit_id);
}

/**
 * Idempotently seeds all verified AAU academic reference classifications,
 * organizational hierarchy (University -> Colleges/Institutes/Schools -> Constituent Schools -> Departments/Centers),
 * and normalized multi-modality Academic Programs & Offerings.
 *
 * Safe to run repeatedly on both local and production Railway databases.
 * Never deletes or overwrites users, role assignments, offices, or clearance requests.
 */
export async function seedAauReferenceData(db = getPool(), { catalog = loadAauReferenceCatalog() } = {}) {
  // 1. Ensure schema tables & additive columns exist
  await runIdempotentMigrations(db, { includeReferenceSchema: true });

  // 2. Source provenance register
  for (const src of SOURCE_REGISTER) {
    await db.query(
      `INSERT INTO ref_source_register
         (source_code, title, url, authority_level, access_status, verification_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         title = VALUES(title),
         url = VALUES(url),
         authority_level = VALUES(authority_level),
         access_status = VALUES(access_status),
         verification_status = VALUES(verification_status),
         notes = VALUES(notes),
         checked_at = CURRENT_TIMESTAMP(3)`,
      [
        src.sourceCode,
        src.title,
        src.url,
        src.authorityLevel,
        src.accessStatus,
        src.verificationStatus,
        src.notes,
      ]
    );
  }

  // 3. Separated academic classification tables
  for (const row of STUDY_LEVELS) {
    await db.query(
      `INSERT INTO ref_study_level
         (code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [row.code, row.labelEn, row.description, row.sourceRef, row.sourceUrl, row.verificationStatus, row.sortOrder]
    );
  }

  for (const row of QUALIFICATION_TYPES) {
    await db.query(
      `INSERT INTO ref_qualification_type
         (code, study_level_code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         study_level_code = VALUES(study_level_code),
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [
        row.code,
        row.studyLevelCode,
        row.labelEn,
        row.description,
        row.sourceRef,
        row.sourceUrl,
        row.verificationStatus,
        row.sortOrder,
      ]
    );
  }

  for (const row of DELIVERY_MODALITIES) {
    await db.query(
      `INSERT INTO ref_delivery_modality
         (code, label_en, is_umbrella, is_selectable, legacy_modality, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         is_umbrella = VALUES(is_umbrella),
         is_selectable = VALUES(is_selectable),
         legacy_modality = VALUES(legacy_modality),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [
        row.code,
        row.labelEn,
        row.isUmbrella,
        row.isSelectable,
        row.legacyModality,
        row.description,
        row.sourceRef,
        row.sourceUrl,
        row.verificationStatus,
        row.sortOrder,
      ]
    );
  }

  for (const row of STUDY_SCHEDULES) {
    await db.query(
      `INSERT INTO ref_study_schedule
         (code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [row.code, row.labelEn, row.description, row.sourceRef, row.sourceUrl, row.verificationStatus, row.sortOrder]
    );
  }

  for (const row of ACADEMIC_TERM_CATEGORIES) {
    await db.query(
      `INSERT INTO ref_academic_term_category
         (code, label_en, calendar_kind, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         calendar_kind = VALUES(calendar_kind),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [
        row.code,
        row.labelEn,
        row.calendarKind,
        row.description,
        row.sourceRef,
        row.sourceUrl,
        row.verificationStatus,
        row.sortOrder,
      ]
    );
  }

  for (const row of STUDENT_POPULATIONS) {
    await db.query(
      `INSERT INTO ref_student_population
         (code, label_en, dimension_group, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         dimension_group = VALUES(dimension_group),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [
        row.code,
        row.labelEn,
        row.dimensionGroup,
        row.description,
        row.sourceRef,
        row.sourceUrl,
        row.verificationStatus,
        row.sortOrder,
      ]
    );
  }

  for (const row of ADMISSION_PATHWAYS) {
    await db.query(
      `INSERT INTO ref_admission_pathway
         (code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [row.code, row.labelEn, row.description, row.sourceRef, row.sourceUrl, row.verificationStatus, row.sortOrder]
    );
  }

  for (const row of PROGRAM_ARRANGEMENTS) {
    await db.query(
      `INSERT INTO ref_program_arrangement
         (code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [row.code, row.labelEn, row.description, row.sourceRef, row.sourceUrl, row.verificationStatus, row.sortOrder]
    );
  }

  for (const row of ACADEMIC_STATUSES) {
    await db.query(
      `INSERT INTO ref_academic_status
         (code, label_en, description, source_ref, source_url, verification_status, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE
         label_en = VALUES(label_en),
         description = VALUES(description),
         source_ref = VALUES(source_ref),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         sort_order = VALUES(sort_order),
         is_active = 1`,
      [row.code, row.labelEn, row.description, row.sourceRef, row.sourceUrl, row.verificationStatus, row.sortOrder]
    );
  }

  // 4. Organizational Hierarchy: Root University Node
  const rootUniversityId = await upsertAcademicUnit(db, {
    parentUnitId: null,
    collegeId: null,
    code: 'AAU',
    nameEn: 'Addis Ababa University',
    unitType: 'UNIVERSITY',
    campus: 'Sidist Kilo (Main Campus)',
    isAcademic: 1,
    sourceUrl: 'https://www.aau.edu.et/aau-at-a-glance',
    verificationStatus: 'OFFICIALLY_VERIFIED',
    researchNotes: 'Established 1950; 7 Colleges, 7 Institutes, and 1 School of Law across 14 campuses.',
  });

  // 5. Top-level Colleges, Institutes, and Independent School of Law
  const collegeIdByCode = new Map();
  const topUnitIdByCode = new Map();

  for (const u of catalog.topLevelUnits) {
    await db.query(
      `INSERT INTO college
         (code, name_en, campus, unit_type, status, source_url, verification_status, research_notes)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name_en = VALUES(name_en),
         unit_type = VALUES(unit_type),
         source_url = VALUES(source_url),
         verification_status = VALUES(verification_status),
         research_notes = VALUES(research_notes),
         status = 'ACTIVE'`,
      [
        u.code,
        u.nameEn,
        u.campus,
        u.unitType,
        u.sourceUrl,
        u.verificationStatus,
        u.notes || null,
      ]
    );
    const [[cRow]] = await db.query('SELECT college_id FROM college WHERE code = ? LIMIT 1', [u.code]);
    const collegeId = Number(cRow.college_id);
    collegeIdByCode.set(u.code, collegeId);

    const unitId = await upsertAcademicUnit(db, {
      parentUnitId: rootUniversityId,
      collegeId,
      code: u.code,
      nameEn: u.nameEn,
      unitType: u.unitType,
      campus: u.campus,
      isAcademic: 1,
      sourceUrl: u.sourceUrl,
      verificationStatus: u.verificationStatus,
      researchNotes: u.notes || null,
    });
    topUnitIdByCode.set(u.code, unitId);
  }

  // 6. Constituent Schools under their parent Colleges
  const schoolUnitIdByKey = new Map(); // `${collegeCode}::${schoolName}` -> unit_id
  for (const s of catalog.schools) {
    const collegeId = collegeIdByCode.get(s.collegeCode);
    const parentUnitId = topUnitIdByCode.get(s.collegeCode);
    if (!collegeId || !parentUnitId) continue;

    const unitId = await upsertAcademicUnit(db, {
      parentUnitId,
      collegeId,
      nameEn: s.nameEn,
      unitType: s.unitType || 'SCHOOL',
      campus: s.campus || null,
      isAcademic: 1,
      sourceUrl: s.sourceUrl,
      verificationStatus: s.verificationStatus || 'OFFICIALLY_VERIFIED',
    });
    schoolUnitIdByKey.set(`${s.collegeCode}::${s.nameEn}`, unitId);
  }

  // 7. Departments and Centers (linked to College + optional parent School)
  const deptIdByKey = new Map(); // `${collegeCode}::${deptName}` -> department_id
  for (const d of catalog.departments) {
    const collegeId = collegeIdByCode.get(d.collegeCode);
    const topUnitId = topUnitIdByCode.get(d.collegeCode);
    if (!collegeId || !topUnitId) continue;

    const schoolUnitId = d.schoolName
      ? schoolUnitIdByKey.get(`${d.collegeCode}::${d.schoolName}`) ?? null
      : null;

    // Also mirror in academic_unit under the parent School (if nested) or directly under College
    await upsertAcademicUnit(db, {
      parentUnitId: schoolUnitId || topUnitId,
      collegeId,
      nameEn: d.nameEn,
      unitType: d.unitType === 'CENTER' ? 'CENTER' : d.unitType === 'SCHOOL' ? 'SCHOOL' : 'DEPARTMENT',
      isAcademic: 1,
      sourceUrl: d.sourceUrl,
      verificationStatus: d.verificationStatus || 'OFFICIALLY_VERIFIED',
    });

    await db.query(
      `INSERT INTO department
         (college_id, school_unit_id, name_en, unit_type, status, source_url, verification_status)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)
       ON DUPLICATE KEY UPDATE
         school_unit_id = COALESCE(VALUES(school_unit_id), school_unit_id),
         unit_type = VALUES(unit_type),
         source_url = COALESCE(VALUES(source_url), source_url),
         verification_status = VALUES(verification_status),
         status = 'ACTIVE'`,
      [
        collegeId,
        schoolUnitId,
        d.nameEn,
        d.unitType === 'CENTER' ? 'CENTER' : d.unitType === 'SCHOOL' ? 'SCHOOL' : 'DEPARTMENT',
        d.sourceUrl,
        d.verificationStatus || 'OFFICIALLY_VERIFIED',
      ]
    );
    const [[dRow]] = await db.query(
      'SELECT department_id FROM department WHERE college_id = ? AND name_en = ? LIMIT 1',
      [collegeId, d.nameEn]
    );
    deptIdByKey.set(`${d.collegeCode}::${d.nameEn}`, Number(dRow.department_id));
  }

  // 8. Normalized Academic Programs + Multi-Modality Program Offerings
  let programsUpserted = 0;
  let offeringsUpserted = 0;

  for (const p of catalog.programs) {
    const collegeId = collegeIdByCode.get(p.collegeCode);
    if (!collegeId) continue;

    const schoolUnitId = p.schoolName
      ? schoolUnitIdByKey.get(`${p.collegeCode}::${p.schoolName}`) ?? null
      : null;
    const departmentId = p.departmentName
      ? deptIdByKey.get(`${p.collegeCode}::${p.departmentName}`) ?? null
      : null;
    const legacyMod = legacyModalityForOfferings(p.offerings);

    // Check if program already exists under either legacy modality to prevent duplicates
    const [existingRows] = await db.query(
      `SELECT program_id
         FROM program
        WHERE college_id = ? AND name_en = ? AND level = ?
        ORDER BY (modality = ?) DESC, program_id ASC
        LIMIT 1`,
      [collegeId, p.nameEn, p.level, legacyMod]
    );

    let programId;
    if (existingRows.length > 0) {
      programId = Number(existingRows[0].program_id);
      await db.query(
        `UPDATE program
            SET school_unit_id = COALESCE(?, school_unit_id),
                department_id = COALESCE(?, department_id),
                program_code = COALESCE(?, program_code),
                moe_code = COALESCE(?, moe_code),
                name_am = COALESCE(?, name_am),
                qualification_code = COALESCE(?, qualification_code),
                duration_years = COALESCE(?, duration_years),
                calendar_category_code = COALESCE(?, calendar_category_code),
                academic_year_tag = COALESCE(?, academic_year_tag),
                source_url = COALESCE(?, source_url),
                verification_status = ?,
                research_notes = COALESCE(?, research_notes),
                status = 'ACTIVE'
          WHERE program_id = ?`,
        [
          schoolUnitId,
          departmentId,
          p.programCode,
          p.moeCode,
          p.nameAm,
          p.qualificationCode,
          p.durationYears,
          p.calendarCategoryCode,
          p.academicYearTag,
          p.sourceUrl,
          p.verificationStatus || 'OFFICIALLY_VERIFIED',
          p.researchNotes,
          programId,
        ]
      );
    } else {
      const [ins] = await db.query(
        `INSERT INTO program
           (college_id, school_unit_id, department_id, name_en, program_code, moe_code, name_am,
            level, qualification_code, modality, duration_years, calendar_category_code,
            academic_year_tag, source_url, verification_status, research_notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        [
          collegeId,
          schoolUnitId,
          departmentId,
          p.nameEn,
          p.programCode,
          p.moeCode,
          p.nameAm,
          p.level,
          p.qualificationCode,
          legacyMod,
          p.durationYears,
          p.calendarCategoryCode,
          p.academicYearTag,
          p.sourceUrl,
          p.verificationStatus || 'OFFICIALLY_VERIFIED',
          p.researchNotes,
        ]
      );
      programId = Number(ins.insertId);
    }
    programsUpserted += 1;

    const offerings =
      Array.isArray(p.offerings) && p.offerings.length > 0
        ? p.offerings
        : [{ deliveryModalityCode: 'REGULAR', scheduleCode: 'DAYTIME', termCategoryCode: 'REGULAR_SEMESTER' }];

    for (const o of offerings) {
      await db.query(
        `INSERT INTO program_offering
           (program_id, delivery_modality_code, schedule_code, term_category_code,
            duration_years, academic_year_tag, source_url, verification_status, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE
           duration_years = COALESCE(VALUES(duration_years), duration_years),
           academic_year_tag = COALESCE(VALUES(academic_year_tag), academic_year_tag),
           source_url = COALESCE(VALUES(source_url), source_url),
           verification_status = VALUES(verification_status),
           is_active = 1`,
        [
          programId,
          o.deliveryModalityCode || 'REGULAR',
          o.scheduleCode || 'DAYTIME',
          o.termCategoryCode || 'REGULAR_SEMESTER',
          p.durationYears,
          p.academicYearTag,
          p.sourceUrl,
          p.verificationStatus || 'OFFICIALLY_VERIFIED',
        ]
      );
      offeringsUpserted += 1;
    }
  }

  // 9. Backfill program_offering for any pre-existing/legacy programs that don't have offerings yet
  await db.query(`
    INSERT IGNORE INTO program_offering
      (program_id, delivery_modality_code, schedule_code, term_category_code, verification_status, is_active)
    SELECT p.program_id,
           IF(p.modality = 'EVENING', 'EXTENSION', 'REGULAR'),
           IF(p.modality = 'EVENING', 'EVENING', 'DAYTIME'),
           'REGULAR_SEMESTER',
           'OFFICIALLY_VERIFIED',
           1
      FROM program p
      LEFT JOIN program_offering po ON po.program_id = p.program_id
     WHERE po.offering_id IS NULL
  `);

  // 10. Record migration marker idempotently
  await db.query(
    `INSERT INTO schema_migration (version, description)
     VALUES ('002', 'AAU verified academic reference data, hierarchy, and multi-modality program catalog')
     ON DUPLICATE KEY UPDATE description = VALUES(description)`
  );

  // Collect verified database table counts
  const [[counts]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM college WHERE status = 'ACTIVE') AS collegesTotal,
      (SELECT COUNT(*) FROM college WHERE status = 'ACTIVE' AND unit_type = 'COLLEGE') AS collegesCount,
      (SELECT COUNT(*) FROM college WHERE status = 'ACTIVE' AND unit_type = 'INSTITUTE') AS institutesCount,
      (SELECT COUNT(*) FROM college WHERE status = 'ACTIVE' AND unit_type = 'SCHOOL') AS independentSchoolsCount,
      (SELECT COUNT(*) FROM academic_unit WHERE status = 'ACTIVE') AS academicUnitsTotal,
      (SELECT COUNT(*) FROM academic_unit WHERE status = 'ACTIVE' AND unit_type = 'SCHOOL' AND parent_unit_id <> (SELECT unit_id FROM academic_unit WHERE unit_type = 'UNIVERSITY' LIMIT 1)) AS constituentSchoolsCount,
      (SELECT COUNT(*) FROM department WHERE status = 'ACTIVE') AS departmentsCount,
      (SELECT COUNT(*) FROM program WHERE status = 'ACTIVE') AS programsCount,
      (SELECT COUNT(*) FROM program_offering WHERE is_active = 1) AS programOfferingsCount,
      (SELECT COUNT(*) FROM ref_study_level WHERE is_active = 1) AS studyLevelsCount,
      (SELECT COUNT(*) FROM ref_qualification_type WHERE is_active = 1) AS qualificationsCount,
      (SELECT COUNT(*) FROM ref_delivery_modality WHERE is_active = 1) AS deliveryModalitiesCount,
      (SELECT COUNT(*) FROM ref_study_schedule WHERE is_active = 1) AS schedulesCount,
      (SELECT COUNT(*) FROM ref_academic_term_category WHERE is_active = 1) AS termCategoriesCount,
      (SELECT COUNT(*) FROM ref_student_population WHERE is_active = 1) AS studentPopulationsCount,
      (SELECT COUNT(*) FROM ref_admission_pathway WHERE is_active = 1) AS admissionPathwaysCount,
      (SELECT COUNT(*) FROM ref_program_arrangement WHERE is_active = 1) AS programArrangementsCount,
      (SELECT COUNT(*) FROM ref_academic_status WHERE is_active = 1) AS academicStatusesCount,
      (SELECT COUNT(*) FROM ref_source_register) AS sourcesCount
  `);

  return {
    programsUpserted,
    offeringsUpserted,
    counts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v)])),
  };
}
