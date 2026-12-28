import { seedFormFieldsAndChecklists } from '../seed/formFields.js';

/**
 * Ensures the core AAU clearance form catalog exists in production and fresh databases
 * without ever running demo seeds or creating fake users/offices/requests.
 *
 * Idempotent & non-destructive:
 * - Inserts the 4 official form_type rows (UNDERGRADUATE, EVENING, GRADUATE, LOST_ID) if missing.
 * - Inserts v1 ACTIVE workflow_definition + workflow_stage rows only for form types that have none.
 * - Inserts LOST_ID payment_type definitions if missing.
 * - Ensures form_field_definition, return_reason_category, correctable_item, and checklist_item exist.
 */
export async function ensureCoreFormWorkflowCatalog(db) {
  const [otRows] = await db.query('SELECT office_type_id, type_code FROM office_type');
  const [roleRows] = await db.query('SELECT role_id, role_code FROM role');
  if (!otRows.length || !roleRows.length) return { seeded: false };

  const officeTypeByCode = new Map(otRows.map((r) => [r.type_code, r]));
  const roleIdByCode = new Map(roleRows.map((r) => [r.role_code, Number(r.role_id)]));
  const otId = (code) => {
    const row = officeTypeByCode.get(code);
    return row ? Number(row.office_type_id) : null;
  };

  const formDefs = [
    {
      typeCode: 'UNDERGRADUATE',
      refCode: 'UG',
      nameEn: 'Undergraduate Clearance / Withdrawal',
      officialFormNo: 'FORM CWR/01/2015',
      formNoStatus: 'CONFIRMED',
      purposeEn:
        'Confirms that an undergraduate student leaving the university has no outstanding obligation at each office.',
      recordNoteEn:
        'Kept by your college; eligible graduated records transfer to 6 Kilo Main Registrar after graduation.',
      suggestLevel: 'UNDERGRADUATE',
      suggestModality: 'REGULAR',
      returnLimitDays: 14,
      returnLimitField: 'last_class_date',
    },
    {
      typeCode: 'EVENING',
      refCode: 'EV',
      nameEn: 'Evening Students Clearance / Withdrawal',
      officialFormNo: 'CWR/14/07',
      formNoStatus: 'TO_CONFIRM',
      purposeEn: 'Confirms termination of an evening program student studies.',
      recordNoteEn: 'Kept with your originating college Registrar Office.',
      suggestLevel: 'UNDERGRADUATE',
      suggestModality: 'EVENING',
      returnLimitDays: 14,
      returnLimitField: 'last_class_date',
    },
    {
      typeCode: 'GRADUATE',
      refCode: 'GR',
      nameEn: 'Graduate / Postgraduate Clearance / Withdrawal',
      officialFormNo: null,
      formNoStatus: 'NONE',
      purposeEn:
        'Confirms clearance of a graduate or postgraduate student across academic, library, and property offices.',
      recordNoteEn: 'Kept with your originating college or faculty Registrar.',
      suggestLevel: 'GRADUATE',
      suggestModality: 'REGULAR',
      returnLimitDays: 14,
      returnLimitField: 'trigger_date',
    },
    {
      typeCode: 'LOST_ID',
      refCode: 'LI',
      nameEn: 'Replacement of Lost Student ID Card',
      officialFormNo: null,
      formNoStatus: 'NONE',
      purposeEn:
        'Authorizes replacement of a lost student ID card. Two independent payments are tracked.',
      recordNoteEn: 'Stays with the college Registrar Office that handled the request.',
      suggestLevel: null,
      suggestModality: null,
      returnLimitDays: null,
      returnLimitField: null,
    },
  ];

  const formIds = new Map();
  for (const f of formDefs) {
    await db.query(
      `INSERT IGNORE INTO form_type
         (type_code, ref_code, name_en, official_form_no, form_no_status, purpose_en, record_note_en,
          suggest_level, suggest_modality, return_limit_days, return_limit_field, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [
        f.typeCode,
        f.refCode,
        f.nameEn,
        f.officialFormNo,
        f.formNoStatus,
        f.purposeEn,
        f.recordNoteEn,
        f.suggestLevel,
        f.suggestModality,
        f.returnLimitDays,
        f.returnLimitField,
      ]
    );
    const [[row]] = await db.query(
      'SELECT form_type_id FROM form_type WHERE type_code = ? LIMIT 1',
      [f.typeCode]
    );
    if (row) formIds.set(f.typeCode, Number(row.form_type_id));
  }

  const routes = {
    UNDERGRADUATE: [
      { seq: 1, ot: 'DEPARTMENT', role: 'ROLE_DEPARTMENT_OFFICER', cond: 'ALWAYS' },
      { seq: 2, ot: 'STUDENT_SERVICES', role: 'ROLE_STUDENT_SERVICES_OFFICER', cond: 'ALWAYS' },
      { seq: 3, ot: 'LIBRARY', role: 'ROLE_LIBRARY_OFFICER', cond: 'ALWAYS' },
      {
        seq: 4,
        ot: 'FINANCIAL_SERVICES',
        role: 'ROLE_FINANCE_OFFICER',
        cond: 'STUDENT_FLAG',
        field: 'is_foreign',
        val: 'true',
      },
      { seq: 5, ot: 'REGISTRAR', role: 'ROLE_REGISTRAR_OFFICER', cond: 'ALWAYS', lockedLast: 1 },
    ],
    EVENING: [
      { seq: 1, ot: 'FACULTY_ADVISOR', role: 'ROLE_FACULTY_ADVISOR', cond: 'ALWAYS' },
      { seq: 2, ot: 'LIBRARY', role: 'ROLE_LIBRARY_OFFICER', cond: 'ALWAYS' },
      { seq: 3, ot: 'REGISTRAR', role: 'ROLE_REGISTRAR_OFFICER', cond: 'ALWAYS', lockedLast: 1 },
    ],
    GRADUATE: [
      { seq: 1, ot: 'FACULTY_ADVISOR', role: 'ROLE_FACULTY_ADVISOR', cond: 'ALWAYS' },
      { seq: 2, ot: 'ASSOCIATE_DEAN', role: 'ROLE_ASSOCIATE_DEAN', cond: 'ALWAYS' },
      {
        seq: 3,
        ot: 'LIBRARY',
        role: 'ROLE_LIBRARY_OFFICER',
        cond: 'ALWAYS',
        titleEn: 'Library Chief of Circulation',
      },
      { seq: 4, ot: 'BOOKSTORE', role: 'ROLE_BOOKSTORE_OFFICER', cond: 'ALWAYS' },
      { seq: 5, ot: 'PROPERTY_STORES', role: 'ROLE_PROPERTY_OFFICER', cond: 'ALWAYS' },
      {
        seq: 6,
        ot: 'STUDENT_BUSINESS_AFFAIRS',
        role: 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER',
        cond: 'ALWAYS',
      },
      { seq: 7, ot: 'FINANCIAL_INFORMATION_CENTER', role: 'ROLE_FINANCE_OFFICER', cond: 'ALWAYS' },
      { seq: 8, ot: 'REGISTRAR', role: 'ROLE_REGISTRAR_OFFICER', cond: 'ALWAYS', lockedLast: 1 },
    ],
    LOST_ID: [
      { seq: 1, ot: 'DEAN_OF_STUDENTS', role: 'ROLE_DEAN_OF_STUDENTS_OFFICER', cond: 'ALWAYS' },
      {
        seq: 2,
        ot: 'LIBRARY',
        role: 'ROLE_LIBRARY_OFFICER',
        cond: 'ALWAYS',
        titleEn: 'Library Chief of Circulation',
      },
      {
        seq: 3,
        ot: 'STUDENT_BUSINESS_AFFAIRS',
        role: 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER',
        cond: 'ALWAYS',
      },
      { seq: 4, ot: 'CAMPUS_POLICE', role: 'ROLE_CAMPUS_POLICE_OFFICER', cond: 'ALWAYS' },
      { seq: 5, ot: 'REGISTRAR', role: 'ROLE_REGISTRAR_OFFICER', cond: 'ALWAYS', lockedLast: 1 },
    ],
  };

  for (const [typeCode, stages] of Object.entries(routes)) {
    const formTypeId = formIds.get(typeCode);
    if (!formTypeId) continue;

    const [[existingWf]] = await db.query(
      'SELECT workflow_id FROM workflow_definition WHERE form_type_id = ? LIMIT 1',
      [formTypeId]
    );
    let workflowId = existingWf ? Number(existingWf.workflow_id) : null;
    if (!workflowId) {
      const [insWf] = await db.query(
        `INSERT INTO workflow_definition (form_type_id, version_no, status, effective_from, change_note)
         VALUES (?, 1, 'ACTIVE', CURDATE(), 'Core AAU clearance workflow')`,
        [formTypeId]
      );
      workflowId = Number(insWf.insertId);
    }

    const [[stageCnt]] = await db.query(
      'SELECT COUNT(*) AS cnt FROM workflow_stage WHERE workflow_id = ?',
      [workflowId]
    );
    if (Number(stageCnt?.cnt ?? 0) === 0) {
      for (const s of stages) {
        const officeTypeId = otId(s.ot);
        const roleId = roleIdByCode.get(s.role);
        if (!officeTypeId || !roleId) continue;
        await db.query(
          `INSERT IGNORE INTO workflow_stage
             (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type,
              condition_field, condition_value, is_mandatory, is_locked_last, title_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            workflowId,
            s.seq,
            officeTypeId,
            roleId,
            s.cond,
            s.field ?? null,
            s.val ?? null,
            s.lockedLast ?? 0,
            s.titleEn ?? null,
          ]
        );
      }
    }
  }

  // Lost ID payment definitions
  const liFormId = formIds.get('LOST_ID');
  if (liFormId && otId('CAMPUS_POLICE') && otId('REGISTRAR')) {
    await db.query(
      `INSERT IGNORE INTO payment_type
         (form_type_id, payment_code, label_en, collect_when, collect_office_type_id, verify_office_type_id, evidence_fields, amount_config_key, is_required)
       VALUES
         (?, 'WOREDA_POLICE', 'Woreda / Sub-city Police Receipt (Payment 1)', 'AT_SUBMISSION', NULL, ?, JSON_ARRAY('receiptNo','receiptDate','station','amountEntered'), NULL, 1),
         (?, 'ID_REPLACEMENT', 'ID Replacement Fee (Payment 2)', 'WHEN_STAGE_REACHED', ?, ?, JSON_ARRAY('transactionId','paymentDate','amountEntered'), 'lost_id.fee_amount', 1)`,
      [liFormId, otId('CAMPUS_POLICE'), liFormId, otId('REGISTRAR'), otId('REGISTRAR')]
    );
  }

  // Ensure Part I form field definitions, return reasons, correctable items, and helper checklists exist
  const [[fieldCnt]] = await db.query('SELECT COUNT(*) AS cnt FROM form_field_definition');
  if (Number(fieldCnt?.cnt ?? 0) === 0 || formIds.size === 4) {
    await seedFormFieldsAndChecklists(db, formIds, { officeTypeByCode });
  }

  return { seeded: true, formCount: formIds.size };
}
