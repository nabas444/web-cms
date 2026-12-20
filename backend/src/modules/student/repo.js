import { getPool } from '../../db/pool.js';

export async function findStudentOpenRequests(studentId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT cr.request_id, cr.reference_no, cr.status, cr.return_limit_date, cr.submitted_at, cr.updated_at,
            ft.type_code, ft.name_en AS form_name
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
      WHERE cr.student_id = ?
        AND cr.status IN ('IN_REVIEW','RETURNED')
      ORDER BY cr.updated_at DESC`,
    [studentId]
  );
  return rows;
}

export async function findTasksForRequest(requestId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT ct.task_id, ct.sequence_no, ct.task_status, ct.activated_at, ct.decided_at, ct.skip_reason,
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
  return rows;
}

export async function findLatestAnnouncementsForStudent(collegeId, userId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT a.announcement_id, a.scope, a.category, a.is_pinned, a.publish_at, a.edited_at,
            atxt.title, atxt.body,
            c.name_en AS college_name,
            IF(ar.user_id IS NULL, 0, 1) AS is_read
       FROM announcement a
       JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
       LEFT JOIN college c ON c.college_id = a.college_id
       LEFT JOIN announcement_read ar ON ar.announcement_id = a.announcement_id AND ar.user_id = ?
      WHERE a.status = 'PUBLISHED'
        AND a.audience_students = 1
        AND (a.scope = 'UNIVERSITY' OR a.college_id = ?)
      ORDER BY a.is_pinned DESC, a.publish_at DESC
      LIMIT 5`,
    [userId, collegeId]
  );
  return rows;
}
