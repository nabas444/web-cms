import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { safeWriteAudit } from '../../services/auditService.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

const MAX_GLOBAL_EXPORT_ROWS = 5000;
const MAX_SELF_EXPORT_ROWS = 2000;
const SENSITIVE_KEY_RE = /password|token|secret|google_subject|cookie|jwt|authorization/i;

// Track one GLOBAL_AUDIT_VIEWED log per System Admin session (keyed by userId + session expiresAt)
const viewedSessionKeys = new Set();

const AUTH_ACTIONS = [
  'AUTH_SIGN_IN',
  'AUTH_FIRST_SIGN_IN',
  'AUTH_SIGN_IN_FAILED',
  'AUTH_SIGN_OUT',
  'AUTH_SESSION_EXPIRED',
];

const EVENT_CATALOG = {
  AUTH_SIGN_IN: { label: 'Signed in', category: 'AUTH', tone: 'success' },
  AUTH_FIRST_SIGN_IN: { label: 'Activated account on first sign-in', category: 'AUTH', tone: 'success' },
  AUTH_SIGN_IN_FAILED: { label: 'Failed sign-in attempt', category: 'AUTH', tone: 'danger' },
  AUTH_SIGN_OUT: { label: 'Signed out', category: 'AUTH', tone: 'neutral' },
  AUTH_SESSION_EXPIRED: { label: 'Session expired', category: 'AUTH', tone: 'warning' },
  PROFILE_UPDATED: { label: 'Updated profile settings', category: 'PROFILE', tone: 'info' },
  PROFILE_PHOTO_UPDATED: { label: 'Updated profile photo', category: 'PROFILE', tone: 'info' },
  REQUEST_DRAFT_CREATED: { label: 'Started clearance draft', category: 'WORKFLOW', tone: 'info' },
  REQUEST_SUBMITTED: { label: 'Submitted clearance request', category: 'WORKFLOW', tone: 'info' },
  REQUEST_RESUBMITTED: { label: 'Resubmitted clearance request', category: 'WORKFLOW', tone: 'info' },
  REQUEST_CANCELLED: { label: 'Cancelled clearance request', category: 'WORKFLOW', tone: 'neutral' },
  REQUEST_COMPLETED: { label: 'Clearance completed', category: 'WORKFLOW', tone: 'success' },
  TASK_APPROVED: { label: 'Approved clearance step', category: 'WORKFLOW', tone: 'success' },
  TASK_RETURNED: { label: 'Returned request for correction', category: 'WORKFLOW', tone: 'warning' },
  PAYMENT_SUBMITTED: { label: 'Uploaded payment evidence', category: 'WORKFLOW', tone: 'info' },
  PAYMENT_VERIFIED: { label: 'Verified payment receipt', category: 'WORKFLOW', tone: 'success' },
  PAYMENT_REJECTED: { label: 'Rejected payment receipt', category: 'WORKFLOW', tone: 'danger' },
  USER_CREATED: { label: 'Created user account', category: 'ADMIN', tone: 'info' },
  USER_UPDATED: { label: 'Updated user account', category: 'ADMIN', tone: 'info' },
  USER_ROLE_CHANGED: { label: 'Changed user role', category: 'ADMIN', tone: 'warning' },
  USER_SUSPENDED: { label: 'Suspended user account', category: 'ADMIN', tone: 'warning' },
  USER_REACTIVATED: { label: 'Reactivated user account', category: 'ADMIN', tone: 'success' },
  USER_DEACTIVATED: { label: 'Deactivated user account', category: 'ADMIN', tone: 'danger' },
  USER_ACCESS_RESET: { label: 'Reset user sign-in access', category: 'ADMIN', tone: 'warning' },
  USER_INVITE_RESENT: { label: 'Resent invitation email', category: 'ADMIN', tone: 'info' },
  EMAIL_DELIVERY_SENT: { label: 'Email notification sent', category: 'ADMIN', tone: 'success' },
  EMAIL_DELIVERY_FAILED: { label: 'Email delivery failed', category: 'ADMIN', tone: 'danger' },
  EMAIL_DELIVERY_SKIPPED: { label: 'Email skipped (undeliverable address)', category: 'ADMIN', tone: 'warning' },
  EMAIL_DELIVERY_QUEUED: { label: 'Email queued (sending limit reached)', category: 'ADMIN', tone: 'info' },
  EMAIL_BOUNCE_RECORDED: { label: 'Email bounce recorded by Resend', category: 'ADMIN', tone: 'danger' },
  EMAIL_COMPLAINT_RECORDED: { label: 'Email complaint recorded by Resend', category: 'ADMIN', tone: 'danger' },
  USER_EMAIL_DELIVERABILITY_UPDATED: { label: 'Updated email deliverability flag', category: 'ADMIN', tone: 'warning' },
  USERS_IMPORTED: { label: 'Imported users batch', category: 'ADMIN', tone: 'info' },
  USERS_EXPORTED: { label: 'Exported users CSV', category: 'ADMIN', tone: 'neutral' },
  COLLEGE_CREATED: { label: 'Registered college', category: 'ADMIN', tone: 'info' },
  COLLEGE_UPDATED: { label: 'Updated college', category: 'ADMIN', tone: 'info' },
  COLLEGE_RECODED: { label: 'Changed college code', category: 'ADMIN', tone: 'warning' },
  COLLEGE_ACTIVATED: { label: 'Activated college', category: 'ADMIN', tone: 'success' },
  COLLEGE_DEACTIVATED: { label: 'Deactivated college', category: 'ADMIN', tone: 'danger' },
  DEPARTMENT_CREATED: { label: 'Created department', category: 'ADMIN', tone: 'info' },
  DEPARTMENT_UPDATED: { label: 'Updated department', category: 'ADMIN', tone: 'info' },
  DEPARTMENT_ACTIVATED: { label: 'Activated department', category: 'ADMIN', tone: 'success' },
  DEPARTMENT_DEACTIVATED: { label: 'Deactivated department', category: 'ADMIN', tone: 'danger' },
  PROGRAM_CREATED: { label: 'Created program', category: 'ADMIN', tone: 'info' },
  PROGRAM_UPDATED: { label: 'Updated program', category: 'ADMIN', tone: 'info' },
  PROGRAM_RECODED: { label: 'Changed program code', category: 'ADMIN', tone: 'warning' },
  PROGRAM_ACTIVATED: { label: 'Activated program', category: 'ADMIN', tone: 'success' },
  PROGRAM_DEACTIVATED: { label: 'Deactivated program', category: 'ADMIN', tone: 'danger' },
  ACADEMIC_STRUCTURE_EXPORTED: { label: 'Exported academic structure CSV', category: 'ADMIN', tone: 'neutral' },
  COLLEGE_ACADEMIC_STRUCTURE_EXPORTED: { label: 'Exported college structure CSV', category: 'ADMIN', tone: 'neutral' },
  GLOBAL_AUDIT_VIEWED: { label: 'Viewed global audit log', category: 'ADMIN', tone: 'neutral' },
  GLOBAL_AUDIT_EXPORTED: { label: 'Exported global audit log', category: 'ADMIN', tone: 'neutral' },
  MY_ACTIVITY_EXPORTED: { label: 'Exported own activity CSV', category: 'PROFILE', tone: 'neutral' },
  PLATFORM_SETTINGS_UPDATED: { label: 'Updated platform settings', category: 'ADMIN', tone: 'warning' },
  AI_DOC_UPLOADED: { label: 'Uploaded AI knowledge document', category: 'ADMIN', tone: 'info' },
  AI_DOC_PUBLISHED: { label: 'Published AI knowledge document', category: 'ADMIN', tone: 'success' },
  AI_DOC_RETIRED: { label: 'Retired AI knowledge document', category: 'ADMIN', tone: 'neutral' },
  OFFICE_CREATED: { label: 'Created clearing office', category: 'ADMIN', tone: 'info' },
  OFFICE_UPDATED: { label: 'Updated clearing office', category: 'ADMIN', tone: 'info' },
  OFFICE_DEACTIVATED: { label: 'Deactivated clearing office', category: 'ADMIN', tone: 'warning' },
  OFFICE_REACTIVATED: { label: 'Reactivated clearing office', category: 'ADMIN', tone: 'success' },
  OFFICER_ASSIGNED: { label: 'Assigned officer to office', category: 'ADMIN', tone: 'info' },
  OFFICER_UNASSIGNED: { label: 'Removed officer from office', category: 'ADMIN', tone: 'warning' },
  ANNOUNCEMENT_CREATED: { label: 'Created announcement draft', category: 'ADMIN', tone: 'info' },
  ANNOUNCEMENT_SCHEDULED: { label: 'Scheduled announcement', category: 'ADMIN', tone: 'info' },
  ANNOUNCEMENT_PUBLISHED: { label: 'Published announcement', category: 'ADMIN', tone: 'success' },
  ANNOUNCEMENT_UPDATED: { label: 'Updated announcement', category: 'ADMIN', tone: 'warning' },
  ANNOUNCEMENT_UNPUBLISHED: { label: 'Unpublished announcement', category: 'ADMIN', tone: 'neutral' },
  ANNOUNCEMENT_DELETED: { label: 'Deleted announcement draft', category: 'ADMIN', tone: 'danger' },
  PROFILE_PHOTO_REMOVED: { label: 'Removed profile photo', category: 'PROFILE', tone: 'neutral' },
  STORAGE_ORPHANS_CLEANED: { label: 'Cleaned orphaned storage objects', category: 'ADMIN', tone: 'warning' },
};

const REASON_LABELS = {
  DOMAIN_NOT_ALLOWED: 'Blocked non-AAU email domain',
  USER_NOT_FOUND: 'Account not registered',
  ACCOUNT_SUSPENDED: 'Account suspended',
  ACCOUNT_INACTIVE: 'Account deactivated',
  NO_ROLE: 'No role assigned',
  GOOGLE_SUBJECT_MISMATCH: 'Google identity mismatch',
  SESSION_EXPIRED: 'Session timed out due to inactivity',
  UNAUTHENTICATED: 'Invalid credentials',
};

export function parseDetailJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function sanitizeAuditDetail(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map((item) => sanitizeAuditDetail(item));
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) continue;
    out[k] = sanitizeAuditDetail(v);
  }
  return out;
}

export function describeAuditEvent(action, detail = null) {
  const code = String(action || '');
  const meta = EVENT_CATALOG[code];
  const fallbackLabel = code
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');

  const isFailed =
    detail?.outcome === 'FAILED' ||
    code === 'AUTH_SIGN_IN_FAILED' ||
    code === 'AUTH_SESSION_EXPIRED' ||
    code === 'EMAIL_DELIVERY_FAILED' ||
    code === 'PAYMENT_REJECTED';

  return {
    label: meta?.label || fallbackLabel || 'Activity recorded',
    category: meta?.category || (AUTH_ACTIONS.includes(code) ? 'AUTH' : 'ADMIN'),
    tone: meta?.tone || (isFailed ? 'danger' : 'info'),
    outcome: isFailed ? 'FAILED' : 'SUCCESS',
  };
}

function buildSafeSummary(action, detail, referenceNo = null, { includeAdminFields = false } = {}) {
  const parts = [];
  if (referenceNo) parts.push(`Ref ${referenceNo}`);
  if (detail?.reasonCode && REASON_LABELS[detail.reasonCode]) {
    parts.push(REASON_LABELS[detail.reasonCode]);
  }
  if (includeAdminFields && detail?.emailDomain) {
    parts.push(`Domain: ${detail.emailDomain}`);
  }
  if (detail?.changedFields && Array.isArray(detail.changedFields) && detail.changedFields.length > 0) {
    parts.push(`Fields: ${detail.changedFields.join(', ')}`);
  }
  if (detail?.reason && typeof detail.reason === 'string') {
    parts.push(detail.reason.slice(0, 120));
  }
  if (detail?.emailType) {
    const emailLabels = {
      FIRST_SIGN_IN_WELCOME: 'First-time welcome email',
      ACCOUNT_REACTIVATED: 'Account reactivated email',
    };
    parts.push(emailLabels[detail.emailType] || String(detail.emailType));
  }
  if (detail?.errorCode) {
    parts.push(`Error: ${String(detail.errorCode).slice(0, 60)}`);
  }
  if (detail?.collapsedAttempts) {
    parts.push(`+${detail.collapsedAttempts} earlier repeat(s)`);
  }
  return parts.join(' · ') || null;
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(headers, rows) {
  const head = headers.map(csvCell).join(',');
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  return `\uFEFF${head}\r\n${body}`;
}

function resolveDateBounds(query = {}) {
  let from = null;
  let to = null;
  const range = String(query.dateRange || '').toLowerCase();
  if (range === '7d' || range === '30d' || range === '90d') {
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - days);
    from = d.toISOString().slice(0, 19).replace('T', ' ');
  } else {
    if (query.from && /^\d{4}-\d{2}-\d{2}/.test(String(query.from))) {
      from = `${String(query.from).slice(0, 10)} 00:00:00`;
    }
    if (query.to && /^\d{4}-\d{2}-\d{2}/.test(String(query.to))) {
      to = `${String(query.to).slice(0, 10)} 23:59:59`;
    }
  }
  return { from, to };
}

/**
 * Guard ensuring a user can NEVER query another user's activity via query parameters.
 */
export function assertSelfActivityScope(auth, query = {}) {
  const candidates = [query.userId, query.actorId, query.user_id, query.actor_id];
  for (const val of candidates) {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      if (Number(val) !== Number(auth.userId)) {
        throw Errors.forbidden(
          ERROR_CODES.FORBIDDEN,
          'You can only view your own activity.'
        );
      }
    }
  }
}

// =========================================================================
// PART 2A: SELF-SCOPED "MY ACTIVITY" (ALL FOUR ROLES)
// =========================================================================

function buildSelfWhere(auth, query = {}) {
  assertSelfActivityScope(auth, query);
  const where = ['al.actor_id = ?'];
  const params = [Number(auth.userId)];

  const { from, to } = resolveDateBounds(query);
  if (from) {
    where.push('al.occurred_at >= ?');
    params.push(from);
  }
  if (to) {
    where.push('al.occurred_at <= ?');
    params.push(to);
  }

  const category = String(query.category || 'ALL').toUpperCase();
  if (category === 'AUTH') {
    where.push(`al.action IN (${AUTH_ACTIONS.map(() => '?').join(',')})`);
    params.push(...AUTH_ACTIONS);
  } else if (category === 'PROFILE') {
    where.push("al.action IN ('PROFILE_UPDATED','PROFILE_PHOTO_UPDATED','MY_ACTIVITY_EXPORTED')");
  } else if (category === 'WORKFLOW') {
    where.push(
      `al.action NOT IN (${[...AUTH_ACTIONS, 'PROFILE_UPDATED', 'PROFILE_PHOTO_UPDATED', 'MY_ACTIVITY_EXPORTED']
        .map(() => '?')
        .join(',')})`
    );
    params.push(...AUTH_ACTIONS, 'PROFILE_UPDATED', 'PROFILE_PHOTO_UPDATED', 'MY_ACTIVITY_EXPORTED');
  }

  return { whereSql: where.join(' AND '), params };
}

export async function getMyActivitySummary(auth, db = getPool()) {
  const uid = Number(auth.userId);

  const [[agg]] = await db.query(
    `SELECT
       SUM(action IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN') AND occurred_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)) AS sign_ins_30d,
       MAX(CASE WHEN action IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN') THEN occurred_at END) AS last_sign_in_at,
       SUM(occurred_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01 00:00:00')) AS actions_this_month,
       COUNT(*) AS total_events
     FROM audit_log
    WHERE actor_id = ?`,
    [uid]
  );

  const [dailyRows] = await db.query(
    `SELECT DATE_FORMAT(occurred_at, '%Y-%m-%d') AS day_key,
            COUNT(*) AS events,
            SUM(action IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN')) AS sign_ins
       FROM audit_log
      WHERE actor_id = ?
        AND occurred_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY)
      GROUP BY day_key
      ORDER BY day_key ASC`,
    [uid]
  );

  return {
    kpis: {
      signIns30d: Number(agg?.sign_ins_30d ?? 0),
      lastSignInAt: agg?.last_sign_in_at ? new Date(agg.last_sign_in_at).toISOString() : null,
      actionsThisMonth: Number(agg?.actions_this_month ?? 0),
      totalEvents: Number(agg?.total_events ?? 0),
    },
    chart: dailyRows.map((r) => ({
      date: r.day_key,
      label: r.day_key.slice(5),
      events: Number(r.events ?? 0),
      signIns: Number(r.sign_ins ?? 0),
    })),
  };
}

export async function listMyActivity(auth, query = {}, db = getPool()) {
  const { whereSql, params } = buildSelfWhere(auth, query);
  const { page, pageSize, offset } = parsePagination(query);

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM audit_log al WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.action, al.entity_type,
            al.request_id, al.detail, cr.reference_no
       FROM audit_log al
       LEFT JOIN clearance_request cr ON cr.request_id = al.request_id
      WHERE ${whereSql}
      ORDER BY al.occurred_at DESC, al.audit_id DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => {
    const rawDetail = parseDetailJson(r.detail);
    const meta = describeAuditEvent(r.action, rawDetail);
    // Privacy rule: user's own "My activity" shows browserSummary only — NEVER IP, NEVER student PII
    return {
      auditId: Number(r.audit_id),
      auditRef: r.audit_ref,
      occurredAt: new Date(r.occurred_at).toISOString(),
      action: r.action,
      label: meta.label,
      category: meta.category,
      tone: meta.tone,
      outcome: meta.outcome,
      browserSummary: rawDetail?.browserSummary ?? null,
      referenceNo: r.reference_no ?? null,
      summary: buildSafeSummary(r.action, rawDetail, r.reference_no, { includeAdminFields: false }),
    };
  });

  const totalNum = Number(total);
  return {
    ...paginatedResult({ page, pageSize, total: totalNum, items }),
    pagination: {
      page,
      pageSize,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    },
  };
}

export async function exportMyActivityCsv(auth, query = {}, db = getPool()) {
  if (auth.primaryRoleCode === ROLE_CODE.STUDENT) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'CSV export is not enabled for student activity views.'
    );
  }
  const { whereSql, params } = buildSelfWhere(auth, query);
  const [rows] = await db.query(
    `SELECT al.audit_ref, al.occurred_at, al.action, al.detail, cr.reference_no
       FROM audit_log al
       LEFT JOIN clearance_request cr ON cr.request_id = al.request_id
      WHERE ${whereSql}
      ORDER BY al.occurred_at DESC, al.audit_id DESC
      LIMIT ?`,
    [...params, MAX_SELF_EXPORT_ROWS]
  );

  const csv = buildCsv(
    ['Time (UTC)', 'Reference', 'Event', 'Category', 'Outcome', 'Browser', 'Summary'],
    rows.map((r) => {
      const d = parseDetailJson(r.detail);
      const meta = describeAuditEvent(r.action, d);
      return [
        new Date(r.occurred_at).toISOString(),
        r.audit_ref,
        meta.label,
        meta.category,
        meta.outcome,
        d?.browserSummary || '',
        buildSafeSummary(r.action, d, r.reference_no, { includeAdminFields: false }) || '',
      ];
    })
  );

  await safeWriteAudit(
    {
      actorId: auth.userId,
      actorRoleCode: auth.primaryRoleCode,
      collegeId: auth.primaryAssignment?.college_id ?? null,
      action: 'MY_ACTIVITY_EXPORTED',
      entityType: 'AUDIT_LOG',
      detail: { outcome: 'SUCCESS', rowCount: rows.length },
    },
    { db }
  );

  return { fileName: 'aau-my-activity.csv', csv };
}

// =========================================================================
// PART 2B: SYSTEM ADMIN GLOBAL AUDIT LOG
// =========================================================================

function buildGlobalWhere(auth, query = {}) {
  const where = ['1=1'];
  const params = [];

  const tab = String(query.tab || 'global').toLowerCase();
  if (tab === 'signins') {
    where.push(`al.action IN (${AUTH_ACTIONS.map(() => '?').join(',')})`);
    params.push(...AUTH_ACTIONS);
  } else if (tab === 'changes') {
    where.push(`al.action NOT IN (${[...AUTH_ACTIONS, 'GLOBAL_AUDIT_VIEWED'].map(() => '?').join(',')})`);
    params.push(...AUTH_ACTIONS, 'GLOBAL_AUDIT_VIEWED');
  } else if (tab === 'mine') {
    where.push('al.actor_id = ?');
    params.push(Number(auth.userId));
  }

  if (query.q && String(query.q).trim()) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(u.full_name LIKE ? OR u.university_email LIKE ? OR al.audit_ref LIKE ? OR al.action LIKE ?)');
    params.push(q, q, q, q);
  }
  if (query.role && query.role !== 'ALL') {
    where.push('al.actor_role_code = ?');
    params.push(String(query.role).trim());
  }
  if (query.collegeId && query.collegeId !== 'ALL') {
    const cid = Number(query.collegeId);
    if (Number.isInteger(cid) && cid > 0) {
      where.push('al.college_id = ?');
      params.push(cid);
    }
  }
  if (query.action && query.action !== 'ALL') {
    where.push('al.action = ?');
    params.push(String(query.action).trim());
  }
  if (query.outcome && query.outcome !== 'ALL') {
    const out = String(query.outcome).toUpperCase();
    if (out === 'FAILED') {
      where.push("(al.action IN ('AUTH_SIGN_IN_FAILED','AUTH_SESSION_EXPIRED','PAYMENT_REJECTED') OR JSON_UNQUOTE(JSON_EXTRACT(al.detail, '$.outcome')) = 'FAILED')");
    } else if (out === 'SUCCESS') {
      where.push("(al.action NOT IN ('AUTH_SIGN_IN_FAILED','AUTH_SESSION_EXPIRED','PAYMENT_REJECTED') AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(al.detail, '$.outcome')), 'SUCCESS') <> 'FAILED')");
    }
  }

  const { from, to } = resolveDateBounds(query);
  if (from) {
    where.push('al.occurred_at >= ?');
    params.push(from);
  }
  if (to) {
    where.push('al.occurred_at <= ?');
    params.push(to);
  }

  return { whereSql: where.join(' AND '), params };
}

const GLOBAL_SORT_MAP = {
  occurredAt: 'al.occurred_at',
  actorName: 'u.full_name',
  action: 'al.action',
  collegeCode: 'c.code',
  entityType: 'al.entity_type',
};

export async function getGlobalAuditOverview(auth, db = getPool()) {
  // Log GLOBAL_AUDIT_VIEWED once per session on first load (not on pagination/filter changes)
  const sessionKey = `${auth.userId}:${auth.expiresAt || 'session'}`;
  if (!viewedSessionKeys.has(sessionKey)) {
    viewedSessionKeys.add(sessionKey);
    if (viewedSessionKeys.size > 1000) viewedSessionKeys.clear();
    await safeWriteAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'GLOBAL_AUDIT_VIEWED',
        entityType: 'AUDIT_LOG',
        detail: { outcome: 'SUCCESS' },
      },
      { db }
    );
  }

  const [[agg]] = await db.query(
    `SELECT
       SUM(action IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN') AND occurred_at >= UTC_DATE()) AS sign_ins_today,
       SUM(action = 'AUTH_SIGN_IN_FAILED' AND occurred_at >= UTC_DATE()) AS failed_sign_ins_today,
       COUNT(DISTINCT CASE WHEN occurred_at >= UTC_DATE() AND actor_id IS NOT NULL THEN actor_id END) AS active_users_today,
       SUM(action NOT IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN','AUTH_SIGN_IN_FAILED','AUTH_SIGN_OUT','AUTH_SESSION_EXPIRED','GLOBAL_AUDIT_VIEWED') AND occurred_at >= UTC_DATE()) AS changes_today,
       COUNT(*) AS total_events
     FROM audit_log`
  );

  const [seriesRows] = await db.query(
    `SELECT DATE_FORMAT(occurred_at, '%Y-%m-%d') AS day_key,
            SUM(action IN ('AUTH_SIGN_IN','AUTH_FIRST_SIGN_IN')) AS sign_ins,
            SUM(action = 'AUTH_SIGN_IN_FAILED') AS failed_sign_ins
       FROM audit_log
      WHERE occurred_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY)
      GROUP BY day_key
      ORDER BY day_key ASC`
  );

  return {
    retentionNotice: 'Permanent append-only ledger (audit records cannot be edited or deleted).',
    kpis: {
      signInsToday: Number(agg?.sign_ins_today ?? 0),
      failedSignInsToday: Number(agg?.failed_sign_ins_today ?? 0),
      activeUsersToday: Number(agg?.active_users_today ?? 0),
      changesToday: Number(agg?.changes_today ?? 0),
      totalEvents: Number(agg?.total_events ?? 0),
    },
    charts: {
      signInsOverTime: seriesRows.map((r) => ({
        date: r.day_key,
        label: r.day_key.slice(5),
        signIns: Number(r.sign_ins ?? 0),
        failedSignIns: Number(r.failed_sign_ins ?? 0),
      })),
    },
  };
}

export async function listGlobalAuditFiltered(auth, query = {}, db = getPool()) {
  const { whereSql, params } = buildGlobalWhere(auth, query);
  const { page, pageSize, offset } = parsePagination(query);
  const sortCol = GLOBAL_SORT_MAP[query.sortBy] || 'al.occurred_at';
  const sortDir = String(query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
       LEFT JOIN college c ON c.college_id = al.college_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.actor_id, al.actor_role_code,
            al.actor_title, al.action, al.entity_type, al.entity_id, al.request_id, al.detail,
            u.full_name AS actor_name, c.code AS college_code, cr.reference_no
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
       LEFT JOIN college c ON c.college_id = al.college_id
       LEFT JOIN clearance_request cr ON cr.request_id = al.request_id
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, al.audit_id DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => {
    const rawDetail = parseDetailJson(r.detail);
    const meta = describeAuditEvent(r.action, rawDetail);
    return {
      auditId: Number(r.audit_id),
      auditRef: r.audit_ref,
      occurredAt: new Date(r.occurred_at).toISOString(),
      actorId: r.actor_id ? Number(r.actor_id) : null,
      actorName: r.actor_name || (rawDetail?.emailDomain ? `External (@${rawDetail.emailDomain})` : 'System'),
      actorRoleCode: r.actor_role_code ?? null,
      collegeCode: r.college_code ?? 'GLOBAL',
      action: r.action,
      label: meta.label,
      category: meta.category,
      tone: meta.tone,
      outcome: meta.outcome,
      entityType: r.entity_type,
      entityId: r.entity_id ? Number(r.entity_id) : null,
      referenceNo: r.reference_no ?? null,
      browserSummary: rawDetail?.browserSummary ?? null,
      maskedIp: rawDetail?.maskedIp ?? null,
      summary: buildSafeSummary(r.action, rawDetail, r.reference_no, { includeAdminFields: true }),
    };
  });

  const totalNum = Number(total);
  return {
    ...paginatedResult({ page, pageSize, total: totalNum, items }),
    pagination: {
      page,
      pageSize,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / pageSize)),
    },
  };
}

export async function getGlobalAuditDetail(auditId, db = getPool()) {
  const id = Number(auditId);
  if (!Number.isInteger(id) || id <= 0) throw Errors.notFound('Audit event not found.');

  const [[r]] = await db.query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.actor_id, al.actor_role_code,
            al.actor_title, al.action, al.entity_type, al.entity_id, al.request_id, al.detail,
            u.full_name AS actor_name, u.university_email AS actor_email,
            c.code AS college_code, c.name_en AS college_name, cr.reference_no
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
       LEFT JOIN college c ON c.college_id = al.college_id
       LEFT JOIN clearance_request cr ON cr.request_id = al.request_id
      WHERE al.audit_id = ?
      LIMIT 1`,
    [id]
  );
  if (!r) throw Errors.notFound('Audit event not found.');

  const safeDetail = sanitizeAuditDetail(parseDetailJson(r.detail));
  const meta = describeAuditEvent(r.action, safeDetail);

  return {
    auditId: Number(r.audit_id),
    auditRef: r.audit_ref,
    occurredAt: new Date(r.occurred_at).toISOString(),
    actorName: r.actor_name || (safeDetail?.emailDomain ? `External (@${safeDetail.emailDomain})` : 'System'),
    actorEmail: r.actor_email ?? null,
    actorRoleCode: r.actor_role_code ?? null,
    collegeCode: r.college_code ?? 'GLOBAL',
    collegeName: r.college_name ?? null,
    action: r.action,
    label: meta.label,
    category: meta.category,
    tone: meta.tone,
    outcome: meta.outcome,
    entityType: r.entity_type,
    entityId: r.entity_id ? Number(r.entity_id) : null,
    referenceNo: r.reference_no ?? null,
    browserSummary: safeDetail?.browserSummary ?? null,
    maskedIp: safeDetail?.maskedIp ?? null,
    emailDomain: safeDetail?.emailDomain ?? null,
    reason: safeDetail?.reason || (safeDetail?.reasonCode ? REASON_LABELS[safeDetail.reasonCode] : null),
    before: safeDetail?.before ?? null,
    after: safeDetail?.after ?? null,
    detail: safeDetail,
  };
}

export async function exportGlobalAuditCsv(auth, query = {}, db = getPool()) {
  const { whereSql, params } = buildGlobalWhere(auth, query);
  const [rows] = await db.query(
    `SELECT al.audit_ref, al.occurred_at, al.actor_role_code, al.action,
            al.entity_type, al.entity_id, al.detail,
            u.full_name AS actor_name, c.code AS college_code, cr.reference_no
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
       LEFT JOIN college c ON c.college_id = al.college_id
       LEFT JOIN clearance_request cr ON cr.request_id = al.request_id
      WHERE ${whereSql}
      ORDER BY al.occurred_at DESC, al.audit_id DESC
      LIMIT ?`,
    [...params, MAX_GLOBAL_EXPORT_ROWS]
  );

  const csv = buildCsv(
    ['Time (UTC)', 'Reference', 'Actor', 'Role', 'Scope', 'Event', 'Outcome', 'Entity', 'Browser', 'Masked IP', 'Summary'],
    rows.map((r) => {
      const d = sanitizeAuditDetail(parseDetailJson(r.detail));
      const meta = describeAuditEvent(r.action, d);
      return [
        new Date(r.occurred_at).toISOString(),
        r.audit_ref,
        r.actor_name || (d?.emailDomain ? `External (@${d.emailDomain})` : 'System'),
        r.actor_role_code || '',
        r.college_code || 'GLOBAL',
        meta.label,
        meta.outcome,
        r.entity_type,
        d?.browserSummary || '',
        d?.maskedIp || '',
        buildSafeSummary(r.action, d, r.reference_no, { includeAdminFields: true }) || '',
      ];
    })
  );

  await safeWriteAudit(
    {
      actorId: auth.userId,
      actorRoleCode: auth.primaryRoleCode,
      action: 'GLOBAL_AUDIT_EXPORTED',
      entityType: 'AUDIT_LOG',
      detail: {
        outcome: 'SUCCESS',
        tab: query.tab || 'global',
        rowCount: rows.length,
        capped: rows.length >= MAX_GLOBAL_EXPORT_ROWS,
      },
    },
    { db }
  );

  return { fileName: `aau-global-audit-${query.tab || 'global'}.csv`, csv };
}

export function resetViewedAuditSessions() {
  viewedSessionKeys.clear();
}
