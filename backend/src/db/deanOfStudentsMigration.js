export const DEAN_OF_STUDENTS_MIGRATION_VERSION = '004';

const LOST_ID_V2_STAGES = [
  {
    seq: 1,
    officeTypeCode: 'DEAN_OF_STUDENTS',
    roleCode: 'ROLE_DEAN_OF_STUDENTS_OFFICER',
    titleEn: null,
    lockedLast: 0,
  },
  {
    seq: 2,
    officeTypeCode: 'LIBRARY',
    roleCode: 'ROLE_LIBRARY_OFFICER',
    titleEn: 'Library Chief of Circulation',
    lockedLast: 0,
  },
  {
    seq: 3,
    officeTypeCode: 'STUDENT_BUSINESS_AFFAIRS',
    roleCode: 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER',
    titleEn: null,
    lockedLast: 0,
  },
  {
    seq: 4,
    officeTypeCode: 'CAMPUS_POLICE',
    roleCode: 'ROLE_CAMPUS_POLICE_OFFICER',
    titleEn: null,
    lockedLast: 0,
  },
  {
    seq: 5,
    officeTypeCode: 'REGISTRAR',
    roleCode: 'ROLE_REGISTRAR_OFFICER',
    titleEn: null,
    lockedLast: 1,
  },
];

/**
 * Step A (runs before permission foundation & core form catalog):
 * Idempotently ensures ROLE_DEAN_OF_STUDENTS_OFFICER, DEAN_OF_STUDENTS office_type,
 * and its default approving permissions (only when permissions_version = 1 so admin edits are preserved).
 */
export async function ensureDeanOfStudentsCatalog(db) {
  await db.query(
    `INSERT IGNORE INTO role (role_code, default_title, is_approving, is_pilot)
     VALUES ('ROLE_DEAN_OF_STUDENTS_OFFICER', 'Dean of Students Officer', 1, 1)`
  );

  await db.query(
    `INSERT IGNORE INTO office_type (type_code, default_title_en, default_role_id, is_department_scoped)
     SELECT 'DEAN_OF_STUDENTS', 'Dean of Students Office', r.role_id, 0
       FROM role r
      WHERE r.role_code = 'ROLE_DEAN_OF_STUDENTS_OFFICER'`
  );

  const [permVersionCol] = await db.query(
    `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'role'
        AND COLUMN_NAME = 'permissions_version'
      LIMIT 1`
  );
  const versionClause =
    Array.isArray(permVersionCol) && permVersionCol.length > 0
      ? 'AND r.permissions_version = 1'
      : '';

  await db.query(
    `INSERT IGNORE INTO role_permission (role_id, permission_id)
     SELECT r.role_id, p.permission_id
       FROM role r
       JOIN permission p ON p.permission_code IN ('APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE')
      WHERE r.role_code = 'ROLE_DEAN_OF_STUDENTS_OFFICER'
        ${versionClause}`
  );
}

/**
 * Step B (runs after ensureCoreFormWorkflowCatalog):
 * Publishes Lost ID workflow v2 (Dean of Students -> Library Chief of Circulation ->
 * Student Business Affairs -> Campus Police -> Registrar) if the current ACTIVE Lost ID
 * workflow still starts at STUDENT_SERVICES, retiring the previous ACTIVE version without
 * touching any existing requests, tasks, offices, or officer assignments.
 * Also ensures any active cross-college Library office has a LOST_ID cross_college_scope rule.
 */
export async function migrateLostIdWorkflowToDeanOfStudents(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      version     VARCHAR(40) NOT NULL,
      description VARCHAR(200) NOT NULL,
      applied_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (version)
    ) ENGINE=InnoDB
  `);

  const [lostIdFormRows] = await db.query(
    "SELECT form_type_id FROM form_type WHERE type_code = 'LOST_ID' LIMIT 1"
  );
  const lostIdForm = Array.isArray(lostIdFormRows) ? lostIdFormRows[0] : null;
  if (!lostIdForm) {
    return { upgraded: false, reason: 'NO_LOST_ID_FORM' };
  }
  const formTypeId = Number(lostIdForm.form_type_id);

  // Ensure active cross-college Library office has ACTIVE ALL_COLLEGES scope rules for
  // BOTH LOST_ID and GRADUATE if none exists yet, and label the Graduate LIBRARY stage
  // "Library Chief of Circulation" when not explicitly customized by an admin.
  const [libOtRows] = await db.query(
    "SELECT office_type_id FROM office_type WHERE type_code = 'LIBRARY' LIMIT 1"
  );
  const libOt = Array.isArray(libOtRows) ? libOtRows[0] : null;
  if (libOt) {
    const libOtId = Number(libOt.office_type_id);
    const [crossLibRows] = await db.query(
      `SELECT office_id
         FROM office
        WHERE office_type_id = ? AND scope_type = 'CROSS_COLLEGE' AND status = 'ACTIVE'
        ORDER BY office_id ASC
        LIMIT 1`,
      [libOtId]
    );
    const crossLib = Array.isArray(crossLibRows) ? crossLibRows[0] : null;

    const [targetFormRows] = await db.query(
      "SELECT form_type_id, type_code FROM form_type WHERE type_code IN ('LOST_ID', 'GRADUATE')"
    );
    const targetForms = Array.isArray(targetFormRows) ? targetFormRows : [];

    for (const tf of targetForms) {
      const tfId = Number(tf.form_type_id);
      if (crossLib) {
        const [existingCcsRows] = await db.query(
          `SELECT scope_id
             FROM cross_college_scope
            WHERE form_type_id = ? AND office_type_id = ? AND applies_to = 'ALL_COLLEGES' AND status = 'ACTIVE'
            LIMIT 1`,
          [tfId, libOtId]
        );
        const existingCcs = Array.isArray(existingCcsRows) ? existingCcsRows[0] : null;
        if (!existingCcs) {
          await db.query(
            `INSERT INTO cross_college_scope (office_id, form_type_id, office_type_id, applies_to, campus, status)
             VALUES (?, ?, ?, 'ALL_COLLEGES', NULL, 'ACTIVE')
             ON DUPLICATE KEY UPDATE status = 'ACTIVE'`,
            [Number(crossLib.office_id), tfId, libOtId]
          );
        }
      }

      if (tf.type_code === 'GRADUATE') {
        await db.query(
          `UPDATE workflow_stage ws
             JOIN workflow_definition wd ON wd.workflow_id = ws.workflow_id
              SET ws.title_en = 'Library Chief of Circulation'
            WHERE wd.form_type_id = ?
              AND wd.status = 'ACTIVE'
              AND wd.published_by IS NULL
              AND ws.office_type_id = ?
              AND ws.title_en IS NULL`,
          [tfId, libOtId]
        );
      }
    }
  }

  const [migDoneRows] = await db.query(
    'SELECT version FROM schema_migration WHERE version = ? LIMIT 1',
    [DEAN_OF_STUDENTS_MIGRATION_VERSION]
  );
  const migAlreadyApplied = Array.isArray(migDoneRows) && migDoneRows.length > 0;

  const [activeWfRows] = await db.query(
    `SELECT workflow_id, version_no, published_by
       FROM workflow_definition
      WHERE form_type_id = ? AND status = 'ACTIVE'
      ORDER BY version_no DESC
      LIMIT 1`,
    [formTypeId]
  );
  const activeWf = Array.isArray(activeWfRows) ? activeWfRows[0] : null;

  let upgraded = false;
  // Never overwrite a workflow that an administrator has explicitly published (published_by IS NOT NULL),
  // and never re-upgrade once migration '004' has already been recorded.
  if (activeWf && !migAlreadyApplied && activeWf.published_by === null) {
    const [stage1Rows] = await db.query(
      `SELECT ot.type_code
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ws.workflow_id = ? AND ws.sequence_no = 1
        LIMIT 1`,
      [Number(activeWf.workflow_id)]
    );
    const stage1 = Array.isArray(stage1Rows) ? stage1Rows[0] : null;

    if (stage1?.type_code !== 'DEAN_OF_STUDENTS') {
      const [officeTypes] = await db.query('SELECT office_type_id, type_code FROM office_type');
      const [roles] = await db.query('SELECT role_id, role_code FROM role');
      const otIdByCode = new Map(officeTypes.map((o) => [o.type_code, Number(o.office_type_id)]));
      const roleIdByCode = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

      const [[maxRow]] = await db.query(
        'SELECT COALESCE(MAX(version_no), 0) AS maxVer FROM workflow_definition WHERE form_type_id = ?',
        [formTypeId]
      );
      const nextVersionNo = Number(maxRow?.maxVer ?? 0) + 1;

      await db.query(
        `UPDATE workflow_definition
            SET status = 'RETIRED'
          WHERE form_type_id = ? AND status = 'ACTIVE'`,
        [formTypeId]
      );

      const [insWf] = await db.query(
        `INSERT INTO workflow_definition (form_type_id, version_no, status, effective_from, change_note)
         VALUES (?, ?, 'ACTIVE', CURDATE(), 'Separate Dean of Students Office as stage 1 for Lost Student ID')`,
        [formTypeId, nextVersionNo]
      );
      const newWorkflowId = Number(insWf.insertId);

      for (const s of LOST_ID_V2_STAGES) {
        const officeTypeId = otIdByCode.get(s.officeTypeCode);
        const roleId = roleIdByCode.get(s.roleCode);
        if (!officeTypeId || !roleId) continue;
        await db.query(
          `INSERT INTO workflow_stage
             (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type,
              condition_field, condition_value, is_mandatory, is_locked_last, title_en)
           VALUES (?, ?, ?, ?, 'ALWAYS', NULL, NULL, 1, ?, ?)`,
          [newWorkflowId, s.seq, officeTypeId, roleId, s.lockedLast, s.titleEn]
        );
      }
      upgraded = true;
    }
  }

  await db.query(
    `INSERT IGNORE INTO schema_migration (version, description)
     VALUES (?, ?)`,
    [
      DEAN_OF_STUDENTS_MIGRATION_VERSION,
      'Dean of Students office, role, and Lost ID workflow v2',
    ]
  );

  return { upgraded };
}
