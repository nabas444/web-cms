import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveUploadedFile } from '../services/fileStorage.js';
import { DEMO_PEOPLE } from './scenario.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_AVATAR_PATH = path.join(__dirname, 'assets', 'demo-student-avatar.png');

export async function seedPeople(conn, dates, org, ref) {
  const userIds = new Map();

  // 1. Students
  for (const s of DEMO_PEOPLE.students) {
    await conn.query(
      `INSERT INTO user_account
         (university_email, full_name, status, language, welcome_email_sent_at, email_delivery_status, email_delivery_note)
       VALUES (?, ?, 'ACTIVE', 'en', CURRENT_TIMESTAMP(3), 'FLAGGED_FAKE', 'Demo seed account — email disabled')
       ON DUPLICATE KEY UPDATE
         full_name = VALUES(full_name),
         status = 'ACTIVE',
         email_delivery_status = 'FLAGGED_FAKE',
         email_delivery_note = 'Demo seed account — email disabled'`,
      [s.email, s.fullName]
    );
    const [[uRow]] = await conn.query('SELECT user_id FROM user_account WHERE university_email = ?', [s.email]);
    const userId = Number(uRow.user_id);
    userIds.set(s.email, userId);

    const collegeId = org.collegeIds.get(s.collegeCode);
    const deptId = org.deptIds.get(`${s.collegeCode}:${s.department}`);
    const progId = org.programIds.get(`${s.collegeCode}:${s.program}:${s.level}:${s.modality}`);

    await conn.query(
      `INSERT INTO student_profile
         (user_id, student_number, college_id, program_id, department_id, modality, level,
          is_foreign, sponsorship_status, academic_status, year_class, semester)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
       ON DUPLICATE KEY UPDATE
         sponsorship_status = VALUES(sponsorship_status),
         is_foreign = VALUES(is_foreign)`,
      [
        userId,
        s.studentNumber,
        collegeId,
        progId,
        deptId,
        s.modality,
        s.level,
        s.isForeign,
        s.sponsorshipStatus,
        s.yearClass,
        s.semester,
      ]
    );

    const studentRoleId = ref.roleIdByCode.get('ROLE_STUDENT');
    const [existingRa] = await conn.query(
      `SELECT assignment_id FROM role_assignment WHERE user_id = ? AND role_id = ? AND status = 'ACTIVE'`,
      [userId, studentRoleId]
    );
    if (!existingRa.length) {
      await conn.query(
        `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
         VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
        [userId, studentRoleId, collegeId, dates.effectiveFrom]
      );
    }
  }

  // 2. Staff & Administrators
  for (const st of DEMO_PEOPLE.staff) {
    await conn.query(
      `INSERT INTO user_account
         (university_email, full_name, status, language, welcome_email_sent_at, email_delivery_status, email_delivery_note)
       VALUES (?, ?, 'ACTIVE', 'en', CURRENT_TIMESTAMP(3), 'FLAGGED_FAKE', 'Demo seed account — email disabled')
       ON DUPLICATE KEY UPDATE
         full_name = VALUES(full_name),
         status = 'ACTIVE',
         email_delivery_status = 'FLAGGED_FAKE',
         email_delivery_note = 'Demo seed account — email disabled'`,
      [st.email, st.fullName]
    );
    const [[uRow]] = await conn.query('SELECT user_id FROM user_account WHERE university_email = ?', [st.email]);
    const userId = Number(uRow.user_id);
    userIds.set(st.email, userId);

    const roleId = ref.roleIdByCode.get(st.roleCode);
    const collegeId = st.scopeType === 'COLLEGE' || st.scopeType === 'OFFICE'
      ? org.collegeIds.get(st.collegeCode) ?? null
      : null;

    let officeId = null;
    if (st.scopeType === 'CROSS_COLLEGE') {
      officeId = org.officeIds.get(st.officeKey);
    } else if (st.scopeType === 'OFFICE') {
      const key = st.department
        ? `${st.collegeCode}:${st.officeType}:${st.department}`
        : `${st.collegeCode}:${st.officeType}`;
      officeId = org.officeIds.get(key);
    }

    const [existingRa] = await conn.query(
      `SELECT assignment_id FROM role_assignment
        WHERE user_id = ? AND role_id = ? AND scope_type = ? AND status = 'ACTIVE'`,
      [userId, roleId, st.scopeType]
    );
    if (!existingRa.length) {
      await conn.query(
        `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        [userId, roleId, st.scopeType, collegeId, officeId, dates.effectiveFrom]
      );
    }
  }

  // 3. Seed synthetic demo student avatar for Lost ID student (Natnael Girma) for Campus Police photo check (FR-113)
  const lostIdStudentId = userIds.get('natnael.girma@aau.edu.et');
  if (lostIdStudentId) {
    try {
      const [[uPhoto]] = await conn.query(
        'SELECT photo_file_id FROM user_account WHERE user_id = ? LIMIT 1',
        [lostIdStudentId]
      );
      if (!uPhoto?.photo_file_id) {
        const avatarBytes = await fs.readFile(DEMO_AVATAR_PATH);
        const stored = await saveUploadedFile({
          buffer: avatarBytes,
          originalName: 'demo-student-avatar.png',
          mimeType: 'image/png',
          subDir: 'photos',
        });
        const [fRes] = await conn.query(
          `INSERT INTO uploaded_file
             (purpose, uploaded_by, original_name, stored_path, mime_type, size_bytes, checksum_sha256, version_no, is_current)
           VALUES ('USER_PHOTO', ?, ?, ?, ?, ?, ?, 1, 1)`,
          [
            lostIdStudentId,
            stored.originalName,
            stored.storedPath,
            stored.mimeType,
            stored.sizeBytes,
            stored.checksumSha256,
          ]
        );
        await conn.query('UPDATE user_account SET photo_file_id = ? WHERE user_id = ?', [
          fRes.insertId,
          lostIdStudentId,
        ]);
      }
    } catch {
      // Optional demo avatar file; skip silently if unavailable
    }
  }

  // 4. Two seeded announcements (idempotent by title)
  const sysAdminId = userIds.get('fikadu.tessema@aau.edu.et');
  const cncsAdminId = userIds.get('samuel.mekonnen@aau.edu.et');
  const [annCount] = await conn.query('SELECT COUNT(*) AS cnt FROM announcement');
  if (Number(annCount[0].cnt) === 0) {
    const [a1] = await conn.query(
      `INSERT INTO announcement (scope, college_id, category, audience_students, audience_staff, status, publish_at, is_pinned, published_by)
       VALUES ('UNIVERSITY', NULL, 'DEADLINE', 1, 1, 'PUBLISHED', ?, 1, ?)`,
      [dates.publishedAt, sysAdminId]
    );
    await conn.query(
      `INSERT INTO announcement_text (announcement_id, language, title, body)
       VALUES (?, 'en', 'Semester II Withdrawal Deadline', ?)`,
      [
        a1.insertId,
        `All withdrawal clearance requests must be submitted before ${dates.withdrawalDeadline}. Completed forms must be returned within two weeks of your last class attendance.`,
      ]
    );

    const [a2] = await conn.query(
      `INSERT INTO announcement (scope, college_id, category, audience_students, audience_staff, status, publish_at, is_pinned, published_by)
       VALUES ('COLLEGE', ?, 'NOTICE', 1, 1, 'PUBLISHED', ?, 0, ?)`,
      [org.collegeIds.get('CNCS'), dates.publishedAt, cncsAdminId]
    );
    await conn.query(
      `INSERT INTO announcement_text (announcement_id, language, title, body)
       VALUES (?, 'en', 'CNCS Clearance Office Hours', 'CNCS offices process online clearance tasks Monday to Friday, 08:30–17:00 EAT.')`,
      [a2.insertId]
    );
  }

  return { userIds };
}
