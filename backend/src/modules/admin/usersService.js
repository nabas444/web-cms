import {
  MODALITY,
  OFFICE_ROLES,
  ROLE_CODE,
  SPONSORSHIP_STATUS,
  STUDY_LEVEL,
} from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { withTransaction } from '../../db/tx.js';
import { safeWriteAudit, writeAudit } from '../../services/auditService.js';
import { revokeAllUserSessions } from '../../services/userSessionService.js';
import { sendEmail } from '../../services/emailAdapter.js';
import {
  deliverTrackedEmail,
  EMAIL_DELIVERY_STATUS,
  getEmailQuotaStatus,
  reconstructEmailFromLogRow,
} from '../../services/emailDeliveryService.js';
import {
  buildAccountReactivatedEmail,
  buildWelcomeInviteEmail,
} from '../../services/welcomeEmailTemplates.js';
import { assertNoAdminRegistrarConflict } from '../college/service.js';
import {
  findAcademicReferenceClassifications,
  findDepartmentsFiltered,
  findProgramsFiltered,
  findSchoolsByCollege,
} from '../lookups/repo.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { relativeDate, toMysqlDatetime } from '../../utils/dates.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

const AAU_EMAIL_RE = /^[^@\s]+@aau\.edu\.et$/i;

export function normalizeAauEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!AAU_EMAIL_RE.test(email)) {
    throw Errors.validation('Only @aau.edu.et institutional email addresses are allowed.', [
      { field: 'email', message: 'Must be an @aau.edu.et email address.' },
    ]);
  }
  return email;
}

export function classifyRoleGroup(roleCode) {
  if (roleCode === ROLE_CODE.SYSTEM_ADMIN) return 'SYSTEM_ADMIN';
  if (roleCode === ROLE_CODE.COLLEGE_ADMIN) return 'COLLEGE_ADMIN';
  if (roleCode === ROLE_CODE.STUDENT) return 'STUDENT';
  if (OFFICE_ROLES.includes(roleCode)) return 'OFFICER';
  return 'OFFICER';
}

export function assertNotSelfTarget(actorId, targetUserId, actionLabel = 'modify') {
  if (Number(actorId) === Number(targetUserId)) {
    throw Errors.conflict(
      ERROR_CODES.SELF_ACTION_NOT_ALLOWED,
      `You cannot ${actionLabel} your own account.`
    );
  }
}

/**
 * Ensures at least one ACTIVE System Admin remains after removing/suspending/demoting targetIds.
 */
export async function assertNotLastActiveSystemAdmin(conn, targetUserIds = []) {
  const uniqueTargets = [...new Set(targetUserIds.map(Number).filter((n) => n > 0))];
  if (uniqueTargets.length === 0) return;

  const [activeAdmins] = await conn.query(
    `SELECT DISTINCT u.user_id
       FROM user_account u
       JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
       JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
      WHERE u.status = 'ACTIVE'`
  );
  const activeAdminIds = activeAdmins.map((r) => Number(r.user_id));
  const affectedAdmins = activeAdminIds.filter((id) => uniqueTargets.includes(id));
  if (affectedAdmins.length > 0 && activeAdminIds.length - affectedAdmins.length < 1) {
    throw Errors.conflict(
      ERROR_CODES.LAST_ADMIN_PROTECTED,
      'The last active System Administrator cannot be suspended, deactivated, or demoted.'
    );
  }
}

export { buildWelcomeInviteEmail };

async function sendWelcomeInviteEmail(
  { userId = null, to, fullName, roleLabel },
  {
    actorId = null,
    actorRoleCode = null,
    db = getPool(),
    env = getEnv(),
    sendEmailFn = sendEmail,
    safeWriteAuditFn = safeWriteAudit,
  } = {}
) {
  const payload = buildWelcomeInviteEmail({
    fullName,
    roleLabel,
    appBaseUrl: env.APP_BASE_URL,
  });
  return deliverTrackedEmail(
    {
      userId,
      emailType: 'USER_INVITE',
      to,
      subject: payload.subject,
      text: payload.text,
      actorId,
      actorRoleCode,
    },
    { db, env, sendEmailFn, safeWriteAuditFn }
  );
}

export async function sendAccountReactivatedEmail(
  { userId = null, to, fullName, roleLabel = null },
  {
    actorId = null,
    actorRoleCode = null,
    db = null,
    sendEmailFn = sendEmail,
    safeWriteAuditFn = safeWriteAudit,
    env = getEnv(),
    extraAuditDetail = {},
  } = {}
) {
  const payload = buildAccountReactivatedEmail({
    fullName,
    roleLabel,
    appBaseUrl: env.APP_BASE_URL,
  });
  const delivery = await deliverTrackedEmail(
    {
      userId,
      emailType: 'ACCOUNT_REACTIVATED',
      to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      actorId,
      actorRoleCode,
      extraAuditDetail,
    },
    {
      db,
      env,
      sendEmailFn,
      safeWriteAuditFn,
      skipDeliverabilityCheck: !db,
    }
  );
  if (!delivery.delivered && !delivery.skipped) {
    logger.warn('Account reactivation email delivery failed', {
      code: delivery.errorCode || null,
    });
  }
  return {
    ...delivery,
    subject: payload.subject,
  };
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const USER_LIST_BASE_FROM = `
  FROM user_account u
  LEFT JOIN student_profile sp ON sp.user_id = u.user_id
  LEFT JOIN college sc ON sc.college_id = sp.college_id
  LEFT JOIN department sd ON sd.department_id = sp.department_id
  LEFT JOIN program prog ON prog.program_id = sp.program_id
  LEFT JOIN (
    SELECT ra1.user_id, ra1.role_id, ra1.college_id, ra1.office_id, ra1.scope_type,
           r1.role_code, r1.default_title,
           c1.code AS ra_college_code, c1.name_en AS ra_college_name, c1.campus AS ra_campus,
           o1.title_en AS ra_office_title
      FROM role_assignment ra1
      JOIN role r1 ON r1.role_id = ra1.role_id
      LEFT JOIN college c1 ON c1.college_id = ra1.college_id
      LEFT JOIN office o1 ON o1.office_id = ra1.office_id
     WHERE ra1.assignment_id = (
       SELECT ra2.assignment_id
         FROM role_assignment ra2
         JOIN role r2 ON r2.role_id = ra2.role_id
        WHERE ra2.user_id = ra1.user_id
        ORDER BY (ra2.status = 'ACTIVE') DESC,
                 FIELD(r2.role_code, 'ROLE_SYSTEM_ADMIN', 'ROLE_COLLEGE_ADMIN', 'ROLE_STUDENT') DESC,
                 ra2.assignment_id DESC
        LIMIT 1
     )
  ) pa ON pa.user_id = u.user_id
`;

function buildUserWhere(query = {}) {
  const where = ['1=1'];
  const params = [];

  if (query.scope === 'staff') {
    where.push(
      "EXISTS (SELECT 1 FROM role_assignment ra_s JOIN role r_s ON r_s.role_id = ra_s.role_id WHERE ra_s.user_id = u.user_id AND ra_s.status = 'ACTIVE' AND r_s.role_code <> 'ROLE_STUDENT')"
    );
  }
  if (query.q) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(u.full_name LIKE ? OR u.university_email LIKE ? OR sp.student_number LIKE ? OR CAST(u.user_id AS CHAR) LIKE ?)');
    params.push(q, q, q, q);
  }
  if (query.status && query.status !== 'ALL') {
    where.push('u.status = ?');
    params.push(String(query.status).toUpperCase());
  }
  if (query.collegeId && query.collegeId !== 'ALL') {
    const cid = Number(query.collegeId);
    if (Number.isInteger(cid) && cid > 0) {
      where.push('COALESCE(sp.college_id, pa.college_id) = ?');
      params.push(cid);
    }
  }
  if (query.campus && query.campus !== 'ALL') {
    where.push('COALESCE(sc.campus, pa.ra_campus) = ?');
    params.push(String(query.campus).trim());
  }
  if (query.role && query.role !== 'ALL') {
    const r = String(query.role).toUpperCase();
    if (r === 'STUDENT' || r === ROLE_CODE.STUDENT) {
      where.push("(pa.role_code = 'ROLE_STUDENT' OR sp.user_id IS NOT NULL)");
    } else if (r === 'SYSTEM_ADMIN' || r === ROLE_CODE.SYSTEM_ADMIN) {
      where.push("pa.role_code = 'ROLE_SYSTEM_ADMIN'");
    } else if (r === 'COLLEGE_ADMIN' || r === ROLE_CODE.COLLEGE_ADMIN) {
      where.push("pa.role_code = 'ROLE_COLLEGE_ADMIN'");
    } else if (r === 'OFFICER') {
      where.push(`pa.role_code IN (${OFFICE_ROLES.map(() => '?').join(',')})`);
      params.push(...OFFICE_ROLES);
    } else if (r.startsWith('ROLE_')) {
      where.push('pa.role_code = ?');
      params.push(r);
    }
  }

  return { whereSql: where.join(' AND '), params };
}

function mapUserRow(r) {
  const roleCode = r.primary_role_code || (r.student_number ? ROLE_CODE.STUDENT : null);
  const roleGroup = roleCode ? classifyRoleGroup(roleCode) : 'OFFICER';
  return {
    userId: Number(r.user_id),
    fullName: r.full_name,
    email: r.university_email,
    phone: r.phone ?? null,
    photoUrl: r.photo_file_id ? `/api/v1/files/${r.photo_file_id}` : null,
    status: r.status,
    roleGroup,
    primaryRoleCode: roleCode,
    primaryRoleTitle: r.primary_role_title || (roleGroup === 'STUDENT' ? 'Student' : 'Unassigned'),
    roles: r.primary_role_title || (roleGroup === 'STUDENT' ? 'Student' : 'No active role'),
    studentNumber: r.student_number ?? null,
    collegeId: r.resolved_college_id ? Number(r.resolved_college_id) : null,
    collegeCode: r.resolved_college_code ?? null,
    collegeName: r.resolved_college_name ?? null,
    campus: r.resolved_campus ?? (roleGroup === 'SYSTEM_ADMIN' ? 'All Campuses' : null),
    officeId: r.office_id ? Number(r.office_id) : null,
    officeTitle: r.office_title ?? null,
    departmentName: r.department_name ?? null,
    programName: r.program_name ?? null,
    level: r.level ?? null,
    modality: r.modality ?? null,
    yearClass: r.year_class ? Number(r.year_class) : null,
    sponsorshipStatus: r.sponsorship_status ?? null,
    academicStatus: r.academic_status ?? null,
    emailDeliveryStatus: r.email_delivery_status || EMAIL_DELIVERY_STATUS.DELIVERABLE,
    emailDeliveryNote: r.email_delivery_note ?? null,
    emailDeliveryUpdatedAt: r.email_delivery_updated_at
      ? new Date(r.email_delivery_updated_at).toISOString()
      : null,
    lastSignInAt: r.last_sign_in_at ? new Date(r.last_sign_in_at).toISOString() : null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  };
}

const SORT_MAP = {
  fullName: 'u.full_name',
  email: 'u.university_email',
  status: 'u.status',
  lastSignInAt: 'u.last_sign_in_at',
  createdAt: 'u.created_at',
};

export async function listAllUsers(query = {}) {
  const db = getPool();
  const { page, pageSize, offset } = parsePagination(query);
  const { whereSql, params } = buildUserWhere(query);
  const sortCol = SORT_MAP[query.sortBy] || 'u.full_name';
  const sortDir = String(query.sortDir || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total ${USER_LIST_BASE_FROM} WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT u.user_id, u.university_email, u.full_name, u.phone, u.photo_file_id, u.status,
            u.email_delivery_status, u.email_delivery_note, u.email_delivery_updated_at,
            u.last_sign_in_at, u.created_at,
            sp.student_number, sp.level, sp.modality, sp.year_class, sp.sponsorship_status, sp.academic_status,
            sd.name_en AS department_name, prog.name_en AS program_name,
            pa.role_code AS primary_role_code, pa.default_title AS primary_role_title,
            pa.office_id, pa.ra_office_title AS office_title,
            COALESCE(sp.college_id, pa.college_id) AS resolved_college_id,
            COALESCE(sc.code, pa.ra_college_code) AS resolved_college_code,
            COALESCE(sc.name_en, pa.ra_college_name) AS resolved_college_name,
            COALESCE(sc.campus, pa.ra_campus) AS resolved_campus
       ${USER_LIST_BASE_FROM}
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, u.user_id ASC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  // Platform-wide user KPIs & role breakdown (real DB counts only)
  const [[statusAgg]] = await db.query(
    `SELECT
       COUNT(*) AS total,
       SUM(status = 'ACTIVE') AS active_cnt,
       SUM(status = 'INVITED') AS invited_cnt,
       SUM(status = 'SUSPENDED') AS suspended_cnt,
       SUM(status = 'INACTIVE') AS inactive_cnt,
       SUM(status = 'REMOVED') AS removed_cnt
      FROM user_account`
  );

  const [roleRows] = await db.query(
    `SELECT pa.role_code, sp.user_id AS sp_uid
       ${USER_LIST_BASE_FROM}`
  );
  const counts = { STUDENT: 0, OFFICER: 0, COLLEGE_ADMIN: 0, SYSTEM_ADMIN: 0 };
  for (const r of roleRows) {
    const grp = classifyRoleGroup(r.role_code || (r.sp_uid ? ROLE_CODE.STUDENT : ''));
    counts[grp] = (counts[grp] || 0) + 1;
  }

  return {
    ...paginatedResult({
      page,
      pageSize,
      total: Number(total),
      items: rows.map(mapUserRow),
    }),
    summary: {
      total: Number(statusAgg?.total ?? 0),
      active: Number(statusAgg?.active_cnt ?? 0),
      pendingInvite: Number(statusAgg?.invited_cnt ?? 0),
      suspended: Number(statusAgg?.suspended_cnt ?? 0),
      deactivated: Number(statusAgg?.inactive_cnt ?? 0),
      removed: Number(statusAgg?.removed_cnt ?? 0),
      roleBreakdown: [
        { key: 'STUDENT', name: 'Students', value: counts.STUDENT },
        { key: 'OFFICER', name: 'Officers', value: counts.OFFICER },
        { key: 'COLLEGE_ADMIN', name: 'College Admins', value: counts.COLLEGE_ADMIN },
        { key: 'SYSTEM_ADMIN', name: 'System Admins', value: counts.SYSTEM_ADMIN },
      ],
    },
  };
}

export async function exportUsersCsv(auth, query = {}) {
  const db = getPool();
  const { whereSql, params } = buildUserWhere(query);
  const [rows] = await db.query(
    `SELECT u.user_id, u.university_email, u.full_name, u.phone, u.status, u.last_sign_in_at,
            sp.student_number,
            pa.role_code AS primary_role_code, pa.default_title AS primary_role_title,
            pa.ra_office_title AS office_title,
            COALESCE(sc.code, pa.ra_college_code) AS resolved_college_code,
            COALESCE(sc.name_en, pa.ra_college_name) AS resolved_college_name,
            COALESCE(sc.campus, pa.ra_campus) AS resolved_campus
       ${USER_LIST_BASE_FROM}
      WHERE ${whereSql}
      ORDER BY u.full_name ASC
      LIMIT 5000`,
    params
  );

  const mapped = rows.map(mapUserRow);
  const header = ['User ID', 'Full Name', 'Email', 'Role', 'Student ID', 'College', 'Office', 'Campus', 'Status', 'Last Active'];
  const lines = [
    header.map(csvCell).join(','),
    ...mapped.map((u) =>
      [
        u.userId,
        u.fullName,
        u.email,
        u.primaryRoleTitle,
        u.studentNumber || '',
        u.collegeCode || '',
        u.officeTitle || '',
        u.campus || '',
        u.status,
        u.lastSignInAt || '',
      ]
        .map(csvCell)
        .join(',')
    ),
  ];

  await writeAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    action: 'USERS_CSV_EXPORTED',
    entityType: 'USER_ACCOUNT',
    detail: {
      rowCount: mapped.length,
      filters: {
        q: query.q || null,
        role: query.role || 'ALL',
        collegeId: query.collegeId || 'ALL',
        campus: query.campus || 'ALL',
        status: query.status || 'ALL',
      },
    },
  });

  return lines.join('\r\n');
}

export async function getUserLookups() {
  const db = getPool();
  const [colleges] = await db.query(
    `SELECT college_id, code, name_en, campus, unit_type, verification_status
       FROM college
      WHERE status = 'ACTIVE'
      ORDER BY FIELD(unit_type, 'COLLEGE', 'SCHOOL', 'INSTITUTE'), code`
  );
  const [schools, departments, programs, classifications] = await Promise.all([
    findSchoolsByCollege(null, db),
    findDepartmentsFiltered({}, db),
    findProgramsFiltered({}, db),
    findAcademicReferenceClassifications(db),
  ]);
  const [[offices], [officeTypes]] = await Promise.all([
    db.query(
      `SELECT o.office_id, o.college_id, o.office_type_id, o.department_id, o.scope_type, o.title_en,
              ot.type_code AS office_type_code, ot.default_title_en AS office_type_title, ot.default_role_id,
              r.role_code AS default_role_code, r.default_title AS default_role_title,
              c.code AS college_code, c.name_en AS college_name, c.campus,
              d.name_en AS department_name
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
         LEFT JOIN college c ON c.college_id = o.college_id
         LEFT JOIN department d ON d.department_id = o.department_id
        WHERE o.status = 'ACTIVE'
        ORDER BY o.scope_type DESC, c.code, o.title_en`
    ),
    db.query(
      'SELECT office_type_id, type_code, default_title_en FROM office_type ORDER BY default_title_en'
    ),
  ]);
  const campuses = [...new Set(colleges.map((c) => c.campus).filter(Boolean))].sort();

  return {
    colleges: colleges.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
      campus: c.campus,
      unitType: c.unit_type || 'COLLEGE',
      verificationStatus: c.verification_status || 'OFFICIALLY_VERIFIED',
    })),
    campuses,
    schools: schools.map((s) => ({
      schoolUnitId: Number(s.schoolUnitId),
      collegeId: Number(s.collegeId),
      name: s.name,
      campus: s.campus ?? null,
    })),
    departments: departments.map((d) => ({
      departmentId: Number(d.departmentId),
      collegeId: Number(d.collegeId),
      schoolUnitId: d.schoolUnitId ? Number(d.schoolUnitId) : null,
      name: d.name,
      unitType: d.unitType || 'DEPARTMENT',
    })),
    programs,
    classifications,
    officeTypes: officeTypes.map((ot) => ({
      officeTypeId: Number(ot.office_type_id),
      typeCode: ot.type_code,
      defaultTitle: ot.default_title_en,
    })),
    offices: offices.map((o) => ({
      officeId: Number(o.office_id),
      collegeId: o.college_id ? Number(o.college_id) : null,
      collegeCode: o.college_code ?? null,
      collegeName: o.college_name ?? null,
      departmentId: o.department_id ? Number(o.department_id) : null,
      departmentName: o.department_name ?? null,
      campus: o.campus ?? 'All Campuses',
      scopeType: o.scope_type,
      title: o.title_en,
      officeTypeId: Number(o.office_type_id),
      officeTypeCode: o.office_type_code,
      officeTypeTitle: o.office_type_title,
      defaultRoleId: Number(o.default_role_id),
      defaultRoleCode: o.default_role_code,
      defaultRoleTitle: o.default_role_title,
    })),
  };
}

/**
 * Account detail for System Admin (/admin/users/:userId).
 * Strictly respects FR-017: returns account, role assignments, and audit events ONLY
 * — never returns individual student clearance request details.
 */
export async function getUserDetail(userId) {
  const db = getPool();
  const [[u]] = await db.query(
    `SELECT user_id, university_email, full_name, phone, photo_file_id, status,
            (google_subject IS NOT NULL) AS google_linked,
            language, notify_in_app, notify_email,
            email_delivery_status, email_delivery_note, email_delivery_updated_at,
            last_sign_in_at, deactivated_at, deactivated_reason,
            removed_at, removed_reason, created_at
       FROM user_account
      WHERE user_id = ?
      LIMIT 1`,
    [userId]
  );
  if (!u) throw Errors.notFound('User not found.');

  const [[sp]] = await db.query(
    `SELECT sp.*, c.code AS college_code, c.name_en AS college_name, c.campus,
            d.name_en AS department_name, p.name_en AS program_name
       FROM student_profile sp
       JOIN college c ON c.college_id = sp.college_id
       JOIN program p ON p.program_id = sp.program_id
       LEFT JOIN department d ON d.department_id = sp.department_id
      WHERE sp.user_id = ?
      LIMIT 1`,
    [userId]
  );

  const [assignments] = await db.query(
    `SELECT ra.assignment_id, ra.scope_type, ra.college_id, ra.office_id,
            ra.valid_from, ra.valid_until, ra.status, ra.created_at,
            r.role_id, r.role_code, r.default_title,
            c.code AS college_code, c.name_en AS college_name, c.campus,
            o.title_en AS office_title
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
       LEFT JOIN college c ON c.college_id = ra.college_id
       LEFT JOIN office o ON o.office_id = ra.office_id
      WHERE ra.user_id = ?
      ORDER BY (ra.status = 'ACTIVE') DESC, ra.assignment_id DESC`,
    [userId]
  );

  const [auditRows] = await db.query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.action, al.actor_role_code,
            al.detail, actor.full_name AS actor_name
       FROM audit_log al
       LEFT JOIN user_account actor ON actor.user_id = al.actor_id
      WHERE al.entity_type = 'USER_ACCOUNT' AND al.entity_id = ?
      ORDER BY al.occurred_at DESC
      LIMIT 50`,
    [userId]
  );

  let emailLogRows = [];
  try {
    const [logs] = await db.query(
      `SELECT email_log_id, user_id, notification_id, email_type, recipient_email, subject,
              status, provider_message_id, error_code, error_message, attempts, created_at, updated_at
         FROM email_delivery_log
        WHERE user_id = ?
        ORDER BY created_at DESC, email_log_id DESC
        LIMIT 20`,
      [userId]
    );
    emailLogRows = logs;
  } catch {
    emailLogRows = [];
  }

  const primary = assignments.find((a) => a.status === 'ACTIVE') || assignments[0] || null;
  const primaryRoleCode = primary?.role_code || (sp ? ROLE_CODE.STUDENT : null);
  const roleGroup = primaryRoleCode ? classifyRoleGroup(primaryRoleCode) : 'OFFICER';

  return {
    userId: Number(u.user_id),
    fullName: u.full_name,
    email: u.university_email,
    phone: u.phone ?? null,
    photoUrl: u.photo_file_id ? `/api/v1/files/${u.photo_file_id}` : null,
    status: u.status,
    emailDeliveryStatus: u.email_delivery_status || EMAIL_DELIVERY_STATUS.DELIVERABLE,
    emailDeliveryNote: u.email_delivery_note ?? null,
    emailDeliveryUpdatedAt: u.email_delivery_updated_at
      ? new Date(u.email_delivery_updated_at).toISOString()
      : null,
    googleLinked: Boolean(u.google_linked),
    roleGroup,
    primaryRoleCode,
    primaryRoleTitle: primary?.default_title || (sp ? 'Student' : 'Unassigned'),
    collegeId: sp ? Number(sp.college_id) : primary?.college_id ? Number(primary.college_id) : null,
    collegeCode: sp?.college_code ?? primary?.college_code ?? null,
    collegeName: sp?.college_name ?? primary?.college_name ?? null,
    campus: sp?.campus ?? primary?.campus ?? (roleGroup === 'SYSTEM_ADMIN' ? 'All Campuses' : null),
    officeId: primary?.office_id ? Number(primary.office_id) : null,
    officeTitle: primary?.office_title ?? null,
    lastSignInAt: u.last_sign_in_at ? new Date(u.last_sign_in_at).toISOString() : null,
    deactivatedAt: u.deactivated_at ? new Date(u.deactivated_at).toISOString() : null,
    deactivatedReason: u.deactivated_reason ?? null,
    removedAt: u.removed_at ? new Date(u.removed_at).toISOString() : null,
    removedReason: u.removed_reason ?? null,
    createdAt: new Date(u.created_at).toISOString(),
    studentProfile: sp
      ? {
          studentNumber: sp.student_number,
          collegeId: Number(sp.college_id),
          collegeCode: sp.college_code,
          collegeName: sp.college_name,
          campus: sp.campus,
          schoolUnitId: sp.school_unit_id ? Number(sp.school_unit_id) : null,
          departmentId: sp.department_id ? Number(sp.department_id) : null,
          departmentName: sp.department_name ?? null,
          programId: Number(sp.program_id),
          programName: sp.program_name,
          level: sp.level,
          qualificationCode: sp.qualification_code ?? null,
          modality: sp.modality,
          deliveryModalityCode: sp.delivery_modality_code ?? null,
          scheduleCode: sp.schedule_code ?? null,
          termCategoryCode: sp.term_category_code ?? null,
          studentPopulationCode: sp.student_population_code ?? null,
          admissionPathwayCode: sp.admission_pathway_code ?? null,
          programArrangementCode: sp.program_arrangement_code ?? null,
          yearClass: sp.year_class ? Number(sp.year_class) : null,
          sponsorshipStatus: sp.sponsorship_status,
          academicStatus: sp.academic_status,
        }
      : null,
    assignments: assignments.map((a) => ({
      assignmentId: Number(a.assignment_id),
      roleId: Number(a.role_id),
      roleCode: a.role_code,
      roleTitle: a.default_title,
      scopeType: a.scope_type,
      collegeId: a.college_id ? Number(a.college_id) : null,
      collegeCode: a.college_code ?? null,
      collegeName: a.college_name ?? null,
      officeId: a.office_id ? Number(a.office_id) : null,
      officeTitle: a.office_title ?? null,
      validFrom: a.valid_from ? String(a.valid_from).slice(0, 10) : null,
      validUntil: a.valid_until ? String(a.valid_until).slice(0, 10) : null,
      status: a.status,
      createdAt: a.created_at ? new Date(a.created_at).toISOString() : null,
    })),
    activity: auditRows.map((al) => {
      let detail = null;
      if (al.detail) {
        try {
          detail = typeof al.detail === 'string' ? JSON.parse(al.detail) : al.detail;
        } catch {
          detail = null;
        }
      }
      return {
        auditId: Number(al.audit_id),
        auditRef: al.audit_ref,
        occurredAt: new Date(al.occurred_at).toISOString(),
        action: al.action,
        actorName: al.actor_name || 'System',
        actorRoleCode: al.actor_role_code ?? null,
        reason: detail?.reason ?? null,
      };
    }),
    emailLogs: emailLogRows.map(mapEmailLogRow),
    emailQuota: await getEmailQuotaStatus({ db }),
  };
}

export async function createUser(auth, body) {
  const email = normalizeAauEmail(body.email);
  const fullName = body.fullName.trim();
  const phone = body.phone?.trim() || null;
  const roleGroup = body.roleGroup;
  const initialStatus = body.sendInvite === false ? 'ACTIVE' : 'INVITED';

  const created = await withTransaction(async (conn) => {
    const [[dupEmail]] = await conn.query(
      'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
      [email]
    );
    if (dupEmail) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `An account with email "${email}" already exists.`,
        [{ field: 'email', message: 'Email already registered.' }]
      );
    }

    let roleLabel = roleGroup;
    let auditCollegeId = null;

    if (roleGroup === 'STUDENT') {
      const studentNumber = String(body.studentNumber || '').trim();
      if (!studentNumber) {
        throw Errors.validation('Student ID is required.', [
          { field: 'studentNumber', message: 'Required for Student accounts.' },
        ]);
      }
      const [[dupSn]] = await conn.query(
        'SELECT user_id FROM student_profile WHERE student_number = ? LIMIT 1',
        [studentNumber]
      );
      if (dupSn) {
        throw Errors.conflict(
          ERROR_CODES.DUPLICATE_CODE,
          `Student ID "${studentNumber}" is already assigned.`,
          [{ field: 'studentNumber', message: 'Duplicate Student ID.' }]
        );
      }

      const [[col]] = await conn.query(
        'SELECT college_id, status FROM college WHERE college_id = ? LIMIT 1',
        [body.collegeId]
      );
      if (!col || col.status !== 'ACTIVE') {
        throw Errors.validation('Select an active college or academic unit.', [
          { field: 'collegeId', message: 'Selected college must be active.' },
        ]);
      }

      const [[prog]] = await conn.query(
        'SELECT program_id, college_id, school_unit_id, department_id, level, qualification_code, modality, status FROM program WHERE program_id = ? LIMIT 1',
        [body.programId]
      );
      if (!prog || prog.status !== 'ACTIVE' || Number(prog.college_id) !== Number(body.collegeId)) {
        throw Errors.validation('Select an active program belonging to the chosen college.', [
          { field: 'programId', message: 'Program must be active and match the selected college.' },
        ]);
      }

      if (body.level && body.level !== prog.level) {
        throw Errors.validation('Selected study level does not match the chosen academic program.', [
          { field: 'level', message: `Selected program is ${prog.level.toLowerCase()}.` },
        ]);
      }

      let resolvedDeptId = prog.department_id ? Number(prog.department_id) : null;
      let deptSchoolUnitId = null;
      if (body.departmentId) {
        const [[dept]] = await conn.query(
          'SELECT department_id, school_unit_id, status FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
          [body.departmentId, body.collegeId]
        );
        if (!dept || dept.status !== 'ACTIVE') {
          throw Errors.validation('Select an active department belonging to the chosen college.', [
            { field: 'departmentId', message: 'Department does not belong to the selected college.' },
          ]);
        }
        if (prog.department_id && Number(prog.department_id) !== Number(body.departmentId)) {
          throw Errors.validation('Selected program belongs to a different department.', [
            { field: 'departmentId', message: 'Department does not match the selected program.' },
          ]);
        }
        resolvedDeptId = Number(dept.department_id);
        deptSchoolUnitId = dept.school_unit_id ? Number(dept.school_unit_id) : null;
      } else if (resolvedDeptId) {
        const [[dept]] = await conn.query(
          'SELECT school_unit_id FROM department WHERE department_id = ? LIMIT 1',
          [resolvedDeptId]
        );
        deptSchoolUnitId = dept?.school_unit_id ? Number(dept.school_unit_id) : null;
      }

      let resolvedSchoolUnitId = body.schoolUnitId
        ? Number(body.schoolUnitId)
        : prog.school_unit_id
          ? Number(prog.school_unit_id)
          : deptSchoolUnitId;
      if (body.schoolUnitId) {
        const [[school]] = await conn.query(
          "SELECT unit_id FROM academic_unit WHERE unit_id = ? AND college_id = ? AND unit_type = 'SCHOOL' AND status = 'ACTIVE' LIMIT 1",
          [body.schoolUnitId, body.collegeId]
        );
        if (!school) {
          throw Errors.validation('Selected constituent school does not belong to the chosen college.', [
            { field: 'schoolUnitId', message: 'Constituent school must belong to the selected college.' },
          ]);
        }
        resolvedSchoolUnitId = Number(school.unit_id);
      }

      let resolvedLegacyModality = body.modality || prog.modality || MODALITY.REGULAR;
      if (body.deliveryModalityCode) {
        const [[refMod]] = await conn.query(
          'SELECT legacy_modality FROM ref_delivery_modality WHERE code = ? LIMIT 1',
          [body.deliveryModalityCode]
        );
        if (refMod?.legacy_modality) {
          resolvedLegacyModality = refMod.legacy_modality;
        }
      }

      const [ins] = await conn.query(
        'INSERT INTO user_account (university_email, full_name, phone, status, language) VALUES (?, ?, ?, ?, ?)',
        [email, fullName, phone, initialStatus, 'en']
      );
      const userId = Number(ins.insertId);
      const sponsorship = body.sponsorshipStatus || SPONSORSHIP_STATUS.GOVERNMENT_SPONSORED;
      const isInternational =
        sponsorship === SPONSORSHIP_STATUS.FOREIGN || body.studentPopulationCode === 'INTERNATIONAL';
      await conn.query(
        `INSERT INTO student_profile
           (user_id, student_number, college_id, school_unit_id, program_id, department_id,
            modality, delivery_modality_code, schedule_code, term_category_code,
            level, qualification_code, is_foreign, sponsorship_status,
            student_population_code, admission_pathway_code, program_arrangement_code,
            academic_status, year_class)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          studentNumber,
          Number(body.collegeId),
          resolvedSchoolUnitId ?? null,
          Number(prog.program_id),
          resolvedDeptId,
          resolvedLegacyModality,
          body.deliveryModalityCode || (resolvedLegacyModality === 'EVENING' ? 'EXTENSION' : 'REGULAR'),
          body.scheduleCode || (resolvedLegacyModality === 'EVENING' ? 'EVENING' : 'DAYTIME'),
          body.termCategoryCode || 'REGULAR_SEMESTER',
          body.level || prog.level || STUDY_LEVEL.UNDERGRADUATE,
          body.qualificationCode || prog.qualification_code || null,
          isInternational ? 1 : 0,
          sponsorship,
          body.studentPopulationCode || (isInternational ? 'INTERNATIONAL' : 'LOCAL_DOMESTIC'),
          body.admissionPathwayCode || 'STANDARD',
          body.programArrangementCode || 'SINGLE_MAJOR',
          body.academicStatus || 'ACTIVE',
          body.yearClass ? Number(body.yearClass) : null,
        ]
      );

      const [[studentRole]] = await conn.query(
        "SELECT role_id, default_title FROM role WHERE role_code = 'ROLE_STUDENT' LIMIT 1"
      );
      await conn.query(
        `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status, created_by)
         VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE', ?)`,
        [userId, studentRole.role_id, Number(body.collegeId), relativeDate(0), auth.userId]
      );
      roleLabel = studentRole.default_title;
      auditCollegeId = Number(body.collegeId);

      await writeAudit(
        {
          actorId: auth.userId,
          actorRoleCode: auth.primaryRoleCode,
          collegeId: auditCollegeId,
          action: 'USER_CREATED',
          entityType: 'USER_ACCOUNT',
          entityId: userId,
          detail: { email, fullName, roleGroup, studentNumber, status: initialStatus },
        },
        { db: conn }
      );
      return { userId, email, fullName, roleLabel, status: initialStatus };
    }

    if (roleGroup === 'OFFICER') {
      const [[office]] = await conn.query(
        `SELECT o.office_id, o.college_id, o.scope_type, o.title_en,
                ot.default_role_id, r.role_code, r.default_title
           FROM office o
           JOIN office_type ot ON ot.office_type_id = o.office_type_id
           JOIN role r ON r.role_id = ot.default_role_id
          WHERE o.office_id = ? AND o.status = 'ACTIVE'
          LIMIT 1`,
        [body.officeId]
      );
      if (!office) {
        throw Errors.validation('Select an active office for this officer.', [
          { field: 'officeId', message: 'Valid active office is required.' },
        ]);
      }

      const [ins] = await conn.query(
        'INSERT INTO user_account (university_email, full_name, phone, status, language) VALUES (?, ?, ?, ?, ?)',
        [email, fullName, phone, initialStatus, 'en']
      );
      const userId = Number(ins.insertId);
      const raScope = office.scope_type === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
      await conn.query(
        `INSERT INTO role_assignment
           (user_id, role_id, scope_type, college_id, office_id, valid_from, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [
          userId,
          office.default_role_id,
          raScope,
          raScope === 'CROSS_COLLEGE' ? null : office.college_id,
          office.office_id,
          relativeDate(0),
          auth.userId,
        ]
      );
      roleLabel = `${office.default_title} (${office.title_en})`;
      auditCollegeId = office.college_id ? Number(office.college_id) : null;

      await writeAudit(
        {
          actorId: auth.userId,
          actorRoleCode: auth.primaryRoleCode,
          collegeId: auditCollegeId,
          action: 'USER_CREATED',
          entityType: 'USER_ACCOUNT',
          entityId: userId,
          detail: { email, fullName, roleGroup, officeId: Number(office.office_id), status: initialStatus },
        },
        { db: conn }
      );
      return { userId, email, fullName, roleLabel, status: initialStatus };
    }

    if (roleGroup === 'COLLEGE_ADMIN') {
      const [[col]] = await conn.query(
        'SELECT college_id, code, status FROM college WHERE college_id = ? LIMIT 1',
        [body.collegeId]
      );
      if (!col || col.status !== 'ACTIVE') {
        throw Errors.validation('Select an active college.', [
          { field: 'collegeId', message: 'Active college is required.' },
        ]);
      }
      const [[existingAdmin]] = await conn.query(
        `SELECT ra.assignment_id
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
          LIMIT 1`,
        [col.college_id]
      );
      if (existingAdmin) {
        throw Errors.conflict(
          ERROR_CODES.ADMIN_ALREADY_EXISTS,
          `College ${col.code} already has an active College Administrator.`
        );
      }

      const [ins] = await conn.query(
        'INSERT INTO user_account (university_email, full_name, phone, status, language) VALUES (?, ?, ?, ?, ?)',
        [email, fullName, phone, initialStatus, 'en']
      );
      const userId = Number(ins.insertId);
      const [[roleRow]] = await conn.query(
        "SELECT role_id, default_title FROM role WHERE role_code = 'ROLE_COLLEGE_ADMIN' LIMIT 1"
      );
      await conn.query(
        `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status, created_by)
         VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE', ?)`,
        [userId, roleRow.role_id, col.college_id, relativeDate(0), auth.userId]
      );
      roleLabel = `${roleRow.default_title} (${col.code})`;
      auditCollegeId = Number(col.college_id);

      await writeAudit(
        {
          actorId: auth.userId,
          actorRoleCode: auth.primaryRoleCode,
          collegeId: auditCollegeId,
          action: 'USER_CREATED',
          entityType: 'USER_ACCOUNT',
          entityId: userId,
          detail: { email, fullName, roleGroup, collegeId: auditCollegeId, status: initialStatus },
        },
        { db: conn }
      );
      return { userId, email, fullName, roleLabel, status: initialStatus };
    }

    // SYSTEM_ADMIN
    const [ins] = await conn.query(
      'INSERT INTO user_account (university_email, full_name, phone, status, language) VALUES (?, ?, ?, ?, ?)',
      [email, fullName, phone, initialStatus, 'en']
    );
    const userId = Number(ins.insertId);
    const [[saRole]] = await conn.query(
      "SELECT role_id, default_title FROM role WHERE role_code = 'ROLE_SYSTEM_ADMIN' LIMIT 1"
    );
    await conn.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status, created_by)
       VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE', ?)`,
      [userId, saRole.role_id, relativeDate(0), auth.userId]
    );
    roleLabel = saRole.default_title;

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'USER_CREATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: { email, fullName, roleGroup, status: initialStatus },
      },
      { db: conn }
    );
    return { userId, email, fullName, roleLabel, status: initialStatus };
  });

  let inviteSent = false;
  let emailDelivery = null;
  if (body.sendInvite !== false) {
    emailDelivery = await sendWelcomeInviteEmail(
      {
        userId: created.userId,
        to: created.email,
        fullName: created.fullName,
        roleLabel: created.roleLabel,
      },
      { actorId: auth.userId, actorRoleCode: auth.primaryRoleCode }
    );
    inviteSent = Boolean(emailDelivery?.delivered);
  }

  return { ...created, inviteSent, emailDelivery };
}

export async function updateUser(auth, userId, body) {
  await withTransaction(async (conn) => {
    const [[beforeUser]] = await conn.query(
      'SELECT user_id, full_name, phone, status FROM user_account WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!beforeUser) throw Errors.notFound('User not found.');

    const nextName = body.fullName !== undefined ? body.fullName.trim() : beforeUser.full_name;
    const nextPhone = body.phone !== undefined ? (body.phone?.trim() || null) : beforeUser.phone;

    await conn.query('UPDATE user_account SET full_name = ?, phone = ? WHERE user_id = ?', [
      nextName,
      nextPhone,
      userId,
    ]);

    const [[beforeStudent]] = await conn.query(
      'SELECT * FROM student_profile WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (beforeStudent) {
      if (body.studentNumber && body.studentNumber.trim() !== beforeStudent.student_number) {
        const [[dup]] = await conn.query(
          'SELECT user_id FROM student_profile WHERE student_number = ? AND user_id <> ? LIMIT 1',
          [body.studentNumber.trim(), userId]
        );
        if (dup) {
          throw Errors.conflict(ERROR_CODES.DUPLICATE_CODE, 'Student ID already exists.', [
            { field: 'studentNumber', message: 'Duplicate Student ID.' },
          ]);
        }
      }
      const nextCollegeId = body.collegeId ? Number(body.collegeId) : Number(beforeStudent.college_id);
      const nextProgramId = body.programId ? Number(body.programId) : Number(beforeStudent.program_id);
      const nextDeptId =
        body.departmentId !== undefined
          ? body.departmentId
            ? Number(body.departmentId)
            : null
          : beforeStudent.department_id;
      const nextSponsorship = body.sponsorshipStatus || beforeStudent.sponsorship_status;
      const nextAcademic = body.academicStatus || beforeStudent.academic_status;
      const nextYear =
        body.yearClass !== undefined
          ? body.yearClass
            ? Number(body.yearClass)
            : null
          : beforeStudent.year_class;

      const nextSchoolUnitId =
        body.schoolUnitId !== undefined
          ? body.schoolUnitId
            ? Number(body.schoolUnitId)
            : null
          : beforeStudent.school_unit_id ?? null;
      const nextQualification =
        body.qualificationCode !== undefined ? body.qualificationCode || null : beforeStudent.qualification_code ?? null;
      const nextDeliveryModality =
        body.deliveryModalityCode !== undefined
          ? body.deliveryModalityCode || null
          : beforeStudent.delivery_modality_code ?? null;
      let nextLegacyModality = body.modality || beforeStudent.modality;
      if (body.deliveryModalityCode) {
        const [[refMod]] = await conn.query(
          'SELECT legacy_modality FROM ref_delivery_modality WHERE code = ? LIMIT 1',
          [body.deliveryModalityCode]
        );
        if (refMod?.legacy_modality) nextLegacyModality = refMod.legacy_modality;
      }
      const nextSchedule =
        body.scheduleCode !== undefined ? body.scheduleCode || null : beforeStudent.schedule_code ?? null;
      const nextTermCategory =
        body.termCategoryCode !== undefined ? body.termCategoryCode || null : beforeStudent.term_category_code ?? null;
      const nextPopulation =
        body.studentPopulationCode !== undefined
          ? body.studentPopulationCode || null
          : beforeStudent.student_population_code ?? null;
      const nextAdmissionPathway =
        body.admissionPathwayCode !== undefined
          ? body.admissionPathwayCode || null
          : beforeStudent.admission_pathway_code ?? null;
      const nextArrangement =
        body.programArrangementCode !== undefined
          ? body.programArrangementCode || null
          : beforeStudent.program_arrangement_code ?? null;
      const isInternational =
        nextSponsorship === SPONSORSHIP_STATUS.FOREIGN || nextPopulation === 'INTERNATIONAL';

      await conn.query(
        `UPDATE student_profile
            SET student_number = ?, college_id = ?, school_unit_id = ?, department_id = ?, program_id = ?,
                level = ?, qualification_code = ?, modality = ?,
                delivery_modality_code = ?, schedule_code = ?, term_category_code = ?,
                year_class = ?, sponsorship_status = ?, is_foreign = ?,
                student_population_code = ?, admission_pathway_code = ?, program_arrangement_code = ?,
                academic_status = ?
          WHERE user_id = ?`,
        [
          body.studentNumber ? body.studentNumber.trim() : beforeStudent.student_number,
          nextCollegeId,
          nextSchoolUnitId,
          nextDeptId,
          nextProgramId,
          body.level || beforeStudent.level,
          nextQualification,
          nextLegacyModality,
          nextDeliveryModality,
          nextSchedule,
          nextTermCategory,
          nextYear,
          nextSponsorship,
          isInternational ? 1 : 0,
          nextPopulation,
          nextAdmissionPathway,
          nextArrangement,
          nextAcademic,
          userId,
        ]
      );

      if (nextCollegeId !== Number(beforeStudent.college_id)) {
        await conn.query(
          `UPDATE role_assignment ra
             JOIN role r ON r.role_id = ra.role_id
              SET ra.college_id = ?
            WHERE ra.user_id = ? AND r.role_code = 'ROLE_STUDENT' AND ra.status = 'ACTIVE'`,
          [nextCollegeId, userId]
        );
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'USER_UPDATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          before: { fullName: beforeUser.full_name, phone: beforeUser.phone },
          after: { fullName: nextName, phone: nextPhone },
        },
      },
      { db: conn }
    );
  });

  return getUserDetail(userId);
}

export async function changeUserRole(auth, userId, body = {}) {
  const { roleGroup, collegeId = null, officeId = null, reason = null } = body;
  await withTransaction(async (conn) => {
    const [[user]] = await conn.query(
      'SELECT user_id, university_email, status, removed_at FROM user_account WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    if (!user) throw Errors.notFound('User not found.');
    if (user.status === 'REMOVED' || user.removed_at) {
      throw Errors.conflict(
        ERROR_CODES.ACCOUNT_REMOVED,
        'Removed accounts cannot change roles.'
      );
    }

    const [currentRoles] = await conn.query(
      `SELECT ra.assignment_id, r.role_code, ra.college_id, ra.office_id
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
      [userId]
    );
    const currentCodes = currentRoles.map((r) => r.role_code);
    const wasSystemAdmin = currentCodes.includes(ROLE_CODE.SYSTEM_ADMIN);

    if (wasSystemAdmin && roleGroup !== 'SYSTEM_ADMIN') {
      assertNotSelfTarget(auth.userId, userId, 'demote');
      await assertNotLastActiveSystemAdmin(conn, [userId]);
    }

    let nextRoleId;
    let nextRoleCode;
    let nextScopeType;
    let nextCollegeId = null;
    let nextOfficeId = null;
    let studentProfileSummary = null;

    if (roleGroup === 'SYSTEM_ADMIN') {
      const [[r]] = await conn.query("SELECT role_id, role_code FROM role WHERE role_code = 'ROLE_SYSTEM_ADMIN' LIMIT 1");
      nextRoleId = r.role_id;
      nextRoleCode = r.role_code;
      nextScopeType = 'GLOBAL';
    } else if (roleGroup === 'COLLEGE_ADMIN') {
      if (!collegeId) {
        throw Errors.validation('College is required for College Administrator.', [
          { field: 'collegeId', message: 'Required.' },
        ]);
      }
      const [[col]] = await conn.query(
        'SELECT college_id, status FROM college WHERE college_id = ? LIMIT 1',
        [collegeId]
      );
      if (!col || col.status !== 'ACTIVE') {
        throw Errors.validation('Select an active college for College Administrator.', [
          { field: 'collegeId', message: 'Active college is required.' },
        ]);
      }
      const [[existingAdmin]] = await conn.query(
        `SELECT ra.assignment_id FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE' AND ra.user_id <> ?
          LIMIT 1`,
        [collegeId, userId]
      );
      if (existingAdmin) {
        throw Errors.conflict(
          ERROR_CODES.ADMIN_ALREADY_EXISTS,
          'This college already has an active College Administrator.'
        );
      }
      const [[r]] = await conn.query("SELECT role_id, role_code FROM role WHERE role_code = 'ROLE_COLLEGE_ADMIN' LIMIT 1");
      nextRoleId = r.role_id;
      nextRoleCode = r.role_code;
      nextScopeType = 'COLLEGE';
      nextCollegeId = Number(collegeId);
    } else if (roleGroup === 'OFFICER') {
      const [[office]] = await conn.query(
        `SELECT o.office_id, o.college_id, o.scope_type, ot.default_role_id, r.role_code
           FROM office o
           JOIN office_type ot ON ot.office_type_id = o.office_type_id
           JOIN role r ON r.role_id = ot.default_role_id
          WHERE o.office_id = ? AND o.status = 'ACTIVE' LIMIT 1`,
        [officeId]
      );
      if (!office) {
        throw Errors.validation('Select an active clearing office.', [
          { field: 'officeId', message: 'Active clearing office is required.' },
        ]);
      }
      nextRoleId = office.default_role_id;
      nextRoleCode = office.role_code;
      nextScopeType = office.scope_type === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
      nextCollegeId = nextScopeType === 'CROSS_COLLEGE' ? null : Number(office.college_id);
      nextOfficeId = Number(office.office_id);
    } else if (roleGroup === 'STUDENT') {
      const [[existingSp]] = await conn.query(
        'SELECT * FROM student_profile WHERE user_id = ? LIMIT 1',
        [userId]
      );
      const studentNumber = String(body.studentNumber ?? existingSp?.student_number ?? '').trim();
      if (!studentNumber) {
        throw Errors.validation('Student ID is required for the Student role.', [
          { field: 'studentNumber', message: 'Student ID is required.' },
        ]);
      }
      const [[dupSn]] = await conn.query(
        'SELECT user_id FROM student_profile WHERE student_number = ? AND user_id <> ? LIMIT 1',
        [studentNumber, userId]
      );
      if (dupSn) {
        throw Errors.conflict(
          ERROR_CODES.DUPLICATE_CODE,
          `Student ID "${studentNumber}" is already assigned to another account.`,
          [{ field: 'studentNumber', message: 'Duplicate Student ID.' }]
        );
      }

      const resolvedCollegeId = collegeId
        ? Number(collegeId)
        : existingSp?.college_id
          ? Number(existingSp.college_id)
          : null;
      if (!resolvedCollegeId) {
        throw Errors.validation('College is required for Student role.', [
          { field: 'collegeId', message: 'College is required.' },
        ]);
      }
      const [[col]] = await conn.query(
        'SELECT college_id, status FROM college WHERE college_id = ? LIMIT 1',
        [resolvedCollegeId]
      );
      if (!col || col.status !== 'ACTIVE') {
        throw Errors.validation('Select an active college or academic unit.', [
          { field: 'collegeId', message: 'Selected college must be active.' },
        ]);
      }

      const resolvedProgramId = body.programId
        ? Number(body.programId)
        : existingSp?.program_id
          ? Number(existingSp.program_id)
          : null;
      if (!resolvedProgramId) {
        throw Errors.validation('Academic program is required for Student role.', [
          { field: 'programId', message: 'Academic program is required.' },
        ]);
      }
      const [[prog]] = await conn.query(
        'SELECT program_id, college_id, school_unit_id, department_id, level, qualification_code, modality, status FROM program WHERE program_id = ? LIMIT 1',
        [resolvedProgramId]
      );
      if (!prog || prog.status !== 'ACTIVE' || Number(prog.college_id) !== resolvedCollegeId) {
        throw Errors.validation('Select an active academic program belonging to the chosen college.', [
          { field: 'programId', message: 'Program must be active and match the selected college.' },
        ]);
      }
      if (body.level && body.level !== prog.level) {
        throw Errors.validation('Selected study level does not match the chosen academic program.', [
          { field: 'level', message: `Selected program is ${prog.level.toLowerCase()}.` },
        ]);
      }

      let resolvedDeptId =
        body.departmentId !== undefined
          ? body.departmentId
            ? Number(body.departmentId)
            : null
          : prog.department_id
            ? Number(prog.department_id)
            : existingSp?.department_id
              ? Number(existingSp.department_id)
              : null;
      let deptSchoolUnitId = null;
      if (resolvedDeptId) {
        const [[dept]] = await conn.query(
          'SELECT department_id, school_unit_id, status FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
          [resolvedDeptId, resolvedCollegeId]
        );
        if (!dept || dept.status !== 'ACTIVE') {
          throw Errors.validation('Select an active department belonging to the chosen college.', [
            { field: 'departmentId', message: 'Department does not belong to the selected college.' },
          ]);
        }
        if (prog.department_id && Number(prog.department_id) !== resolvedDeptId) {
          throw Errors.validation('Selected program belongs to a different department.', [
            { field: 'departmentId', message: 'Department does not match the selected program.' },
          ]);
        }
        deptSchoolUnitId = dept.school_unit_id ? Number(dept.school_unit_id) : null;
      }

      let resolvedSchoolUnitId = body.schoolUnitId
        ? Number(body.schoolUnitId)
        : prog.school_unit_id
          ? Number(prog.school_unit_id)
          : deptSchoolUnitId ?? (existingSp?.school_unit_id ? Number(existingSp.school_unit_id) : null);
      if (body.schoolUnitId) {
        const [[school]] = await conn.query(
          "SELECT unit_id FROM academic_unit WHERE unit_id = ? AND college_id = ? AND unit_type = 'SCHOOL' AND status = 'ACTIVE' LIMIT 1",
          [body.schoolUnitId, resolvedCollegeId]
        );
        if (!school) {
          throw Errors.validation('Selected constituent school does not belong to the chosen college.', [
            { field: 'schoolUnitId', message: 'Constituent school must belong to the selected college.' },
          ]);
        }
        resolvedSchoolUnitId = Number(school.unit_id);
      }

      let resolvedLegacyModality = body.modality || prog.modality || existingSp?.modality || MODALITY.REGULAR;
      if (body.deliveryModalityCode) {
        const [[refMod]] = await conn.query(
          'SELECT legacy_modality FROM ref_delivery_modality WHERE code = ? LIMIT 1',
          [body.deliveryModalityCode]
        );
        if (refMod?.legacy_modality) resolvedLegacyModality = refMod.legacy_modality;
      }

      const sponsorship =
        body.sponsorshipStatus || existingSp?.sponsorship_status || SPONSORSHIP_STATUS.GOVERNMENT_SPONSORED;
      const population =
        body.studentPopulationCode ||
        existingSp?.student_population_code ||
        (sponsorship === SPONSORSHIP_STATUS.FOREIGN ? 'INTERNATIONAL' : 'LOCAL_DOMESTIC');
      const isInternational =
        sponsorship === SPONSORSHIP_STATUS.FOREIGN || population === 'INTERNATIONAL';
      const resolvedLevel = body.level || prog.level || STUDY_LEVEL.UNDERGRADUATE;
      const resolvedQual = body.qualificationCode || prog.qualification_code || existingSp?.qualification_code || null;
      const resolvedDelivery =
        body.deliveryModalityCode ||
        existingSp?.delivery_modality_code ||
        (resolvedLegacyModality === 'EVENING' ? 'EXTENSION' : 'REGULAR');
      const resolvedSchedule =
        body.scheduleCode ||
        existingSp?.schedule_code ||
        (resolvedLegacyModality === 'EVENING' ? 'EVENING' : 'DAYTIME');
      const resolvedTerm = body.termCategoryCode || existingSp?.term_category_code || 'REGULAR_SEMESTER';
      const resolvedPathway = body.admissionPathwayCode || existingSp?.admission_pathway_code || 'STANDARD';
      const resolvedArrangement =
        body.programArrangementCode || existingSp?.program_arrangement_code || 'SINGLE_MAJOR';
      const resolvedAcademic = body.academicStatus || existingSp?.academic_status || 'ACTIVE';
      const resolvedYear =
        body.yearClass !== undefined
          ? body.yearClass
            ? Number(body.yearClass)
            : null
          : existingSp?.year_class ?? 1;

      await conn.query(
        `INSERT INTO student_profile
           (user_id, student_number, college_id, school_unit_id, program_id, department_id,
            modality, delivery_modality_code, schedule_code, term_category_code,
            level, qualification_code, is_foreign, sponsorship_status,
            student_population_code, admission_pathway_code, program_arrangement_code,
            academic_status, year_class)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           student_number = VALUES(student_number),
           college_id = VALUES(college_id),
           school_unit_id = VALUES(school_unit_id),
           program_id = VALUES(program_id),
           department_id = VALUES(department_id),
           modality = VALUES(modality),
           delivery_modality_code = VALUES(delivery_modality_code),
           schedule_code = VALUES(schedule_code),
           term_category_code = VALUES(term_category_code),
           level = VALUES(level),
           qualification_code = VALUES(qualification_code),
           is_foreign = VALUES(is_foreign),
           sponsorship_status = VALUES(sponsorship_status),
           student_population_code = VALUES(student_population_code),
           admission_pathway_code = VALUES(admission_pathway_code),
           program_arrangement_code = VALUES(program_arrangement_code),
           academic_status = VALUES(academic_status),
           year_class = VALUES(year_class)`,
        [
          userId,
          studentNumber,
          resolvedCollegeId,
          resolvedSchoolUnitId ?? null,
          Number(prog.program_id),
          resolvedDeptId,
          resolvedLegacyModality,
          resolvedDelivery,
          resolvedSchedule,
          resolvedTerm,
          resolvedLevel,
          resolvedQual,
          isInternational ? 1 : 0,
          sponsorship,
          population,
          resolvedPathway,
          resolvedArrangement,
          resolvedAcademic,
          resolvedYear,
        ]
      );

      const [[r]] = await conn.query("SELECT role_id, role_code FROM role WHERE role_code = 'ROLE_STUDENT' LIMIT 1");
      nextRoleId = r.role_id;
      nextRoleCode = r.role_code;
      nextScopeType = 'COLLEGE';
      nextCollegeId = resolvedCollegeId;
      studentProfileSummary = {
        studentNumber,
        collegeId: resolvedCollegeId,
        departmentId: resolvedDeptId,
        programId: Number(prog.program_id),
        level: resolvedLevel,
        yearClass: resolvedYear,
      };
    } else {
      throw Errors.validation('Invalid role group.');
    }

    assertNoAdminRegistrarConflict([], nextRoleCode);

    // Replace all active role assignments and immediately revoke existing sessions
    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ? AND status = 'ACTIVE'", [
      userId,
    ]);
    await revokeAllUserSessions(userId, 'Account removed by System Admin', { db: conn });
    await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [userId, nextRoleId, nextScopeType, nextCollegeId, nextOfficeId, relativeDate(0), auth.userId]
    );
    await conn.query(
      'UPDATE user_account SET sessions_revoked_before = CURRENT_TIMESTAMP(3) WHERE user_id = ?',
      [userId]
    );
    await revokeAllUserSessions(userId, 'Role changed by System Admin', { db: conn });

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: nextCollegeId,
        action: 'USER_ROLE_CHANGED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          before: { roles: currentCodes },
          after: {
            roleCode: nextRoleCode,
            scopeType: nextScopeType,
            collegeId: nextCollegeId,
            officeId: nextOfficeId,
            ...(studentProfileSummary ? { studentProfile: studentProfileSummary } : {}),
          },
          sessionsRevoked: true,
          reason: reason?.trim() || null,
        },
      },
      { db: conn }
    );
  });

  return getUserDetail(userId);
}

export async function removeUserAccount(auth, userId, { reason, confirmEmail }) {
  const cleanReason = String(reason || '').trim();
  const cleanConfirm = String(confirmEmail || '').trim().toLowerCase();

  if (cleanReason.length < 5) {
    throw Errors.validation('Please provide a reason (at least 5 characters).', [
      { field: 'reason', message: 'Reason must be at least 5 characters.' },
    ]);
  }
  assertNotSelfTarget(auth.userId, userId, 'remove');

  return withTransaction(async (conn) => {
    const [[u]] = await conn.query(
      'SELECT user_id, university_email, full_name, status, removed_at FROM user_account WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    if (!u) throw Errors.notFound('User not found.');
    if (u.status === 'REMOVED' || u.removed_at) {
      throw Errors.conflict(ERROR_CODES.ACCOUNT_REMOVED, 'This account has already been removed.');
    }
    if (cleanConfirm !== String(u.university_email).toLowerCase()) {
      throw Errors.validation('Confirmation email does not match this account.', [
        { field: 'confirmEmail', message: 'Enter the exact account email to confirm removal.' },
      ]);
    }

    await assertNotLastActiveSystemAdmin(conn, [userId]);

    const [activeRoles] = await conn.query(
      `SELECT r.role_code, ra.college_id, ra.office_id
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
      [userId]
    );

    const nowSql = toMysqlDatetime(new Date());
    await conn.query(
      `UPDATE user_account
          SET status = 'REMOVED',
              google_subject = NULL,
              sessions_revoked_before = ?,
              removed_at = ?,
              removed_by = ?,
              removed_reason = ?,
              deactivated_at = COALESCE(deactivated_at, ?),
              deactivated_reason = COALESCE(deactivated_reason, ?)
        WHERE user_id = ?`,
      [nowSql, nowSql, auth.userId, cleanReason, nowSql, cleanReason, userId]
    );
    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ? AND status = 'ACTIVE'", [
      userId,
    ]);
    await revokeAllUserSessions(userId, 'Account removed by System Admin', { db: conn });

    const auditCollegeId = activeRoles[0]?.college_id ? Number(activeRoles[0].college_id) : null;
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: auditCollegeId,
        action: 'USER_REMOVED',
        entityType: 'USER_ACCOUNT',
        entityId: Number(userId),
        detail: {
          before: {
            status: u.status,
            roles: activeRoles.map((r) => r.role_code),
          },
          after: {
            status: 'REMOVED',
            roles: [],
            emailReserved: true,
          },
          reason: cleanReason,
        },
      },
      { db: conn }
    );

    return {
      userId: Number(userId),
      email: u.university_email,
      fullName: u.full_name,
      status: 'REMOVED',
      removedAt: new Date().toISOString(),
    };
  });
}

export async function restoreUserAccount(auth, userId, { reason, restorePreviousRole = true }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    throw Errors.validation('Please provide a reason (at least 5 characters).', [
      { field: 'reason', message: 'Reason must be at least 5 characters.' },
    ]);
  }

  const outcome = await withTransaction(async (conn) => {
    const [[u]] = await conn.query(
      'SELECT user_id, university_email, full_name, status, removed_at FROM user_account WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    if (!u) throw Errors.notFound('User not found.');
    if (u.status !== 'REMOVED' && !u.removed_at) {
      throw Errors.conflict(
        ERROR_CODES.VALIDATION_FAILED,
        'Only soft-removed accounts can be restored.'
      );
    }

    await conn.query(
      `UPDATE user_account
          SET status = 'ACTIVE',
              removed_at = NULL,
              removed_by = NULL,
              removed_reason = NULL,
              deactivated_at = NULL,
              deactivated_reason = NULL,
              sessions_revoked_before = NULL
        WHERE user_id = ?`,
      [userId]
    );

    let restoredRoleCode = null;
    let restoredRoleTitle = null;
    let auditCollegeId = null;
    let skippedRoleReason = null;

    if (restorePreviousRole) {
      const [[latestRa]] = await conn.query(
        `SELECT ra.assignment_id, ra.college_id, ra.office_id, r.role_code, r.default_title,
                o.status AS office_status
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
           LEFT JOIN office o ON o.office_id = ra.office_id
          WHERE ra.user_id = ?
          ORDER BY ra.assignment_id DESC
          LIMIT 1`,
        [userId]
      );

      if (latestRa) {
        let canReactivate = true;
        if (latestRa.role_code === ROLE_CODE.COLLEGE_ADMIN && latestRa.college_id) {
          const [[existingCa]] = await conn.query(
            `SELECT ra.assignment_id
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
              WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN'
                AND ra.status = 'ACTIVE' AND ra.user_id <> ?
              LIMIT 1`,
            [latestRa.college_id, userId]
          );
          if (existingCa) {
            canReactivate = false;
            skippedRoleReason = 'College already has another active College Administrator.';
          }
        } else if (latestRa.office_id && latestRa.office_status !== 'ACTIVE') {
          canReactivate = false;
          skippedRoleReason = 'Previous clearing office is no longer active.';
        }

        if (canReactivate) {
          await conn.query(
            "UPDATE role_assignment SET status = 'ACTIVE' WHERE assignment_id = ?",
            [latestRa.assignment_id]
          );
          restoredRoleCode = latestRa.role_code;
          restoredRoleTitle = latestRa.default_title;
          auditCollegeId = latestRa.college_id ? Number(latestRa.college_id) : null;
        }
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: auditCollegeId,
        action: 'USER_RESTORED',
        entityType: 'USER_ACCOUNT',
        entityId: Number(userId),
        detail: {
          before: { status: 'REMOVED' },
          after: {
            status: 'ACTIVE',
            restoredRoleCode,
            needsRoleAssignment: !restoredRoleCode,
            ...(skippedRoleReason ? { skippedRoleReason } : {}),
          },
          reason: cleanReason,
        },
      },
      { db: conn }
    );

    return {
      userId: Number(userId),
      email: u.university_email,
      fullName: u.full_name,
      status: 'ACTIVE',
      restoredRoleCode,
      restoredRoleTitle,
      needsRoleAssignment: !restoredRoleCode,
      skippedRoleReason,
    };
  });

  return outcome;
}

export async function changeUserStatus(
  auth,
  userId,
  { status, reason = null },
  { sendEmailFn = sendEmail, safeWriteAuditFn = safeWriteAudit, env = getEnv() } = {}
) {
  const nextStatus = String(status || '').toUpperCase();
  const cleanReason = reason ? String(reason).trim() : null;

  if (!['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(nextStatus)) {
    throw Errors.validation('Status must be ACTIVE, SUSPENDED, or INACTIVE.');
  }
  if ((nextStatus === 'SUSPENDED' || nextStatus === 'INACTIVE') && (!cleanReason || cleanReason.length < 3)) {
    throw Errors.validation('A short reason (at least 3 characters) is required.', [
      { field: 'reason', message: 'Reason is required for suspend or deactivate.' },
    ]);
  }

  const txResult = await withTransaction(async (conn) => {
    const [[u]] = await conn.query(
      'SELECT user_id, status, university_email, full_name FROM user_account WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!u) throw Errors.notFound('User not found.');
    if (u.status === 'REMOVED') {
      throw Errors.conflict(
        ERROR_CODES.ACCOUNT_REMOVED,
        'Removed accounts cannot be reactivated or modified.'
      );
    }

    if (nextStatus === 'SUSPENDED' || nextStatus === 'INACTIVE') {
      assertNotSelfTarget(auth.userId, userId, nextStatus === 'SUSPENDED' ? 'suspend' : 'deactivate');
      await assertNotLastActiveSystemAdmin(conn, [userId]);
    }

    let roleLabel = null;
    if (nextStatus === 'INACTIVE') {
      const nowSql = toMysqlDatetime(new Date());
      await conn.query(
        'UPDATE user_account SET status = ?, sessions_revoked_before = ?, deactivated_at = ?, deactivated_reason = ? WHERE user_id = ?',
        ['INACTIVE', nowSql, nowSql, cleanReason, userId]
      );
      await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ?", [userId]);
    } else if (nextStatus === 'SUSPENDED') {
      const nowSql = toMysqlDatetime(new Date());
      await conn.query(
        'UPDATE user_account SET status = ?, sessions_revoked_before = ?, deactivated_at = ?, deactivated_reason = ? WHERE user_id = ?',
        ['SUSPENDED', nowSql, nowSql, cleanReason, userId]
      );
    } else {
      // Reactivate -> ACTIVE
      await conn.query(
        "UPDATE user_account SET status = 'ACTIVE', deactivated_at = NULL, deactivated_reason = NULL WHERE user_id = ?",
        [userId]
      );
      // If user was previously deactivated and has no active role assignment, restore most recent assignment
      const [[activeRa]] = await conn.query(
        "SELECT assignment_id FROM role_assignment WHERE user_id = ? AND status = 'ACTIVE' LIMIT 1",
        [userId]
      );
      if (!activeRa) {
        const [[latestRa]] = await conn.query(
          'SELECT assignment_id FROM role_assignment WHERE user_id = ? ORDER BY assignment_id DESC LIMIT 1',
          [userId]
        );
        if (latestRa) {
          await conn.query("UPDATE role_assignment SET status = 'ACTIVE' WHERE assignment_id = ?", [
            latestRa.assignment_id,
          ]);
        }
      }
      if (u.status === 'INACTIVE' || u.status === 'SUSPENDED') {
        const [[roleRow]] = await conn.query(
          `SELECT r.default_title
             FROM role_assignment ra
             JOIN role r ON r.role_id = ra.role_id
            WHERE ra.user_id = ? AND ra.status = 'ACTIVE'
            ORDER BY ra.assignment_id DESC
            LIMIT 1`,
          [userId]
        );
        roleLabel = roleRow?.default_title || null;
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action:
          nextStatus === 'SUSPENDED'
            ? 'USER_SUSPENDED'
            : nextStatus === 'INACTIVE'
              ? 'USER_DEACTIVATED'
              : 'USER_REACTIVATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          before: { status: u.status },
          after: { status: nextStatus },
          reason: cleanReason,
        },
      },
      { db: conn }
    );

    return {
      userId: Number(userId),
      status: nextStatus,
      shouldSendReactivationEmail:
        nextStatus === 'ACTIVE' &&
        (u.status === 'INACTIVE' || u.status === 'SUSPENDED') &&
        Boolean(u.university_email),
      emailTarget: u.university_email
        ? { to: u.university_email, fullName: u.full_name, roleLabel }
        : null,
    };
  });

  if (txResult.shouldSendReactivationEmail && txResult.emailTarget) {
    const dbForEmail = getPool();
    const delivery = await sendAccountReactivatedEmail(
      { userId: txResult.userId, ...txResult.emailTarget },
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        db: dbForEmail,
        sendEmailFn,
        safeWriteAuditFn,
        env,
      }
    );

    return {
      userId: txResult.userId,
      status: txResult.status,
      reactivationEmailSent: delivery.delivered,
      emailDelivery: delivery,
    };
  }

  return { userId: txResult.userId, status: txResult.status };
}

export async function resendUserInvite(auth, userId) {
  const db = getPool();
  const [[u]] = await db.query(
    `SELECT u.user_id, u.university_email, u.full_name, u.status,
            (SELECT r.default_title
               FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE' LIMIT 1) AS role_title
       FROM user_account u
      WHERE u.user_id = ?
      LIMIT 1`,
    [userId]
  );
  if (!u) throw Errors.notFound('User not found.');
  if (u.status === 'INACTIVE' || u.status === 'SUSPENDED') {
    throw Errors.conflict(
      ERROR_CODES.ACCOUNT_INACTIVE,
      'Reactivate this account before sending an invitation email.'
    );
  }

  const emailDelivery = await sendWelcomeInviteEmail(
    {
      userId: Number(u.user_id),
      to: u.university_email,
      fullName: u.full_name,
      roleLabel: u.role_title || 'AAU Clearance User',
    },
    { actorId: auth.userId, actorRoleCode: auth.primaryRoleCode, db }
  );

  await writeAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    action: 'USER_INVITE_RESENT',
    entityType: 'USER_ACCOUNT',
    entityId: userId,
    detail: {
      delivered: emailDelivery.delivered,
      skipped: emailDelivery.skipped,
      skippedReason: emailDelivery.skippedReason,
      messageId: emailDelivery.messageId,
      errorCode: emailDelivery.errorCode,
    },
  });

  return {
    userId: Number(userId),
    email: u.university_email,
    delivered: emailDelivery.delivered,
    emailDelivery,
  };
}

export async function resetUserAccess(auth, userId, { reason }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw Errors.validation('A reason (at least 3 characters) is required to reset access.', [
      { field: 'reason', message: 'Reason is required.' },
    ]);
  }

  return withTransaction(async (conn) => {
    const [[u]] = await conn.query(
      'SELECT user_id, university_email, full_name, status FROM user_account WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!u) throw Errors.notFound('User not found.');
    assertNotSelfTarget(auth.userId, userId, 'reset access for');

    await conn.query('UPDATE user_account SET google_subject = NULL WHERE user_id = ?', [userId]);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'USER_ACCESS_RESET',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: { reason: cleanReason },
      },
      { db: conn }
    );

    return { userId: Number(userId), reset: true };
  });
}

export async function bulkUserAction(
  auth,
  { action, userIds, reason = null, collegeId = null },
  { sendEmailFn = sendEmail, safeWriteAuditFn = safeWriteAudit, env = getEnv() } = {}
) {
  const uniqueIds = [...new Set((userIds || []).map(Number).filter((n) => n > 0))];
  if (uniqueIds.length === 0) {
    throw Errors.validation('Select at least one user.');
  }
  const cleanReason = reason ? String(reason).trim() : null;
  if (action === 'SUSPEND' && (!cleanReason || cleanReason.length < 3)) {
    throw Errors.validation('A reason (at least 3 characters) is required to suspend users.', [
      { field: 'reason', message: 'Reason is required.' },
    ]);
  }
  if (action === 'CHANGE_COLLEGE' && !collegeId) {
    throw Errors.validation('Select a target college.', [
      { field: 'collegeId', message: 'Target college is required.' },
    ]);
  }

  const reactivatedTargets = [];
  const summary = await withTransaction(async (conn) => {
    if (action === 'SUSPEND') {
      if (uniqueIds.includes(Number(auth.userId))) {
        throw Errors.conflict(
          ERROR_CODES.SELF_ACTION_NOT_ALLOWED,
          'Bulk suspend cannot include your own account.'
        );
      }
      await assertNotLastActiveSystemAdmin(conn, uniqueIds);
    }

    let updated = 0;
    for (const uid of uniqueIds) {
      const [[u]] = await conn.query(
        'SELECT user_id, status, university_email, full_name FROM user_account WHERE user_id = ? LIMIT 1',
        [uid]
      );
      if (!u) continue;

      if (action === 'SUSPEND') {
        await conn.query(
          "UPDATE user_account SET status = 'SUSPENDED', deactivated_at = ?, deactivated_reason = ? WHERE user_id = ?",
          [toMysqlDatetime(new Date()), cleanReason, uid]
        );
        await writeAudit(
          {
            actorId: auth.userId,
            actorRoleCode: auth.primaryRoleCode,
            action: 'USER_SUSPENDED',
            entityType: 'USER_ACCOUNT',
            entityId: uid,
            detail: { bulk: true, before: { status: u.status }, after: { status: 'SUSPENDED' }, reason: cleanReason },
          },
          { db: conn }
        );
        updated += 1;
      } else if (action === 'REACTIVATE') {
        await conn.query(
          "UPDATE user_account SET status = 'ACTIVE', deactivated_at = NULL, deactivated_reason = NULL WHERE user_id = ?",
          [uid]
        );
        const [[activeRa]] = await conn.query(
          "SELECT assignment_id FROM role_assignment WHERE user_id = ? AND status = 'ACTIVE' LIMIT 1",
          [uid]
        );
        if (!activeRa) {
          const [[latestRa]] = await conn.query(
            'SELECT assignment_id FROM role_assignment WHERE user_id = ? ORDER BY assignment_id DESC LIMIT 1',
            [uid]
          );
          if (latestRa) {
            await conn.query("UPDATE role_assignment SET status = 'ACTIVE' WHERE assignment_id = ?", [
              latestRa.assignment_id,
            ]);
          }
        }
        if ((u.status === 'INACTIVE' || u.status === 'SUSPENDED') && u.university_email) {
          const [[roleRow]] = await conn.query(
            `SELECT r.default_title
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = ? AND ra.status = 'ACTIVE'
              ORDER BY ra.assignment_id DESC
              LIMIT 1`,
            [uid]
          );
          reactivatedTargets.push({
            userId: Number(uid),
            to: u.university_email,
            fullName: u.full_name,
            roleLabel: roleRow?.default_title || null,
          });
        }
        await writeAudit(
          {
            actorId: auth.userId,
            actorRoleCode: auth.primaryRoleCode,
            action: 'USER_REACTIVATED',
            entityType: 'USER_ACCOUNT',
            entityId: uid,
            detail: { bulk: true, before: { status: u.status }, after: { status: 'ACTIVE' } },
          },
          { db: conn }
        );
        updated += 1;
      } else if (action === 'CHANGE_COLLEGE') {
        const targetCol = Number(collegeId);
        const [[sp]] = await conn.query('SELECT college_id FROM student_profile WHERE user_id = ? LIMIT 1', [uid]);
        if (sp) {
          const [[fallbackProg]] = await conn.query(
            "SELECT program_id, department_id FROM program WHERE college_id = ? AND status = 'ACTIVE' LIMIT 1",
            [targetCol]
          );
          if (fallbackProg) {
            await conn.query(
              'UPDATE student_profile SET college_id = ?, department_id = ?, program_id = ? WHERE user_id = ?',
              [targetCol, fallbackProg.department_id, fallbackProg.program_id, uid]
            );
            await conn.query(
              `UPDATE role_assignment ra JOIN role r ON r.role_id = ra.role_id
                  SET ra.college_id = ?
                WHERE ra.user_id = ? AND r.role_code = 'ROLE_STUDENT' AND ra.status = 'ACTIVE'`,
              [targetCol, uid]
            );
            await writeAudit(
              {
                actorId: auth.userId,
                actorRoleCode: auth.primaryRoleCode,
                collegeId: targetCol,
                action: 'USER_UPDATED',
                entityType: 'USER_ACCOUNT',
                entityId: uid,
                detail: {
                  bulk: true,
                  before: { collegeId: Number(sp.college_id) },
                  after: { collegeId: targetCol },
                },
              },
              { db: conn }
            );
            updated += 1;
          }
        }
      }
    }

    return { action, requested: uniqueIds.length, updated };
  });

  const emailSummary = { sent: 0, queued: 0, failed: 0, skipped: 0, queuedReason: null };
  if (reactivatedTargets.length > 0) {
    const dbForEmail = getPool();
    const batchSize = Math.max(1, Number(env.EMAIL_BATCH_SIZE ?? 10));
    for (let i = 0; i < reactivatedTargets.length; i += batchSize) {
      const batch = reactivatedTargets.slice(i, i + batchSize);
      for (const target of batch) {
        const delivery = await sendAccountReactivatedEmail(target, {
          actorId: auth.userId,
          actorRoleCode: auth.primaryRoleCode,
          db: dbForEmail,
          sendEmailFn,
          safeWriteAuditFn,
          env,
          extraAuditDetail: { bulk: true, batchIndex: Math.floor(i / batchSize) + 1 },
        });
        if (delivery.delivered) emailSummary.sent += 1;
        else if (delivery.queued) {
          emailSummary.queued += 1;
          emailSummary.queuedReason = delivery.queuedReason || emailSummary.queuedReason;
        } else if (delivery.skipped) emailSummary.skipped += 1;
        else emailSummary.failed += 1;
      }
    }
  }

  return reactivatedTargets.length > 0 ? { ...summary, emailSummary } : summary;
}

function mapEmailLogRow(r) {
  return {
    emailLogId: Number(r.email_log_id),
    userId: r.user_id ? Number(r.user_id) : null,
    notificationId: r.notification_id ? Number(r.notification_id) : null,
    emailType: r.email_type,
    recipientEmail: r.recipient_email,
    subject: r.subject,
    status: r.status,
    providerMessageId: r.provider_message_id ?? null,
    errorCode: r.error_code ?? null,
    errorMessage: r.error_message ?? null,
    attempts: Number(r.attempts ?? 0),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

export async function listUserEmailLogs(userId, { db = getPool() } = {}) {
  const [rows] = await db.query(
    `SELECT email_log_id, user_id, notification_id, email_type, recipient_email, subject,
            status, provider_message_id, error_code, error_message, attempts, created_at, updated_at
       FROM email_delivery_log
      WHERE user_id = ?
      ORDER BY created_at DESC, email_log_id DESC
      LIMIT 30`,
    [userId]
  );
  return rows.map(mapEmailLogRow);
}

export async function updateUserEmailDeliverability(
  auth,
  userId,
  { status, note = null },
  { db = getPool() } = {}
) {
  const [[u]] = await db.query(
    'SELECT user_id, university_email, email_delivery_status, email_delivery_note FROM user_account WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (!u) throw Errors.notFound('User not found.');

  const cleanNote = note ? String(note).trim().slice(0, 255) : null;
  const nowSql = toMysqlDatetime(new Date());

  await db.query(
    `UPDATE user_account
        SET email_delivery_status = ?,
            email_delivery_note = ?,
            email_delivery_updated_at = ?
      WHERE user_id = ?`,
    [status, cleanNote, nowSql, userId]
  );

  await safeWriteAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    action: 'USER_EMAIL_DELIVERABILITY_UPDATED',
    entityType: 'USER_ACCOUNT',
    entityId: Number(userId),
    detail: {
      beforeStatus: u.email_delivery_status || EMAIL_DELIVERY_STATUS.DELIVERABLE,
      afterStatus: status,
      note: cleanNote,
    },
  }).catch(() => {});

  return {
    userId: Number(userId),
    emailDeliveryStatus: status,
    emailDeliveryNote: cleanNote,
    emailDeliveryUpdatedAt: new Date().toISOString(),
  };
}

/**
 * Resends a previously FAILED email log entry by regenerating content from current DB state
 * (since email_delivery_log intentionally stores metadata only — never body text).
 */
export async function resendEmailLog(
  auth,
  emailLogId,
  { db = getPool(), env = getEnv(), sendEmailFn = sendEmail, safeWriteAuditFn = safeWriteAudit } = {}
) {
  const [[logRow]] = await db.query(
    `SELECT email_log_id, user_id, notification_id, email_type, recipient_email, subject, status
       FROM email_delivery_log
      WHERE email_log_id = ?
      LIMIT 1`,
    [emailLogId]
  );
  if (!logRow) throw Errors.notFound('Email delivery record not found.');
  if (logRow.status === 'SENT') {
    throw Errors.conflict(
      ERROR_CODES.CONFLICT,
      'This email was already delivered successfully.'
    );
  }

  const userId = logRow.user_id ? Number(logRow.user_id) : null;
  const rebuilt = await reconstructEmailFromLogRow(logRow, { db, env });
  if (!rebuilt) {
    throw Errors.notFound('Target account or notification for this email record was not found.');
  }
  const { recipient, subject, text, html } = rebuilt;

  const delivery = await deliverTrackedEmail(
    {
      userId,
      notificationId: logRow.notification_id ? Number(logRow.notification_id) : null,
      emailType: logRow.email_type,
      to: recipient,
      subject,
      text,
      html,
      actorId: auth.userId,
      actorRoleCode: auth.primaryRoleCode,
      extraAuditDetail: { resentFromEmailLogId: Number(emailLogId) },
    },
    { db, env, sendEmailFn, safeWriteAuditFn }
  );

  if (logRow.notification_id && delivery.delivered && delivery.messageId) {
    await db.query(
      `UPDATE notification
          SET delivery_status = 'SENT',
              attempts = attempts + 1,
              sent_at = ?,
              provider_message_id = ?,
              last_error = NULL
        WHERE notification_id = ?`,
      [toMysqlDatetime(new Date()), delivery.messageId, logRow.notification_id]
    );
  }

  return {
    originalEmailLogId: Number(emailLogId),
    emailDelivery: delivery,
  };
}
