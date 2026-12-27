import { seedFormFieldsAndChecklists } from './formFields.js';

export async function seedReferenceData(conn, dates, org) {
  const [roleRows] = await conn.query('SELECT role_id, role_code FROM role');
  const roleIdByCode = new Map(roleRows.map((r) => [r.role_code, Number(r.role_id)]));
  const otId = (code) => Number(org.officeTypeByCode.get(code).office_type_id);

  // 1. Form types (08_SEED_DATA_AND_DEMO_SCRIPT.md §1.4)
  const formDefs = [
    {
      typeCode: 'UNDERGRADUATE',
      refCode: 'UG',
      nameEn: 'Undergraduate Clearance / Withdrawal',
      officialFormNo: 'FORM CWR/01/2015',
      formNoStatus: 'CONFIRMED',
      purposeEn: 'Confirms that an undergraduate student leaving the university has no outstanding obligation at each office.',
      recordNoteEn: 'Kept by your college; eligible graduated records transfer to 6 Kilo Main Registrar after graduation.',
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
      purposeEn: 'Confirms clearance of a graduate or postgraduate student across academic, library, and property offices.',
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
      purposeEn: 'Authorizes replacement of a lost student ID card. Two independent payments are tracked.',
      recordNoteEn: 'Stays with the college Registrar Office that handled the request.',
      suggestLevel: null,
      suggestModality: null,
      returnLimitDays: null,
      returnLimitField: null,
    },
  ];

  const formIds = new Map();
  for (const f of formDefs) {
    await conn.query(
      `INSERT INTO form_type
         (type_code, ref_code, name_en, official_form_no, form_no_status, purpose_en, record_note_en,
          suggest_level, suggest_modality, return_limit_days, return_limit_field, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
       ON DUPLICATE KEY UPDATE name_en = VALUES(name_en), purpose_en = VALUES(purpose_en)`,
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
    const [[row]] = await conn.query('SELECT form_type_id FROM form_type WHERE type_code = ?', [f.typeCode]);
    formIds.set(f.typeCode, Number(row.form_type_id));
  }

  // 2. Active v1 workflows & stages
  const routes = {
    UNDERGRADUATE: [
      { seq: 1, ot: 'DEPARTMENT', role: 'ROLE_DEPARTMENT_OFFICER', cond: 'ALWAYS' },
      { seq: 2, ot: 'STUDENT_SERVICES', role: 'ROLE_STUDENT_SERVICES_OFFICER', cond: 'ALWAYS' },
      { seq: 3, ot: 'LIBRARY', role: 'ROLE_LIBRARY_OFFICER', cond: 'ALWAYS' },
      { seq: 4, ot: 'FINANCIAL_SERVICES', role: 'ROLE_FINANCE_OFFICER', cond: 'STUDENT_FLAG', field: 'is_foreign', val: 'true' },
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
      { seq: 6, ot: 'STUDENT_BUSINESS_AFFAIRS', role: 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', cond: 'ALWAYS' },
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
      { seq: 3, ot: 'STUDENT_BUSINESS_AFFAIRS', role: 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', cond: 'ALWAYS' },
      { seq: 4, ot: 'CAMPUS_POLICE', role: 'ROLE_CAMPUS_POLICE_OFFICER', cond: 'ALWAYS' },
      { seq: 5, ot: 'REGISTRAR', role: 'ROLE_REGISTRAR_OFFICER', cond: 'ALWAYS', lockedLast: 1 },
    ],
  };

  for (const [typeCode, stages] of Object.entries(routes)) {
    const formTypeId = formIds.get(typeCode);
    const [[adminPublished]] = await conn.query(
      'SELECT workflow_id FROM workflow_definition WHERE form_type_id = ? AND published_by IS NOT NULL LIMIT 1',
      [formTypeId]
    );
    if (adminPublished) continue;

    await conn.query(
      `INSERT INTO workflow_definition (form_type_id, version_no, status, effective_from, change_note)
       VALUES (?, 1, 'ACTIVE', ?, 'Initial seeded workflow')
       ON DUPLICATE KEY UPDATE status = status`,
      [formTypeId, dates.effectiveFrom]
    );
    const [[wf]] = await conn.query(
      'SELECT workflow_id FROM workflow_definition WHERE form_type_id = ? AND version_no = 1',
      [formTypeId]
    );
    for (const s of stages) {
      await conn.query(
        `INSERT INTO workflow_stage
           (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type,
            condition_field, condition_value, is_mandatory, is_locked_last, title_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON DUPLICATE KEY UPDATE
           office_type_id = VALUES(office_type_id),
           responsible_role_id = VALUES(responsible_role_id),
           title_en = VALUES(title_en)`,
        [
          wf.workflow_id,
          s.seq,
          otId(s.ot),
          roleIdByCode.get(s.role),
          s.cond,
          s.field ?? null,
          s.val ?? null,
          s.lockedLast ?? 0,
          s.titleEn ?? null,
        ]
      );
    }
  }

  // 3. Cross-college Kennedy Library rules
  const kennedyId = org.officeIds.get('KENNEDY_LIBRARY');
  const libOtId = otId('LIBRARY');
  const ccsRows = [
    ['GRADUATE', 'ALL_COLLEGES', null],
    ['LOST_ID', 'ALL_COLLEGES', null],
    ['UNDERGRADUATE', 'CAMPUS', '6 Kilo'],
    ['EVENING', 'CAMPUS', '6 Kilo'],
  ];
  for (const [typeCode, appliesTo, campus] of ccsRows) {
    await conn.query(
      `INSERT INTO cross_college_scope (office_id, form_type_id, office_type_id, applies_to, campus, status)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE')
       ON DUPLICATE KEY UPDATE status = 'ACTIVE'`,
      [kennedyId, formIds.get(typeCode), libOtId, appliesTo, campus]
    );
  }

  // 4. Lost ID payment types
  const liFormId = formIds.get('LOST_ID');
  await conn.query(
    `INSERT INTO payment_type
       (form_type_id, payment_code, label_en, collect_when, collect_office_type_id, verify_office_type_id, evidence_fields, amount_config_key, is_required)
     VALUES
       (?, 'WOREDA_POLICE', 'Woreda / Sub-city Police Receipt (Payment 1)', 'AT_SUBMISSION', NULL, ?, JSON_ARRAY('receiptNo','receiptDate','station','amountEntered'), NULL, 1),
       (?, 'ID_REPLACEMENT', 'ID Replacement Fee (Payment 2)', 'WHEN_STAGE_REACHED', ?, ?, JSON_ARRAY('transactionId','paymentDate','amountEntered'), 'lost_id.fee_amount', 1)
     ON DUPLICATE KEY UPDATE label_en = VALUES(label_en)`,
    [liFormId, otId('CAMPUS_POLICE'), liFormId, otId('REGISTRAR'), otId('REGISTRAR')]
  );

  // 5. Seeded system_configuration overrides (08_SEED_DATA_AND_DEMO_SCRIPT.md §1.3)
  const configs = [
    ['calendar.active_year', JSON.stringify({ value: dates.activeYear })],
    ['calendar.active_semester_label', JSON.stringify({ value: 'Semester II' })],
    ['deadline.withdrawal_date', JSON.stringify({ value: dates.withdrawalDeadline })],
    ['lost_id.fee_amount', JSON.stringify({ value: 200 })],
    ['lost_id.payment_account', JSON.stringify({ value: 'Sample Bank 1000 0000 0000' })],
    ['lost_id.payment_instructions_en', JSON.stringify({ value: 'Pay 200 ETB digitally and upload the receipt with your transaction ID.' })],
    ['lost_id.police_fee_hint', JSON.stringify({ value: '300 ETB (cash, configurable)' })],
  ];
  for (const [key, val] of configs) {
    await conn.query(
      `INSERT INTO system_configuration (config_key, scope_type, value_json)
       VALUES (?, 'PLATFORM', CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE value_json = VALUES(value_json)`,
      [key, val]
    );
  }

  await seedFormFieldsAndChecklists(conn, formIds, org);

  return { formIds, roleIdByCode };
}
