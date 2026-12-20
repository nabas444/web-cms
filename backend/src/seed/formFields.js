/**
 * Seeds form_field_definition, checklist_item, return_reason_category, and correctable_item
 * for all four pilot forms (UNDERGRADUATE, EVENING, GRADUATE, LOST_ID).
 * Idempotent: safe to re-run.
 */
export async function seedFormFieldsAndChecklists(conn, formIds, org) {
  const otId = (code) => Number(org.officeTypeByCode.get(code).office_type_id);

  const commonRecordFields = [
    { key: 'full_name', order: 1, label: 'Full name', type: 'TEXT', src: 'RECORD', attr: 'full_name', req: 1 },
    { key: 'student_number', order: 2, label: 'Student ID number', type: 'TEXT', src: 'RECORD', attr: 'student_number', req: 1 },
    { key: 'college', order: 3, label: 'College / School', type: 'TEXT', src: 'RECORD', attr: 'college', req: 1 },
    { key: 'department', order: 4, label: 'Department', type: 'TEXT', src: 'RECORD', attr: 'department', req: 1 },
    { key: 'program', order: 5, label: 'Program', type: 'TEXT', src: 'RECORD', attr: 'program', req: 1 },
    { key: 'year_class', order: 6, label: 'Year / Class', type: 'TEXT', src: 'RECORD', attr: 'year_class', req: 0 },
  ];

  const withdrawalReasons = [
    { value: 'GRADUATION', label: 'Graduation' },
    { value: 'ACADEMIC_WITHDRAWAL', label: 'Academic withdrawal' },
    { value: 'MEDICAL', label: 'Medical / Health reason' },
    { value: 'PERSONAL', label: 'Personal / Family reason' },
    { value: 'TRANSFER', label: 'Transfer to another institution' },
    { value: 'OTHER', label: 'Other' },
  ];

  const fieldSpecs = {
    UNDERGRADUATE: [
      ...commonRecordFields,
      {
        key: 'last_class_date',
        order: 10,
        label: 'Last date class attended',
        type: 'DATE',
        src: 'INPUT',
        req: 1,
        help: 'Clearance must be returned within 14 days of your last class attendance.',
      },
      {
        key: 'withdrawal_reason',
        order: 11,
        label: 'Reason for clearance / withdrawal',
        type: 'SELECT',
        src: 'INPUT',
        options: withdrawalReasons,
        req: 1,
      },
      {
        key: 'withdrawal_note',
        order: 12,
        label: 'Additional explanation',
        type: 'TEXTAREA',
        src: 'INPUT',
        req: 0,
        reqWhen: { field: 'withdrawal_reason', equals: 'OTHER' },
        maxLen: 500,
      },
    ],
    EVENING: [
      ...commonRecordFields,
      {
        key: 'last_class_date',
        order: 10,
        label: 'Last date evening class attended',
        type: 'DATE',
        src: 'INPUT',
        req: 1,
        help: 'Evening clearance must be returned within 14 days of last class attendance (CWR/14/07 to confirm).',
      },
      {
        key: 'withdrawal_reason',
        order: 11,
        label: 'Reason for evening clearance / withdrawal',
        type: 'SELECT',
        src: 'INPUT',
        options: withdrawalReasons,
        req: 1,
      },
      {
        key: 'evening_note',
        order: 12,
        label: 'Additional explanation',
        type: 'TEXTAREA',
        src: 'INPUT',
        req: 0,
        reqWhen: { field: 'withdrawal_reason', equals: 'OTHER' },
        maxLen: 500,
      },
    ],
    GRADUATE: [
      ...commonRecordFields,
      {
        key: 'clearance_trigger',
        order: 10,
        label: 'Clearance trigger',
        type: 'SELECT',
        src: 'INPUT',
        options: [
          { value: 'GRADUATION', label: 'Graduation / Completion of degree' },
          { value: 'WITHDRAWAL', label: 'Withdrawal from graduate program' },
        ],
        req: 1,
        help: 'Select whether you are clearing for graduation or program withdrawal.',
      },
      {
        key: 'trigger_date',
        order: 11,
        label: 'Effective date (last class or thesis defence)',
        type: 'DATE',
        src: 'INPUT',
        req: 1,
        help: 'Used to compute the 14-day return window.',
      },
      {
        key: 'thesis_status',
        order: 12,
        label: 'Thesis / Dissertation status',
        type: 'SELECT',
        src: 'INPUT',
        options: [
          { value: 'DEFENDED_DEPOSITED', label: 'Defended and final copy deposited' },
          { value: 'DEFENDED_PENDING_DEPOSIT', label: 'Defended, deposit in progress' },
          { value: 'NOT_APPLICABLE_NON_THESIS', label: 'Not applicable (Non-thesis / Coursework)' },
          { value: 'NOT_COMPLETED_WITHDRAWING', label: 'Not completed (Withdrawing)' },
        ],
        req: 1,
      },
      {
        key: 'withdrawal_reason',
        order: 13,
        label: 'Reason for withdrawal',
        type: 'TEXTAREA',
        src: 'INPUT',
        req: 0,
        reqWhen: { field: 'clearance_trigger', equals: 'WITHDRAWAL' },
        maxLen: 500,
      },
    ],
    LOST_ID: [
      ...commonRecordFields,
      {
        key: 'loss_date',
        order: 10,
        label: 'Date student ID card was lost',
        type: 'DATE',
        src: 'INPUT',
        req: 1,
      },
      {
        key: 'loss_place',
        order: 11,
        label: 'Place where ID card was lost',
        type: 'TEXT',
        src: 'INPUT',
        req: 1,
        maxLen: 160,
      },
      {
        key: 'loss_circumstances',
        order: 12,
        label: 'Circumstances of loss',
        type: 'TEXTAREA',
        src: 'INPUT',
        req: 1,
        maxLen: 500,
      },
      {
        key: 'loss_declaration',
        order: 13,
        label: 'I solemnly declare that my AAU Student ID card is genuinely lost and will return it if found.',
        type: 'CHECKBOX',
        src: 'INPUT',
        req: 1,
      },
    ],
  };

  for (const [typeCode, fields] of Object.entries(fieldSpecs)) {
    const formTypeId = formIds.get(typeCode);
    for (const f of fields) {
      await conn.query(
        `INSERT INTO form_field_definition
           (form_type_id, field_key, section, sort_order, label_en, input_type, source,
            record_attribute, options, is_required, required_when, max_length, show_in_review, help_en)
         VALUES (?, ?, 'PART_I', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE
           label_en = VALUES(label_en),
           options = VALUES(options),
           required_when = VALUES(required_when)`,
        [
          formTypeId,
          f.key,
          f.order,
          f.label,
          f.type,
          f.src,
          f.attr ?? null,
          f.options ? JSON.stringify(f.options) : null,
          f.req ? 1 : 0,
          f.reqWhen ? JSON.stringify(f.reqWhen) : null,
          f.maxLen ?? null,
          f.help ?? null,
        ]
      );
    }
  }

  // Generic return reason categories & correctable items (idempotent check)
  const [[{ rrcCount }]] = await conn.query('SELECT COUNT(*) AS rrcCount FROM return_reason_category');
  if (Number(rrcCount) === 0) {
    const categories = [
      ['OUTSTANDING_PROPERTY', 'Unreturned university property or equipment'],
      ['UNPAID_OBLIGATION', 'Unsettled financial or library obligation'],
      ['INCOMPLETE_INFO', 'Missing or inconsistent form information'],
      ['UNREADABLE_RECEIPT', 'Payment receipt unclear or mismatched'],
    ];
    for (const [code, label] of categories) {
      await conn.query(
        'INSERT INTO return_reason_category (form_type_id, office_type_id, code, label_en, is_active) VALUES (NULL, NULL, ?, ?, 1)',
        [code, label]
      );
    }
  }

  const [[{ ciCount }]] = await conn.query('SELECT COUNT(*) AS ciCount FROM correctable_item');
  if (Number(ciCount) === 0) {
    const items = [
      [null, 'FORM_DATES', 'Effective / last class attendance date', 'FIELD_GROUP', ['last_class_date', 'trigger_date'], null],
      [null, 'REASON_NOTES', 'Withdrawal reason & explanation', 'FIELD_GROUP', ['withdrawal_reason', 'withdrawal_note', 'evening_note'], null],
      [formIds.get('GRADUATE'), 'THESIS_STATUS', 'Thesis / Dissertation status', 'FIELD_GROUP', ['thesis_status', 'clearance_trigger'], null],
      [null, 'SUPPORTING_DOC', 'Supporting document upload', 'DOCUMENT', null, null],
      [null, 'CLEAR_OBLIGATION', 'Settle office obligation and confirm', 'OBLIGATION', null, null],
      [formIds.get('LOST_ID'), 'POLICE_RECEIPT', 'Woreda police receipt & details (Payment 1)', 'PAYMENT_FILE', null, 'WOREDA_POLICE'],
      [formIds.get('LOST_ID'), 'ID_FEE_RECEIPT', 'ID replacement digital receipt & transaction ID (Payment 2)', 'PAYMENT_FILE', null, 'ID_REPLACEMENT'],
    ];
    for (const [ftId, key, label, target, fKeys, pCode] of items) {
      await conn.query(
        `INSERT INTO correctable_item (form_type_id, office_type_id, item_key, label_en, target, field_keys, payment_code, is_active)
         VALUES (?, NULL, ?, ?, ?, ?, ?, 1)`,
        [ftId, key, label, target, fKeys ? JSON.stringify(fKeys) : null, pCode]
      );
    }
  }

  // Helper checklists for key offices (idempotent check)
  const [[{ clCount }]] = await conn.query('SELECT COUNT(*) AS clCount FROM checklist_item');
  if (Number(clCount) === 0) {
    const checklists = [
      ['UNDERGRADUATE', 'DEPARTMENT', 'Confirmed no unreturned lab or department equipment', 0, 1],
      ['UNDERGRADUATE', 'LIBRARY', 'Checked borrowed books and overdue fines', 0, 1],
      ['EVENING', 'FACULTY_ADVISOR', 'Verified evening attendance termination date', 0, 1],
      ['EVENING', 'LIBRARY', 'Checked borrowed library materials', 0, 1],
      ['GRADUATE', 'FACULTY_ADVISOR', 'Verified thesis/research status with student', 0, 1],
      ['GRADUATE', 'ASSOCIATE_DEAN', 'Confirmed postgraduate academic clearance standing', 0, 1],
      ['GRADUATE', 'LIBRARY', 'Verified Kennedy Library thesis deposit & zero overdue books', 0, 1],
      ['LOST_ID', 'CAMPUS_POLICE', 'Verified Woreda police receipt authenticity and student identity', 0, 1],
      ['LOST_ID', 'REGISTRAR', 'Verified ID replacement fee digital transaction ID and amount', 0, 1],
    ];
    for (const [ftCode, otCode, label, optional, order] of checklists) {
      await conn.query(
        `INSERT INTO checklist_item (form_type_id, office_type_id, label_en, is_optional, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [formIds.get(ftCode), otId(otCode), label, optional, order]
      );
    }
  }
}
