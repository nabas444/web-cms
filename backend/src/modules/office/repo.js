import { getPool } from '../../db/pool.js';

export async function findOfficeTaskQueue(
  officeId,
  {
    tab = 'PENDING',
    typeCode = null,
    q = null,
    owningCollegeId = null,
    scopeTag = null,
    dateRange = null,
    offset = 0,
    limit = 20,
  },
  db = getPool()
) {
  const where = ['ct.office_id = ?'];
  const params = [officeId];

  if (tab === 'PENDING') where.push("ct.task_status = 'PENDING'");
  else if (tab === 'OVERDUE') where.push("ct.task_status = 'PENDING' AND ct.overdue_at IS NOT NULL");
  else if (tab === 'RESUBMITTED') where.push("ct.task_status = 'PENDING' AND ct.round_no > 1");
  else if (tab === 'RETURNED') where.push("ct.task_status = 'RETURNED'");
  else if (tab === 'DECIDED') where.push("ct.task_status = 'APPROVED'");
  else if (tab === 'WAITING') where.push("ct.task_status = 'WAITING'");
  else if (tab === 'PAYMENT_2') {
    where.push("ct.task_status = 'PENDING' AND ft.type_code = 'LOST_ID'");
  }

  if (typeCode) {
    where.push('ft.type_code = ?');
    params.push(typeCode);
  }
  if (owningCollegeId) {
    where.push('cr.college_id = ?');
    params.push(Number(owningCollegeId));
  }
  if (scopeTag === 'LOCAL') {
    where.push("(c.campus = '6 Kilo' AND ft.type_code IN ('UNDERGRADUATE','EVENING'))");
  } else if (scopeTag === 'CROSS_COLLEGE') {
    where.push("(c.campus <> '6 Kilo' OR ft.type_code IN ('GRADUATE','LOST_ID'))");
  }
  if (q) {
    where.push('(cr.reference_no LIKE ? OR ft.official_form_no LIKE ? OR u.full_name LIKE ? OR sp.student_number LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (dateRange) {
    if (dateRange.isFullyFuture) {
      where.push('1=0');
    } else if (dateRange.fromSql) {
      const tsCol = tab === 'DECIDED' || tab === 'RETURNED' ? 'ct.decided_at' : 'ct.activated_at';
      where.push(`${tsCol} >= ? AND ${tsCol} < ?`);
      params.push(dateRange.fromSql, dateRange.toSql);
    }
  }

  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       JOIN college c ON c.college_id = cr.college_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT ct.task_id, ct.request_id, ct.task_status, ct.round_no, ct.activated_at, ct.overdue_at,
            cr.reference_no, cr.college_id,
            ft.type_code, ft.name_en AS form_name, ft.official_form_no,
            u.full_name AS student_name, u.photo_file_id AS student_photo_file_id, sp.student_number,
            c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       JOIN college c ON c.college_id = cr.college_id
      WHERE ${whereSql}
      ORDER BY ct.activated_at ASC, ct.task_id ASC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { total: Number(total), rows };
}

export async function findOfficeTaskCounts(officeId, db = getPool()) {
  const [[row]] = await db.query(
    `SELECT
       SUM(task_status = 'PENDING') AS pending_cnt,
       SUM(task_status = 'PENDING' AND overdue_at IS NOT NULL) AS overdue_cnt,
       SUM(task_status = 'PENDING' AND round_no > 1) AS resubmitted_cnt,
       SUM(task_status = 'RETURNED') AS returned_cnt,
       SUM(task_status = 'APPROVED') AS decided_cnt,
       SUM(task_status = 'WAITING') AS waiting_cnt
      FROM clearance_task
     WHERE office_id = ?`,
    [officeId]
  );
  return {
    pending: Number(row?.pending_cnt ?? 0),
    overdue: Number(row?.overdue_cnt ?? 0),
    resubmitted: Number(row?.resubmitted_cnt ?? 0),
    returned: Number(row?.returned_cnt ?? 0),
    decided: Number(row?.decided_cnt ?? 0),
    waiting: Number(row?.waiting_cnt ?? 0),
  };
}

export async function findOfficeScopeBreakdown(officeId, db = getPool()) {
  const [[row]] = await db.query(
    `SELECT
       SUM(c.campus = '6 Kilo' AND ft.type_code IN ('UNDERGRADUATE','EVENING')) AS local_cnt,
       SUM(c.campus <> '6 Kilo' OR ft.type_code IN ('GRADUATE','LOST_ID')) AS cross_cnt
      FROM clearance_task ct
      JOIN clearance_request cr ON cr.request_id = ct.request_id
      JOIN form_type ft ON ft.form_type_id = cr.form_type_id
      JOIN college c ON c.college_id = cr.college_id
     WHERE ct.office_id = ? AND ct.task_status = 'PENDING'`,
    [officeId]
  );
  const [colleges] = await db.query(
    `SELECT DISTINCT c.college_id, c.code, c.name_en
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN college c ON c.college_id = cr.college_id
      WHERE ct.office_id = ?
      ORDER BY c.code`,
    [officeId]
  );
  return {
    local: Number(row?.local_cnt ?? 0),
    crossCollege: Number(row?.cross_cnt ?? 0),
    colleges: colleges.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
    })),
  };
}

export async function findTaskReviewBundle(taskId, officeId, db = getPool()) {
  const [[task]] = await db.query(
    `SELECT ct.*, ws.visible_fields, ws.office_type_id, ws.is_locked_last,
            ot.type_code AS office_type_code,
            cr.reference_no, cr.status AS request_status, cr.student_id, cr.college_id,
            cr.form_type_id, cr.submitted_at,
            ft.type_code, ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            o.title_en AS office_title, o.scope_type AS office_scope_type,
            c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus
       FROM clearance_task ct
       JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
       JOIN office_type ot ON ot.office_type_id = ws.office_type_id
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN office o ON o.office_id = ct.office_id
       JOIN college c ON c.college_id = cr.college_id
      WHERE ct.task_id = ? AND ct.office_id = ?
      LIMIT 1`,
    [taskId, officeId]
  );
  if (!task) return null;

  const [[latestVer]] = await db.query(
    'SELECT field_data FROM request_version WHERE request_id = ? ORDER BY version_no DESC LIMIT 1',
    [task.request_id]
  );
  const [allTasks] = await db.query(
    `SELECT ct.task_id, ct.sequence_no, ct.task_status, ct.decided_at,
            COALESCE(ws.title_en, o.title_en, ot.default_title_en) AS office_title
       FROM clearance_task ct
       JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
       JOIN office_type ot ON ot.office_type_id = ws.office_type_id
       LEFT JOIN office o ON o.office_id = ct.office_id
      WHERE ct.request_id = ?
      ORDER BY ct.sequence_no`,
    [task.request_id]
  );
  const [checklist] = await db.query(
    `SELECT checklist_item_id, label_en, is_optional
       FROM checklist_item
      WHERE form_type_id = ? AND office_type_id = ? AND is_active = 1
      ORDER BY sort_order`,
    [task.form_type_id, task.office_type_id]
  );
  const [documents] = await db.query(
    `SELECT file_id, original_name, mime_type, size_bytes, version_no, created_at, is_current
       FROM uploaded_file
      WHERE request_id = ? AND purpose = 'SUPPORTING_DOCUMENT'
      ORDER BY created_at DESC`,
    [task.request_id]
  );

  const [[paymentType]] = await db.query(
    `SELECT payment_type_id, payment_code, label_en
       FROM payment_type
      WHERE form_type_id = ? AND verify_office_type_id = ? AND is_required = 1
      LIMIT 1`,
    [task.form_type_id, task.office_type_id]
  );

  let payment = null;
  if (paymentType) {
    const [[pr]] = await db.query(
      `SELECT * FROM payment_record
        WHERE request_id = ? AND payment_code = ?
        LIMIT 1`,
      [task.request_id, paymentType.payment_code]
    );
    let paymentFiles = [];
    if (pr) {
      const [pf] = await db.query(
        `SELECT file_id, original_name, mime_type, size_bytes, version_no, is_current, created_at
           FROM uploaded_file
          WHERE payment_id = ? AND purpose = 'PAYMENT_EVIDENCE'
          ORDER BY version_no DESC`,
        [pr.payment_id]
      );
      paymentFiles = pf;
    }
    payment = {
      paymentType,
      record: pr || null,
      files: paymentFiles,
    };
  }

  return { task, latestVer, allTasks, checklist, documents, payment };
}

export async function findMyDecisions(officerId, { decisionType = null, offset = 0, limit = 20 }, db = getPool()) {
  const where = ['ad.decided_by = ?'];
  const params = [officerId];
  if (decisionType) {
    where.push('ad.decision_type = ?');
    params.push(decisionType);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM approval_decision ad WHERE ${whereSql}`,
    params
  );
  const [rows] = await db.query(
    `SELECT ad.decision_id, ad.task_id, ad.decision_type, ad.reason, ad.round_no, ad.decided_at,
            cr.request_id, cr.reference_no, ft.name_en AS form_name, u.full_name AS student_name
       FROM approval_decision ad
       JOIN clearance_task ct ON ct.task_id = ad.task_id
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
      WHERE ${whereSql}
      ORDER BY ad.decided_at DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return { total: Number(total), rows };
}

export async function findRegistrarRecords(collegeId, { typeCode = null, q = null, offset = 0, limit = 20 }, db = getPool()) {
  const where = ["cr.college_id = ? AND cr.status = 'COMPLETED'"];
  const params = [collegeId];
  if (typeCode) {
    where.push('ft.type_code = ?');
    params.push(typeCode);
  }
  if (q) {
    where.push('(cr.reference_no LIKE ? OR ft.official_form_no LIKE ? OR u.full_name LIKE ? OR sp.student_number LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
      WHERE ${whereSql}`,
    params
  );
  const [rows] = await db.query(
    `SELECT cr.request_id, cr.reference_no, cr.completed_at,
            ft.type_code, ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            u.full_name AS student_name, u.photo_file_id AS student_photo_file_id, sp.student_number,
            cd.qr_token, cd.pdf_hash
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       LEFT JOIN completion_document cd ON cd.request_id = cr.request_id
      WHERE ${whereSql}
      ORDER BY cr.completed_at DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return { total: Number(total), rows };
}

export async function findRegistrarRecordById(collegeId, requestId, db = getPool()) {
  const [[row]] = await db.query(
    `SELECT cr.request_id, cr.reference_no, cr.completed_at,
            ft.type_code, ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            u.full_name AS student_name, u.photo_file_id AS student_photo_file_id, sp.student_number,
            cd.qr_token, cd.pdf_hash, cd.template_version, cd.snapshot
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       JOIN completion_document cd ON cd.request_id = cr.request_id
      WHERE cr.college_id = ? AND cr.request_id = ? AND cr.status = 'COMPLETED'
      LIMIT 1`,
    [collegeId, requestId]
  );
  return row || null;
}

export async function findStudentPhotoFileForTask(taskId, officeId, db = getPool()) {
  const [[row]] = await db.query(
    `SELECT ct.request_id, cr.student_id, u.photo_file_id,
            uf.stored_path, uf.storage_driver, uf.mime_type, uf.original_name
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN user_account u ON u.user_id = cr.student_id
       LEFT JOIN uploaded_file uf ON uf.file_id = u.photo_file_id
      WHERE ct.task_id = ? AND ct.office_id = ?
      LIMIT 1`,
    [taskId, officeId]
  );
  return row || null;
}

export async function insertRecordViewLog(
  { viewerId, requestId, studentId, item, fileId = null },
  db = getPool()
) {
  await db.query(
    `INSERT INTO record_view_log (viewer_id, request_id, student_id, item, file_id)
     VALUES (?, ?, ?, ?, ?)`,
    [viewerId, requestId, studentId, item, fileId]
  );
}

export async function findMyAccessLog(viewerId, { offset = 0, limit = 20 }, db = getPool()) {
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM record_view_log WHERE viewer_id = ?',
    [viewerId]
  );
  const [rows] = await db.query(
    `SELECT rvl.view_id, rvl.request_id, rvl.item, rvl.file_id, rvl.viewed_at,
            cr.reference_no, u.full_name AS student_name, sp.student_number
       FROM record_view_log rvl
       JOIN clearance_request cr ON cr.request_id = rvl.request_id
       JOIN user_account u ON u.user_id = rvl.student_id
       LEFT JOIN student_profile sp ON sp.user_id = rvl.student_id
      WHERE rvl.viewer_id = ?
      ORDER BY rvl.viewed_at DESC
      LIMIT ? OFFSET ?`,
    [viewerId, limit, offset]
  );
  return { total: Number(total), rows };
}
