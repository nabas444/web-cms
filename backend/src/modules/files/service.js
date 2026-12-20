import { ROLE_CODE } from '../../config/constants.js';
import { readStoredFileBytes } from '../../services/fileStorage.js';
import { Errors } from '../../utils/errors.js';
import {
  findFileWithRequest,
  findPhotoOwnerScope,
  officeHasActiveTaskOnRequest,
  officeHasTaskForStudent,
  logReceiptView,
} from './repo.js';

/**
 * Enforces Fix 5 Photo Visibility Policy for USER_PHOTO:
 * - Owner: always allowed
 * - System Admin: allowed (directory & account detail)
 * - College Admin: allowed only for students/staff of their own college (never System Admins or other colleges)
 * - Office Officer / Registrar: allowed only for students who have a task at the officer's office
 * - All others (including other students): 404 Not Found
 */
async function canViewUserPhoto(fileRow, auth, deps = {}) {
  const findOwner = deps.findPhotoOwnerScope || findPhotoOwnerScope;
  const hasOfficeTask = deps.officeHasTaskForStudent || officeHasTaskForStudent;

  const owner = await findOwner(fileRow.file_id);
  if (!owner) return false;

  if (Number(owner.userId) === Number(auth.userId)) return true;
  if (auth.roleCodes.includes(ROLE_CODE.SYSTEM_ADMIN)) return true;

  if (auth.roleCodes.includes(ROLE_CODE.COLLEGE_ADMIN)) {
    const callerCollegeId = auth.primaryAssignment?.college_id
      ? Number(auth.primaryAssignment.college_id)
      : null;
    if (!callerCollegeId || owner.isSystemAdmin) return false;
    return owner.collegeIds.includes(callerCollegeId);
  }

  const officeIds = (auth.assignments || [])
    .map((a) => a.office_id)
    .filter((id) => id !== null && id !== undefined)
    .map(Number);
  if (officeIds.length > 0) {
    return hasOfficeTask(officeIds, owner.userId);
  }

  return false;
}

export async function loadAuthorizedFile(fileId, auth, deps = {}) {
  const findFile = deps.findFileWithRequest || findFileWithRequest;
  const readBytes = deps.readStoredFileBytes || readStoredFileBytes;
  const hasActiveTask = deps.officeHasActiveTaskOnRequest || officeHasActiveTaskOnRequest;
  const logView = deps.logReceiptView || logReceiptView;

  const fileRow = await findFile(fileId);
  if (!fileRow || fileRow.deleted_at) throw Errors.notFound();

  if (fileRow.purpose === 'USER_PHOTO') {
    const allowed = await canViewUserPhoto(fileRow, auth, deps);
    if (!allowed) throw Errors.notFound();
    const bytes = await readBytes(fileRow);
    return {
      bytes,
      mimeType: fileRow.mime_type,
      originalName: fileRow.original_name,
      purpose: fileRow.purpose,
    };
  }

  // Non-photo request files: strictly Student owner or assigned Office Officer only.
  // System Admin and College Admin never access private student payment evidence or request uploads here.
  const isOwnerStudent =
    auth.roleCodes.includes(ROLE_CODE.STUDENT) &&
    Number(fileRow.student_id) === Number(auth.userId);

  let isAuthorizedOfficer = false;
  if (!isOwnerStudent) {
    const officeIds = (auth.assignments || [])
      .map((a) => a.office_id)
      .filter((id) => id !== null && id !== undefined)
      .map(Number);
    isAuthorizedOfficer = await hasActiveTask(officeIds, fileRow.request_id);
  }

  if (!isOwnerStudent && !isAuthorizedOfficer) {
    throw Errors.notFound();
  }

  if (isAuthorizedOfficer && fileRow.purpose === 'PAYMENT_EVIDENCE' && fileRow.request_id) {
    const item = auth.roleCodes.includes(ROLE_CODE.CAMPUS_POLICE_OFFICER)
      ? 'POLICE_RECEIPT'
      : 'PAYMENT_RECEIPT';
    await logView({
      viewerId: auth.userId,
      requestId: fileRow.request_id,
      studentId: fileRow.student_id,
      item,
      fileId: fileRow.file_id,
    });
  }

  const bytes = await readBytes(fileRow);
  return {
    bytes,
    mimeType: fileRow.mime_type,
    originalName: fileRow.original_name,
    purpose: fileRow.purpose,
  };
}
