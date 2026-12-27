import { getPool } from '../../db/pool.js';

export async function listStudentRequests(
  studentId,
  { status = null, typeCode = null, q = null, offset = 0, limit = 20 },
  db = getPool()
) {
  const where = ['cr.student_id = ?'];
  const params = [studentId];

  if (status) {
    where.push('cr.status = ?');
    params.push(status);
  }
  if (typeCode) {
    where.push('ft.type_code = ?');
    params.push(typeCode);
  }
  if (q) {
    where.push('(cr.reference_no LIKE ? OR ft.name_en LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT cr.request_id, cr.reference_no, cr.status, cr.submitted_at, cr.updated_at,
            ft.type_code, ft.name_en AS form_name,
            co.title_en AS current_office_title
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       LEFT JOIN clearance_task ct ON ct.task_id = cr.current_task_id
       LEFT JOIN office co ON co.office_id = ct.office_id
      WHERE ${whereSql}
      ORDER BY cr.updated_at DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { total: Number(total), rows };
}

export async function findStudentRequestFull(requestId, studentId, db = getPool()) {
  const [[reqRow]] = await db.query(
    `SELECT cr.*, ft.type_code, ft.name_en AS form_name, ft.official_form_no, ft.form_no_status
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
      WHERE cr.request_id = ? AND cr.student_id = ?
      LIMIT 1`,
    [requestId, studentId]
  );
  if (!reqRow) return null;

  const [[latestVer]] = await db.query(
    'SELECT * FROM request_version WHERE request_id = ? ORDER BY version_no DESC LIMIT 1',
    [requestId]
  );
  const [fields] = await db.query(
    'SELECT * FROM form_field_definition WHERE form_type_id = ? ORDER BY sort_order',
    [reqRow.form_type_id]
  );
  const [documentRequirements] = await db.query(
    'SELECT * FROM document_requirement WHERE form_type_id = ? ORDER BY sort_order',
    [reqRow.form_type_id]
  );
  const [tasks] = await db.query(
    `SELECT ct.*, ws.student_hint_en, ws.title_en AS stage_title,
            COALESCE(ws.title_en, o.title_en, ot.default_title_en) AS office_title,
            r.default_title AS role_title,
            o.scope_type
       FROM clearance_task ct
       JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
       JOIN office_type ot ON ot.office_type_id = ws.office_type_id
       JOIN role r ON r.role_id = ws.responsible_role_id
       LEFT JOIN office o ON o.office_id = ct.office_id
      WHERE ct.request_id = ?
      ORDER BY ct.sequence_no`,
    [requestId]
  );
  const [files] = await db.query(
    `SELECT * FROM uploaded_file
      WHERE request_id = ? AND purpose = 'SUPPORTING_DOCUMENT'
      ORDER BY created_at DESC`,
    [requestId]
  );
  const [history] = await db.query(
    `SELECT rh.history_id, rh.event_type, rh.detail, rh.created_at,
            o.title_en AS office_title, u.full_name AS actor_name
       FROM request_history rh
       LEFT JOIN office o ON o.office_id = rh.office_id
       LEFT JOIN user_account u ON u.user_id = rh.actor_user_id
      WHERE rh.request_id = ?
      ORDER BY rh.created_at ASC`,
    [requestId]
  );
  const [[decidedCount]] = await db.query(
    `SELECT COUNT(*) AS cnt FROM approval_decision ad
       JOIN clearance_task ct ON ct.task_id = ad.task_id
      WHERE ct.request_id = ?`,
    [requestId]
  );
  const [[completionDoc]] = await db.query(
    'SELECT document_id FROM completion_document WHERE request_id = ? LIMIT 1',
    [requestId]
  );

  let returnInfo = null;
  if (reqRow.status === 'RETURNED') {
    const [[retDec]] = await db.query(
      `SELECT ad.reason, ad.correct_item_ids, ad.round_no, ad.decided_at,
              o.title_en AS office_title, rrc.label_en AS reason_category
         FROM approval_decision ad
         JOIN clearance_task ct ON ct.task_id = ad.task_id
         LEFT JOIN office o ON o.office_id = ct.office_id
         LEFT JOIN return_reason_category rrc ON rrc.category_id = ad.reason_category_id
        WHERE ct.request_id = ? AND ad.decision_type = 'RETURNED'
        ORDER BY ad.decided_at DESC LIMIT 1`,
      [requestId]
    );
    if (retDec) {
      const ids =
        typeof retDec.correct_item_ids === 'string'
          ? JSON.parse(retDec.correct_item_ids)
          : retDec.correct_item_ids || [];
      let correctItems = [];
      if (ids.length > 0) {
        const [ciRows] = await db.query(
          'SELECT * FROM correctable_item WHERE item_id IN (?)',
          [ids]
        );
        correctItems = ciRows;
      }
      returnInfo = { retDec, correctItems };
    }
  }

  return {
    reqRow,
    latestVer,
    fields,
    documentRequirements,
    tasks,
    files,
    history,
    hasDecisions: Number(decidedCount.cnt) > 0,
    completionDocumentId: completionDoc ? Number(completionDoc.document_id) : null,
    returnInfo,
  };
}

export async function updateDraftFieldData(requestId, fieldData, db = getPool()) {
  await db.query(
    "UPDATE request_version SET field_data = ? WHERE request_id = ? AND kind = 'DRAFT'",
    [JSON.stringify(fieldData), requestId]
  );
  await db.query(
    'UPDATE clearance_request SET updated_at = CURRENT_TIMESTAMP(3) WHERE request_id = ?',
    [requestId]
  );
}

export async function removeSupportingFile(requestId, fileId, db = getPool()) {
  const [res] = await db.query(
    `DELETE FROM uploaded_file
      WHERE file_id = ? AND request_id = ? AND purpose = 'SUPPORTING_DOCUMENT'`,
    [fileId, requestId]
  );
  return res.affectedRows > 0;
}
