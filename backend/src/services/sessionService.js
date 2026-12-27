import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import { ROLE_CODE, ROLE_PRIORITY, homePathForRole } from '../config/constants.js';
import { configService } from './configService.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';
import { addMinutes, toIsoDate } from '../utils/dates.js';

const RECOGNIZED_ROLES = new Set(Object.values(ROLE_CODE));

/**
 * Shared write-time guard mirroring `validateResolvedRoleIntegrity` at sign-in:
 * Prevents creating a Student + Staff hybrid account that would permanently lock the user out.
 */
export function assertNoStudentStaffConflict(
  existingRoleCodes = [],
  newRoleCode,
  { hasStudentProfile = false } = {}
) {
  const existing = new Set(existingRoleCodes);
  if (newRoleCode !== ROLE_CODE.STUDENT) {
    if (existing.has(ROLE_CODE.STUDENT) || hasStudentProfile) {
      throw Errors.conflict(
        ERROR_CODES.ROLE_CONFLICT,
        'An existing Student account cannot also be assigned a staff or administrator role. Use User Management to change the account role instead.'
      );
    }
  } else {
    const hasStaff = [...existing].some((code) => code !== ROLE_CODE.STUDENT);
    if (hasStaff) {
      throw Errors.conflict(
        ERROR_CODES.ROLE_CONFLICT,
        'An existing staff or administrator account cannot also be assigned the Student role.'
      );
    }
  }
}

/**
 * Validates that an authenticated user's resolved role assignments are
 * recognised, mutually consistent (a student cannot also hold a staff role),
 * and backed by the required data for that role.
 * Throws a 403 AppError with an actionable message if invalid or incomplete.
 */
export function validateResolvedRoleIntegrity(record) {
  const assignments = Array.isArray(record?.assignments) ? record.assignments : [];
  if (assignments.length === 0) {
    throw Errors.forbidden(
      ERROR_CODES.NO_ROLE,
      'No active role is assigned to this account. Contact the System Administrator to assign your role.'
    );
  }

  for (const a of assignments) {
    if (!a?.role_code || !RECOGNIZED_ROLES.has(a.role_code)) {
      throw Errors.forbidden(
        ERROR_CODES.ROLE_INVALID,
        'Your account has an unrecognised role assignment. Contact the System Administrator to restore your access.'
      );
    }
  }

  const roleCodes = [...new Set(assignments.map((a) => a.role_code))];
  const hasStudent = roleCodes.includes(ROLE_CODE.STUDENT);
  const hasStaff = roleCodes.some((code) => code !== ROLE_CODE.STUDENT);
  if (hasStudent && hasStaff) {
    throw Errors.forbidden(
      ERROR_CODES.ROLE_CONFLICT,
      'An account cannot hold both a Student role and a staff role at the same time. Contact the System Administrator to resolve your role assignment.'
    );
  }

  const primary = pickPrimaryAssignment(assignments);
  if (!primary) {
    throw Errors.forbidden(
      ERROR_CODES.NO_ROLE,
      'No active role is assigned to this account. Contact the System Administrator to assign your role.'
    );
  }

  if (primary.role_code === ROLE_CODE.STUDENT) {
    const st = record?.student;
    const hasStudentNumber = Boolean(st?.student_number && String(st.student_number).trim());
    const hasCollege = Boolean(st?.college_id);
    const hasProgram = st && 'program_id' in st ? Boolean(st.program_id) : true;
    if (!st || !hasStudentNumber || !hasCollege || !hasProgram) {
      throw Errors.forbidden(
        ERROR_CODES.ROLE_INCOMPLETE,
        'Your Student account is missing required academic details (Student ID, college, or program). Contact the System Administrator to complete your profile.'
      );
    }
  } else if (primary.role_code === ROLE_CODE.COLLEGE_ADMIN) {
    if (!primary.college_id) {
      throw Errors.forbidden(
        ERROR_CODES.ROLE_INCOMPLETE,
        'Your College Administrator account is not linked to an assigned college. Contact the System Administrator to complete your assignment.'
      );
    }
  } else if (primary.role_code !== ROLE_CODE.SYSTEM_ADMIN) {
    if (!primary.office_id) {
      throw Errors.forbidden(
        ERROR_CODES.ROLE_INCOMPLETE,
        'Your officer account is not linked to an active clearing office. Contact the System Administrator or College Administrator to update your assignment.'
      );
    }
    if (
      primary.office_status !== undefined &&
      primary.office_status !== null &&
      primary.office_status !== 'ACTIVE'
    ) {
      throw Errors.forbidden(
        ERROR_CODES.ROLE_INCOMPLETE,
        'Your assigned clearing office is currently inactive. Contact the System Administrator or College Administrator for reassignment.'
      );
    }
  }

  return primary;
}

export function pickPrimaryAssignment(assignments) {
  if (!assignments.length) return null;
  const sorted = [...assignments].sort((a, b) => {
    const ai = ROLE_PRIORITY.indexOf(a.role_code);
    const bi = ROLE_PRIORITY.indexOf(b.role_code);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });
  return sorted[0];
}

/**
 * Resolves the active role/office assignment for a request when the client supplies
 * an `X-Acting-Assignment` header. Always validates server-side against the user's own
 * active assignments (never trusts unowned or inactive assignment IDs).
 */
export function resolveActingAssignment(
  assignments = [],
  requestedAssignmentId = null,
  { allowFallback = false } = {}
) {
  const defaultPrimary = pickPrimaryAssignment(assignments);
  if (
    requestedAssignmentId === null ||
    requestedAssignmentId === undefined ||
    String(requestedAssignmentId).trim() === ''
  ) {
    return defaultPrimary;
  }

  const parsedId = Number(requestedAssignmentId);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    if (allowFallback) return defaultPrimary;
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Invalid active office assignment header.'
    );
  }

  const matched = assignments.find((a) => Number(a.assignment_id) === parsedId);
  if (!matched) {
    if (allowFallback) return defaultPrimary;
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'The selected office assignment is not active on your account. Please refresh or switch offices.'
    );
  }

  if (
    matched.office_id &&
    matched.office_status !== undefined &&
    matched.office_status !== null &&
    matched.office_status !== 'ACTIVE'
  ) {
    throw Errors.forbidden(
      ERROR_CODES.ROLE_INCOMPLETE,
      'Your selected clearing office is currently inactive. Contact your administrator.'
    );
  }

  return matched;
}

export function buildHeaderChip(primary, college, resolvedRoleTitle, resolvedOfficeTitle) {
  if (!primary) return '';
  const roleLabel = resolvedRoleTitle || primary.default_title;
  const officeLabel = resolvedOfficeTitle || primary.office_title;
  if (officeLabel && college) {
    return `${college.name} · ${officeLabel}`;
  }
  if (officeLabel) {
    return `Addis Ababa University · ${officeLabel}`;
  }
  if (college) {
    return `${college.name} · ${roleLabel}`;
  }
  return `Addis Ababa University · ${roleLabel}`;
}

export async function getInactivityMinutes(db = undefined) {
  try {
    const val = await configService.get('session.inactivity_minutes', db ? { db } : {});
    return Number(val) || 30;
  } catch {
    return 30;
  }
}

export function signSessionToken({ userId, roleCode }, { env = getEnv(), inactivityMinutes = 30 } = {}) {
  const expiresAt = addMinutes(new Date(), inactivityMinutes);
  const token = jwt.sign(
    {
      sub: String(userId),
      roleCode,
    },
    env.SESSION_JWT_SECRET,
    { expiresIn: `${inactivityMinutes}m` }
  );
  return {
    token,
    maxAgeMs: inactivityMinutes * 60 * 1000,
    expiresAt,
  };
}

export function verifySessionToken(token, { env = getEnv() } = {}) {
  if (!token) {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Sign in required.');
  }
  try {
    const decoded = jwt.verify(token, env.SESSION_JWT_SECRET);
    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Invalid session.');
    }
    return {
      userId,
      roleCode: decoded.roleCode,
      iat: typeof decoded.iat === 'number' ? decoded.iat : null,
      exp: decoded.exp,
    };
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      throw Errors.unauthenticated(
        ERROR_CODES.SESSION_EXPIRED,
        'Your session ended after inactivity. Please sign in again.'
      );
    }
    if (err?.code) throw err;
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Invalid session.');
  }
}

export function cookieOptions({ env = getEnv(), maxAgeMs }) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: maxAgeMs,
    path: '/',
  };
}

export function buildSessionUser({
  user,
  assignments,
  student,
  unreadNotifications,
  expiresAt,
  roleTitles = new Map(),
  effectivePermissions = [],
  actingAssignment = null,
}) {
  const primary = actingAssignment || pickPrimaryAssignment(assignments);
  if (!primary) {
    throw Errors.forbidden(ERROR_CODES.NO_ROLE, 'No role is assigned to this account.');
  }

  const college = primary.college_id
    ? {
        collegeId: Number(primary.college_id),
        code: primary.college_code,
        name: primary.college_name,
        campus: primary.college_campus,
      }
    : student
      ? {
          collegeId: Number(student.college_id),
          code: student.college_code,
          name: student.college_name,
          campus: student.college_campus,
        }
      : null;

  const primaryRoleTitle = roleTitles.get(primary.role_code) || primary.default_title;

  return {
    userId: Number(user.user_id),
    fullName: user.full_name,
    email: user.university_email,
    language: user.language,
    photoUrl: user.photo_file_id ? `/api/v1/files/${user.photo_file_id}` : null,
    primaryRoleCode: primary.role_code,
    actingRoleCode: primary.role_code,
    actingAssignmentId: primary.assignment_id ? Number(primary.assignment_id) : null,
    effectivePermissions: Array.isArray(effectivePermissions) ? [...effectivePermissions] : [],
    homePath: homePathForRole(primary.role_code),
    headerChip: buildHeaderChip(primary, college, primaryRoleTitle, primary.office_title),
    assignments: assignments.map((a) => ({
      assignmentId: Number(a.assignment_id),
      roleCode: a.role_code,
      roleTitle: roleTitles.get(a.role_code) || a.default_title,
      scopeType: a.scope_type,
      collegeId: a.college_id ? Number(a.college_id) : null,
      collegeCode: a.college_code ?? null,
      officeId: a.office_id ? Number(a.office_id) : null,
      officeTitle: a.office_title ?? null,
      validFrom: a.valid_from instanceof Date ? toIsoDate(a.valid_from) : String(a.valid_from),
      validUntil: a.valid_until
        ? a.valid_until instanceof Date
          ? toIsoDate(a.valid_until)
          : String(a.valid_until)
        : null,
      status: a.status,
    })),
    college,
    office: primary.office_id
      ? {
          officeId: Number(primary.office_id),
          title: primary.office_title,
          officeTypeCode: primary.office_type_code ?? null,
          scopeType: primary.office_scope_type ?? null,
        }
      : null,
    student: student
      ? {
          studentNumber: student.student_number,
          level: student.level,
          modality: student.modality,
          isForeign: Boolean(student.is_foreign),
          sponsorshipStatus: student.sponsorship_status,
          academicStatus: student.academic_status,
        }
      : null,
    unreadNotifications: Number(unreadNotifications ?? 0),
    sessionExpiresAt: expiresAt.toISOString(),
  };
}
