import { getPool } from '../../db/pool.js';

export async function findFileWithRequest(fileId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT uf.*, cr.student_id, cr.college_id
       FROM uploaded_file uf
       LEFT JOIN clearance_request cr ON cr.request_id = uf.request_id
      WHERE uf.file_id = ?
      LIMIT 1`,
    [fileId]
  );
  return rows[0] ?? null;
}

/**
 * Resolves the user who owns a USER_PHOTO file, along with their college IDs and whether they are a System Admin.
 */
export async function findPhotoOwnerScope(fileId, db = getPool()) {
  const [rows] = await db.query(
    `SELECT u.user_id,
            sp.college_id AS student_college_id,
            EXISTS (
              SELECT 1 FROM role_assignment ra
              JOIN role r ON r.role_id = ra.role_id
             WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE' AND r.role_code = 'ROLE_SYSTEM_ADMIN'
            ) AS is_system_admin
       FROM user_account u
       LEFT JOIN student_profile sp ON sp.user_id = u.user_id
      WHERE u.photo_file_id = ?
      LIMIT 1`,
    [fileId]
  );
  const owner = rows[0];
  if (!owner) return null;

  const [raRows] = await db.query(
    `SELECT DISTINCT college_id
       FROM role_assignment
      WHERE user_id = ? AND status = 'ACTIVE' AND college_id IS NOT NULL`,
    [owner.user_id]
  );
  const collegeIds = new Set();
  if (owner.student_college_id) collegeIds.add(Number(owner.student_college_id));
  for (const r of raRows) {
    if (r.college_id) collegeIds.add(Number(r.college_id));
  }

  return {
    userId: Number(owner.user_id),
    isSystemAdmin: Boolean(owner.is_system_admin),
    collegeIds: [...collegeIds],
  };
}

export async function officeHasTaskForStudent(officeIds, studentUserId, db = getPool()) {
  if (!officeIds.length || !studentUserId) return false;
  const [rows] = await db.query(
    `SELECT 1
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
      WHERE cr.student_id = ? AND ct.office_id IN (?)
      LIMIT 1`,
    [studentUserId, officeIds]
  );
  return rows.length > 0;
}

export async function officeHasActiveTaskOnRequest(officeIds, requestId, db = getPool()) {
  if (!officeIds.length || !requestId) return false;
  const [rows] = await db.query(
    `SELECT 1 FROM clearance_task
      WHERE request_id = ? AND office_id IN (?) AND task_status <> 'WAITING'
      LIMIT 1`,
    [requestId, officeIds]
  );
  return rows.length > 0;
}

export async function logReceiptView({ viewerId, requestId, studentId, item, fileId }, db = getPool()) {
  await db.query(
    `INSERT INTO record_view_log (viewer_id, request_id, student_id, item, file_id)
     VALUES (?, ?, ?, ?, ?)`,
    [viewerId, requestId, studentId, item, fileId]
  );
}
