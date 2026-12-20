import { getPool } from '../../db/pool.js';
import { logger } from '../../config/logger.js';

async function loadSessionBundle(user, db) {
  const [assignments] = await db.query(
    `SELECT ra.assignment_id, r.role_code, r.default_title, ra.scope_type,
            ra.college_id, c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus,
            ra.office_id, o.title_en AS office_title, o.scope_type AS office_scope_type,
            o.status AS office_status,
            ot.type_code AS office_type_code,
            od.name_en AS office_department_name,
            ra.valid_from, ra.valid_until, ra.status
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN college c ON c.college_id = ra.college_id
       LEFT JOIN office o ON o.office_id = ra.office_id
       LEFT JOIN office_type ot ON ot.office_type_id = o.office_type_id
       LEFT JOIN department od ON od.department_id = o.department_id
      WHERE ra.user_id = ?
        AND ra.status = 'ACTIVE'
        AND ra.valid_from <= CURDATE()
        AND (ra.valid_until IS NULL OR ra.valid_until >= CURDATE())`,
    [user.user_id]
  );

  const [students] = await db.query(
    `SELECT sp.student_number, sp.level, sp.modality, sp.is_foreign, sp.sponsorship_status,
            sp.academic_status, sp.college_id, sp.program_id, sp.department_id,
            c.code AS college_code, c.name_en AS college_name, c.campus AS college_campus,
            d.name_en AS department_name, p.name_en AS program_name
       FROM student_profile sp
       JOIN college c ON c.college_id = sp.college_id
       LEFT JOIN department d ON d.department_id = sp.department_id
       LEFT JOIN program p ON p.program_id = sp.program_id
      WHERE sp.user_id = ?
      LIMIT 1`,
    [user.user_id]
  );

  const [unreadRows] = await db.query(
    `SELECT COUNT(*) AS cnt
       FROM notification
      WHERE user_id = ? AND channel = 'IN_APP' AND read_at IS NULL`,
    [user.user_id]
  );

  return {
    user,
    assignments,
    student: students[0] ?? null,
    unreadNotifications: Number(unreadRows[0]?.cnt ?? 0),
  };
}

export async function findSeededUsers(db = getPool()) {
  const [rows] = await db.query(
    `SELECT u.university_email AS email,
            u.full_name AS fullName,
            r.default_title AS roleTitle,
            r.role_code AS roleCode,
            c.code AS collegeCode
       FROM user_account u
       JOIN v_active_role_assignment ra ON ra.user_id = u.user_id
       JOIN role r ON r.role_code = ra.role_code
       LEFT JOIN college c ON c.college_id = ra.college_id
      WHERE u.status = 'ACTIVE'
      ORDER BY r.role_id, u.full_name`
  );
  return rows;
}

export async function findUserSessionByEmail(email, db = getPool()) {
  const [users] = await db.query(
    `SELECT user_id, university_email, full_name, language, status, photo_file_id,
            google_subject, last_sign_in_at, sessions_revoked_before, removed_at
       FROM user_account
      WHERE university_email = ?
      LIMIT 1`,
    [email.toLowerCase()]
  );
  const user = users[0];
  if (!user) return null;
  return loadSessionBundle(user, db);
}

export async function findUserSessionById(userId, db = getPool()) {
  const [users] = await db.query(
    `SELECT user_id, university_email, full_name, language, status, photo_file_id,
            google_subject, last_sign_in_at, sessions_revoked_before, removed_at
       FROM user_account
      WHERE user_id = ?
      LIMIT 1`,
    [userId]
  );
  const user = users[0];
  if (!user) return null;
  return loadSessionBundle(user, db);
}

/**
 * Records sign-in and atomically claims the one-time welcome email slot when
 * this is the user's very first successful sign-in (last_sign_in_at IS NULL
 * AND welcome_email_sent_at IS NULL).
 *
 * InnoDB row locking on the conditional UPDATE guarantees that concurrent
 * first-time logins cannot both win affectedRows === 1.
 */
export async function markSignIn(userId, { googleSubject = null } = {}, db = getPool()) {
  try {
    const [claimRes] = googleSubject
      ? await db.query(
          `UPDATE user_account
              SET google_subject = COALESCE(google_subject, ?),
                  status = IF(status = 'INVITED', 'ACTIVE', status),
                  last_sign_in_at = CURRENT_TIMESTAMP(3),
                  welcome_email_sent_at = CURRENT_TIMESTAMP(3)
            WHERE user_id = ?
              AND last_sign_in_at IS NULL
              AND welcome_email_sent_at IS NULL`,
          [googleSubject, userId]
        )
      : await db.query(
          `UPDATE user_account
              SET status = IF(status = 'INVITED', 'ACTIVE', status),
                  last_sign_in_at = CURRENT_TIMESTAMP(3),
                  welcome_email_sent_at = CURRENT_TIMESTAMP(3)
            WHERE user_id = ?
              AND last_sign_in_at IS NULL
              AND welcome_email_sent_at IS NULL`,
          [userId]
        );

    if (Number(claimRes?.affectedRows ?? 0) === 1) {
      return { isFirstSignIn: true, welcomeClaimed: true };
    }
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') {
      throw err;
    }
    logger.warn('welcome_email_sent_at column missing during sign-in; falling back to legacy markSignIn', {
      userId,
    });
  }

  if (googleSubject) {
    await db.query(
      `UPDATE user_account
          SET google_subject = COALESCE(google_subject, ?),
              status = IF(status = 'INVITED', 'ACTIVE', status),
              last_sign_in_at = CURRENT_TIMESTAMP(3)
        WHERE user_id = ?`,
      [googleSubject, userId]
    );
  } else {
    await db.query(
      'UPDATE user_account SET last_sign_in_at = CURRENT_TIMESTAMP(3) WHERE user_id = ?',
      [userId]
    );
  }

  return { isFirstSignIn: false, welcomeClaimed: false };
}
