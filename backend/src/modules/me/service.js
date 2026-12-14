import { ROLE_CODE } from '../../config/constants.js';
import { getStudent } from '../../services/studentRecord.js';
import { safeWriteAudit } from '../../services/auditService.js';
import { Errors } from '../../utils/errors.js';
import { findProfileRow, updateProfileSettings } from './repo.js';

function formatProfile(row, auth, student) {
  const isStudentOnly =
    auth.roleCodes.length === 1 && auth.roleCodes[0] === ROLE_CODE.STUDENT;

  const lockedFields = [
    { key: 'full_name', label: 'Full name', value: row.full_name },
    { key: 'university_email', label: 'University email', value: row.university_email },
  ];

  if (student) {
    lockedFields.push(
      { key: 'student_number', label: 'I.D. No.', value: student.studentNumber },
      { key: 'college', label: 'College', value: student.college.name },
      { key: 'program', label: 'Program', value: student.program },
      { key: 'level', label: 'Level', value: student.level },
      { key: 'modality', label: 'Modality', value: student.modality }
    );
  } else if (auth.primaryAssignment) {
    lockedFields.push({
      key: 'role',
      label: 'Role',
      value: auth.primaryAssignment.default_title,
    });
    if (auth.primaryAssignment.college_name) {
      lockedFields.push({
        key: 'college',
        label: 'College',
        value: auth.primaryAssignment.college_name,
      });
    }
    if (auth.primaryAssignment.office_title) {
      lockedFields.push({
        key: 'office',
        label: 'Office',
        value: auth.primaryAssignment.office_title,
      });
    }
  }

  return {
    userId: Number(row.user_id),
    fullName: row.full_name,
    email: row.university_email,
    photoUrl: row.photo_file_id ? `/api/v1/files/${row.photo_file_id}` : null,
    canUploadPhoto: !isStudentOnly, // DC-33: students cannot upload photos
    lockedFields,
    settings: {
      phone: row.phone ?? null,
      language: row.language,
      notifyInApp: Boolean(row.notify_in_app),
      notifyEmail: Boolean(row.notify_email),
      digestMode: row.digest_mode,
      digestTime: row.digest_time ? String(row.digest_time).slice(0, 5) : null,
    },
    lastSignInAt: row.last_sign_in_at
      ? new Date(row.last_sign_in_at).toISOString()
      : null,
  };
}

export async function getMyProfile(auth) {
  const row = await findProfileRow(auth.userId);
  if (!row) throw Errors.notFound();
  const student = auth.roleCodes.includes(ROLE_CODE.STUDENT)
    ? await getStudent(auth.userId)
    : null;
  return formatProfile(row, auth, student);
}

export async function updateMyProfile(auth, updates) {
  const row = await updateProfileSettings(auth.userId, updates);
  if (!row) throw Errors.notFound();
  const student = auth.roleCodes.includes(ROLE_CODE.STUDENT)
    ? await getStudent(auth.userId)
    : null;
  await safeWriteAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    collegeId: auth.primaryAssignment?.college_id ?? auth.student?.college_id ?? null,
    action: 'PROFILE_UPDATED',
    entityType: 'USER_ACCOUNT',
    entityId: auth.userId,
    detail: {
      outcome: 'SUCCESS',
      changedFields: Object.keys(updates || {}),
    },
  });
  return formatProfile(row, auth, student);
}
