import {
  COLLEGE_RECORD_STATE,
  ROLE_CODE,
} from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import { writeRequestHistory } from '../../services/historyService.js';
import { notifyOfficeOfficers, notifyUser } from '../../services/notificationService.js';
import { loadLostIdConfig } from '../../engine/payments.js';
import { toRouteDotState } from '../../engine/displayState.js';
import { formatFormNoLabel } from '../forms/service.js';
import { buildVerifyUrl } from '../../services/qrService.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { toMysqlDatetime, relativeDate } from '../../utils/dates.js';
import {
  buildAddisBuckets,
  computeTrend,
  findBucketKeyForDate,
  formatAddisIsoDate,
  parseDashboardDateRange,
} from '../../utils/dateRange.js';
import { configService } from '../../services/configService.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

export function getCallerCollegeId(auth) {
  const collegeId = auth.primaryAssignment?.college_id;
  if (!collegeId) throw Errors.forbidden(ERROR_CODES.FORBIDDEN, 'College assignment required.');
  return Number(collegeId);
}

/**
 * Pure helper enforcing @aau.edu.et institutional domain and FR-042 role separation.
 */
export function assertAauStaffEmail(email, allowedDomain = 'aau.edu.et') {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized.endsWith(`@${allowedDomain}`)) {
    throw Errors.validation(`Officer email must end with @${allowedDomain}.`, [
      { field: 'email', message: `Must be an @${allowedDomain} address.` },
    ]);
  }
  return normalized;
}

export function assertNoAdminRegistrarConflict(existingRoleCodes = [], newRoleCode) {
  const set = new Set(existingRoleCodes);
  if (
    (newRoleCode === ROLE_CODE.REGISTRAR_OFFICER && set.has(ROLE_CODE.COLLEGE_ADMIN)) ||
    (newRoleCode === ROLE_CODE.COLLEGE_ADMIN && set.has(ROLE_CODE.REGISTRAR_OFFICER))
  ) {
    throw Errors.conflict(
      ERROR_CODES.ROLE_COMBINATION_NOT_ALLOWED,
      'College Administrator and Registrar Officer roles cannot be combined (FR-042).'
    );
  }
}

export async function getCollegeDashboard(auth, query = {}, { db = getPool(), now = new Date() } = {}) {
  const collegeId = getCallerCollegeId(auth);
  const range = parseDashboardDateRange(query, { now });

  const [[college]] = await db.query(
    'SELECT college_id, code, name_en, campus FROM college WHERE college_id = ? LIMIT 1',
    [collegeId]
  );
  if (!college) throw Errors.notFound();

  // Current snapshots (strictly scoped to caller's college_id)
  const [[snapReq]] = await db.query(
    `SELECT
       SUM(status = 'IN_REVIEW') AS in_review,
       SUM(status = 'RETURNED') AS returned
      FROM clearance_request
     WHERE college_id = ?`,
    [collegeId]
  );
  const [[overdueRow]] = await db.query(
    `SELECT COUNT(*) AS overdue_cnt
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
      WHERE cr.college_id = ? AND ct.task_status = 'PENDING' AND ct.overdue_at IS NOT NULL`,
    [collegeId]
  );
  const [[newRecRow]] = await db.query(
    "SELECT COUNT(*) AS new_records FROM college_record WHERE college_id = ? AND record_state = 'NEW'",
    [collegeId]
  );

  // Period-filtered completed count & trend (strictly scoped to college_id)
  let completedInPeriod = 0;
  let prevCompleted = null;
  let requestTrend = [];

  const compTimeSql = range.fromSql
    ? ' AND completed_at >= ? AND completed_at < ?'
    : ' AND completed_at IS NOT NULL';
  const compTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

  const subTimeSql = range.fromSql
    ? ' AND submitted_at >= ? AND submitted_at < ?'
    : ' AND submitted_at IS NOT NULL';
  const subTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

  if (!range.isFullyFuture) {
    const [[compRow]] = await db.query(
      `SELECT COUNT(*) AS completed_cnt
         FROM clearance_request
        WHERE college_id = ? AND status = 'COMPLETED'${compTimeSql}`,
      [collegeId, ...compTimeParams]
    );
    completedInPeriod = Number(compRow?.completed_cnt ?? 0);

    if (range.prevFromSql && range.prevToSql) {
      const [[prevComp]] = await db.query(
        `SELECT COUNT(*) AS completed_cnt
           FROM clearance_request
          WHERE college_id = ? AND status = 'COMPLETED' AND completed_at >= ? AND completed_at < ?`,
        [collegeId, range.prevFromSql, range.prevToSql]
      );
      prevCompleted = Number(prevComp?.completed_cnt ?? 0);
    }

    // Real request trend over time for this college (submitted_at vs completed_at in Addis Ababa TZ)
    const [subDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(submitted_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM clearance_request
        WHERE college_id = ?${subTimeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      [collegeId, ...subTimeParams]
    );
    const [compDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(completed_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM clearance_request
        WHERE college_id = ? AND status = 'COMPLETED'${compTimeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      [collegeId, ...compTimeParams]
    );

    const totalSub = subDaily.reduce((s, r) => s + Number(r.cnt || 0), 0);
    const totalComp = compDaily.reduce((s, r) => s + Number(r.cnt || 0), 0);
    if (totalSub > 0 || totalComp > 0) {
      if (range.fromDate) {
        const buckets = buildAddisBuckets(range);
        const byKey = new Map(
          buckets.map((b) => [b.key, { label: b.label, submitted: 0, completed: 0 }])
        );
        for (const r of subDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).submitted += Number(r.cnt || 0);
        }
        for (const r of compDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).completed += Number(r.cnt || 0);
        }
        requestTrend = [...byKey.values()];
      } else {
        const byMonth = new Map();
        for (const r of subDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, submitted: 0, completed: 0 };
          cur.submitted += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        for (const r of compDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, submitted: 0, completed: 0 };
          cur.completed += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        requestTrend = [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, pt]) => pt);
      }
    }
  } else if (range.prevFromSql && range.prevToSql) {
    const [[prevComp]] = await db.query(
      `SELECT COUNT(*) AS completed_cnt
         FROM clearance_request
        WHERE college_id = ? AND status = 'COMPLETED' AND completed_at >= ? AND completed_at < ?`,
      [collegeId, range.prevFromSql, range.prevToSql]
    );
    prevCompleted = Number(prevComp?.completed_cnt ?? 0);
  }

  const completedTrend = computeTrend(completedInPeriod, prevCompleted, range.trendLabel);

  // Office performance: current pending/overdue + period-filtered approved count
  const approvedCond = range.isFullyFuture
    ? '0'
    : range.fromSql
      ? "ct.task_status = 'APPROVED' AND ct.decided_at >= ? AND ct.decided_at < ?"
      : "ct.task_status = 'APPROVED'";
  const officeParams = !range.isFullyFuture && range.fromSql
    ? [range.fromSql, range.toSql, collegeId]
    : [collegeId];

  const [officePerf] = await db.query(
    `SELECT o.office_id, o.title_en, ot.type_code,
            SUM(ct.task_status = 'PENDING') AS pending_cnt,
            SUM(ct.task_status = 'PENDING' AND ct.overdue_at IS NOT NULL) AS overdue_cnt,
            SUM(${approvedCond}) AS approved_cnt
       FROM office o
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
       LEFT JOIN clearance_task ct ON ct.office_id = o.office_id
      WHERE o.college_id = ? AND o.status = 'ACTIVE'
      GROUP BY o.office_id, o.title_en, ot.type_code
      ORDER BY o.title_en`,
    officeParams
  );

  const [recentRecords] = await db.query(
    `SELECT rec.record_id, rec.record_state, rec.created_at,
            cr.request_id, cr.reference_no, ft.name_en AS form_name, u.full_name AS student_name
       FROM college_record rec
       JOIN clearance_request cr ON cr.request_id = rec.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
      WHERE rec.college_id = ? AND rec.record_state = 'NEW'
      ORDER BY rec.created_at DESC
      LIMIT 5`,
    [collegeId]
  );

  // Real College Calendar Events: withdrawal deadline + real return_limit_date + college/university announcements
  const calendarEvents = [];
  const withdrawalDate = await configService.get('deadline.withdrawal_date', { collegeId, db });
  if (withdrawalDate && /^\d{4}-\d{2}-\d{2}/.test(String(withdrawalDate))) {
    calendarEvents.push({
      date: String(withdrawalDate).slice(0, 10),
      title: 'Withdrawal deadline',
    });
  }
  const [returnDeadlines] = await db.query(
    `SELECT DATE_FORMAT(return_limit_date, '%Y-%m-%d') AS due_date, COUNT(*) AS cnt
       FROM clearance_request
      WHERE college_id = ? AND status IN ('IN_REVIEW','RETURNED') AND return_limit_date IS NOT NULL
      GROUP BY due_date
      ORDER BY due_date ASC
      LIMIT 10`,
    [collegeId]
  );
  for (const r of returnDeadlines) {
    calendarEvents.push({
      date: r.due_date,
      title: `Form return cutoff (${Number(r.cnt)} request${Number(r.cnt) === 1 ? '' : 's'})`,
    });
  }
  const [colAnnouncements] = await db.query(
    `SELECT a.publish_at, atxt.title
       FROM announcement a
       JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
      WHERE a.status = 'PUBLISHED' AND a.publish_at IS NOT NULL
        AND (a.scope = 'UNIVERSITY' OR (a.scope = 'COLLEGE' AND a.college_id = ?))
      ORDER BY a.publish_at DESC
      LIMIT 8`,
    [collegeId]
  );
  for (const a of colAnnouncements) {
    calendarEvents.push({
      date: formatAddisIsoDate(a.publish_at),
      title: a.title,
    });
  }

  return {
    period: {
      dateRange: range.dateRange,
      from: range.fromDate,
      to: range.toDate,
      timezone: range.timezone,
      days: range.days,
      isFullyFuture: range.isFullyFuture,
      isPartiallyFuture: range.isPartiallyFuture,
      trendLabel: range.trendLabel,
    },
    college: {
      collegeId: Number(college.college_id),
      code: college.code,
      name: college.name_en,
      campus: college.campus,
    },
    counts: {
      inReview: Number(snapReq?.in_review ?? 0),
      returned: Number(snapReq?.returned ?? 0),
      completed: completedInPeriod,
      overdueTasks: Number(overdueRow?.overdue_cnt ?? 0),
      newRecords: Number(newRecRow?.new_records ?? 0),
    },
    trends: {
      completed: completedTrend,
    },
    officePerformance: officePerf.map((o) => ({
      officeId: Number(o.office_id),
      title: o.title_en,
      officeTypeCode: o.type_code,
      pending: Number(o.pending_cnt ?? 0),
      overdue: Number(o.overdue_cnt ?? 0),
      approved: Number(o.approved_cnt ?? 0),
    })),
    requestTrend,
    calendarEvents,
    recentRecords: recentRecords.map((r) => ({
      recordId: Number(r.record_id),
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      formName: r.form_name,
      studentName: r.student_name,
      recordState: r.record_state,
      createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}

export async function listCollegeRequests(auth, query = {}, { db = getPool() } = {}) {
  const collegeId = getCallerCollegeId(auth);
  const { page, pageSize, offset } = parsePagination(query);

  const where = ["cr.college_id = ? AND cr.status <> 'DRAFT'"];
  const params = [collegeId];
  const tab = String(query.tab || 'ALL').toUpperCase();
  if (tab === 'IN_REVIEW') where.push("cr.status = 'IN_REVIEW'");
  else if (tab === 'RETURNED') where.push("cr.status = 'RETURNED'");
  else if (tab === 'COMPLETED') where.push("cr.status = 'COMPLETED'");
  else if (tab === 'OVERDUE') {
    where.push(
      "EXISTS (SELECT 1 FROM clearance_task ct2 WHERE ct2.request_id = cr.request_id AND ct2.task_status = 'PENDING' AND ct2.overdue_at IS NOT NULL)"
    );
  }

  if (query.q) {
    where.push('(cr.reference_no LIKE ? OR u.full_name LIKE ? OR sp.student_number LIKE ?)');
    params.push(`%${query.q}%`, `%${query.q}%`, `%${query.q}%`);
  }

  if (query.dateRange) {
    const range = parseDashboardDateRange(query);
    if (range.isFullyFuture) {
      where.push('1=0');
    } else if (range.fromSql) {
      const tsCol = tab === 'COMPLETED' ? 'cr.completed_at' : 'cr.submitted_at';
      where.push(`${tsCol} >= ? AND ${tsCol} < ?`);
      params.push(range.fromSql, range.toSql);
    }
  }

  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM clearance_request cr
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT cr.request_id, cr.reference_no, cr.status, cr.submitted_at, cr.updated_at,
            ft.type_code, ft.name_en AS form_name,
            u.full_name AS student_name, sp.student_number,
            COALESCE(o.title_en, ot.default_title_en) AS current_office_title
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       LEFT JOIN clearance_task ct ON ct.task_id = cr.current_task_id
       LEFT JOIN office o ON o.office_id = ct.office_id
       LEFT JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
       LEFT JOIN office_type ot ON ot.office_type_id = ws.office_type_id
      WHERE ${whereSql}
      ORDER BY cr.updated_at DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return paginatedResult({
    page,
    pageSize,
    total: Number(total),
    items: rows.map((r) => ({
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      typeCode: r.type_code,
      formName: r.form_name,
      studentName: r.student_name,
      studentNumber: r.student_number,
      status: r.status,
      currentOfficeTitle: r.current_office_title ?? null,
      submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  });
}

export async function getCollegeRequest(auth, requestId) {
  const collegeId = getCallerCollegeId(auth);
  const db = getPool();

  const [[reqRow]] = await db.query(
    `SELECT cr.*, ft.type_code, ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            u.full_name AS student_name, sp.student_number
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
      WHERE cr.request_id = ? AND cr.college_id = ?
      LIMIT 1`,
    [requestId, collegeId]
  );
  if (!reqRow) throw Errors.notFound();

  const [tasks] = await db.query(
    `SELECT ct.*, o.title_en AS office_title, o.scope_type AS office_scope_type,
            ou.full_name AS assigned_officer_name
       FROM clearance_task ct
       LEFT JOIN office o ON o.office_id = ct.office_id
       LEFT JOIN user_account ou ON ou.user_id = ct.officer_id
      WHERE ct.request_id = ?
      ORDER BY ct.sequence_no`,
    [requestId]
  );

  const [escalations] = await db.query(
    `SELECT te.escalation_id, te.task_id, te.kind, te.note, te.created_at,
            u.full_name AS sent_by_name
       FROM task_escalation te
       JOIN clearance_task ct ON ct.task_id = te.task_id
       LEFT JOIN user_account u ON u.user_id = te.sent_by
      WHERE ct.request_id = ?
      ORDER BY te.created_at DESC`,
    [requestId]
  );

  return {
    requestId: Number(reqRow.request_id),
    referenceNo: reqRow.reference_no,
    typeCode: reqRow.type_code,
    formName: reqRow.form_name,
    formNoLabel: formatFormNoLabel(reqRow.official_form_no, reqRow.form_no_status),
    status: reqRow.status,
    studentName: reqRow.student_name,
    studentNumber: reqRow.student_number,
    submittedAt: reqRow.submitted_at ? new Date(reqRow.submitted_at).toISOString() : null,
    tasks: tasks.map((t) => ({
      taskId: Number(t.task_id),
      sequenceNo: Number(t.sequence_no),
      officeId: t.office_id ? Number(t.office_id) : null,
      officeTitle: t.office_title || 'Skipped stage',
      isCrossCollege: t.office_scope_type === 'CROSS_COLLEGE',
      assignedOfficerName: t.assigned_officer_name ?? null,
      taskStatus: t.task_status,
      state: toRouteDotState(t.task_status),
      overdueAt: t.overdue_at ? new Date(t.overdue_at).toISOString() : null,
      canRemind: t.task_status === 'PENDING',
      canReassign: t.task_status === 'PENDING' && t.office_scope_type !== 'CROSS_COLLEGE',
    })),
    escalations: escalations.map((e) => ({
      escalationId: Number(e.escalation_id),
      taskId: Number(e.task_id),
      kind: e.kind,
      note: e.note ?? null,
      sentByName: e.sent_by_name || 'System',
      createdAt: new Date(e.created_at).toISOString(),
    })),
  };
}

export async function listOverdueTasks(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    `SELECT ct.task_id, ct.request_id, ct.office_id, ct.activated_at, ct.overdue_at,
            cr.reference_no, ft.name_en AS form_name, u.full_name AS student_name,
            o.title_en AS office_title, o.scope_type AS office_scope_type,
            ou.full_name AS assigned_officer_name
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN office o ON o.office_id = ct.office_id
       LEFT JOIN user_account ou ON ou.user_id = ct.officer_id
      WHERE cr.college_id = ? AND ct.task_status = 'PENDING' AND ct.overdue_at IS NOT NULL
      ORDER BY ct.overdue_at ASC`,
    [collegeId]
  );

  return rows.map((r) => ({
    taskId: Number(r.task_id),
    requestId: Number(r.request_id),
    officeId: Number(r.office_id),
    referenceNo: r.reference_no,
    formName: r.form_name,
    studentName: r.student_name,
    officeTitle: r.office_title,
    isCrossCollege: r.office_scope_type === 'CROSS_COLLEGE',
    assignedOfficerName: r.assigned_officer_name ?? null,
    overdueAt: new Date(r.overdue_at).toISOString(),
    canRemind: true,
    canReassign: r.office_scope_type !== 'CROSS_COLLEGE', // FR-047: Kennedy remind-only
  }));
}

export async function remindOfficeTask(auth, taskId, { note = null } = {}) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[task]] = await conn.query(
      `SELECT ct.*, cr.college_id, cr.reference_no
         FROM clearance_task ct
         JOIN clearance_request cr ON cr.request_id = ct.request_id
        WHERE ct.task_id = ? AND cr.college_id = ?
        LIMIT 1`,
      [taskId, collegeId]
    );
    if (!task) throw Errors.notFound();
    if (task.task_status !== 'PENDING') {
      throw Errors.conflict(ERROR_CODES.TASK_NOT_PENDING, 'Only pending tasks can be reminded.');
    }

    await conn.query(
      `INSERT INTO task_escalation (task_id, kind, sent_by, note)
       VALUES (?, 'MANUAL_REMINDER', ?, ?)`,
      [taskId, auth.userId, note]
    );
    await conn.query(
      'UPDATE clearance_task SET reminder_count = reminder_count + 1, reminder_sent_at = ? WHERE task_id = ?',
      [toMysqlDatetime(new Date()), taskId]
    );
    await notifyOfficeOfficers(
      {
        officeId: task.office_id,
        requestId: task.request_id,
        taskId,
        type: 'REMINDER',
        title: `Reminder from College Admin: ${task.reference_no}`,
        body: note || 'Please review this pending clearance task promptly.',
        linkPath: `/office/tasks/${taskId}`,
      },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'TASK_REMINDER_SENT',
        entityType: 'CLEARANCE_TASK',
        entityId: taskId,
        requestId: task.request_id,
        detail: { note },
      },
      { db: conn }
    );

    return { taskId: Number(taskId), reminded: true };
  });
}

export async function reassignCollegeTask(auth, taskId, { officerUserId, note = null }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[task]] = await conn.query(
      `SELECT ct.*, cr.college_id, cr.reference_no, o.scope_type AS office_scope_type
         FROM clearance_task ct
         JOIN clearance_request cr ON cr.request_id = ct.request_id
         JOIN office o ON o.office_id = ct.office_id
        WHERE ct.task_id = ? AND cr.college_id = ?
        FOR UPDATE`,
      [taskId, collegeId]
    );
    if (!task) throw Errors.notFound();
    if (task.office_scope_type === 'CROSS_COLLEGE') {
      throw Errors.forbidden(
        ERROR_CODES.FORBIDDEN,
        'Cross-college tasks (e.g. Kennedy Library) can only be reminded, not reassigned (FR-047).'
      );
    }
    if (task.task_status !== 'PENDING') {
      throw Errors.conflict(ERROR_CODES.TASK_NOT_PENDING, 'Only pending tasks can be reassigned.');
    }

    const [[targetOfficer]] = await conn.query(
      `SELECT ra.user_id FROM role_assignment ra
        WHERE ra.user_id = ? AND ra.office_id = ? AND ra.status = 'ACTIVE'
        LIMIT 1`,
      [officerUserId, task.office_id]
    );
    if (!targetOfficer) {
      throw Errors.validation('Target officer does not belong to this office.', [
        { field: 'officerUserId', message: 'Must be an active officer of the same office.' },
      ]);
    }

    await conn.query('UPDATE clearance_task SET officer_id = ? WHERE task_id = ?', [
      officerUserId,
      taskId,
    ]);
    await conn.query(
      `INSERT INTO task_escalation (task_id, kind, sent_by, notified_user_id, note)
       VALUES (?, 'REASSIGNED', ?, ?, ?)`,
      [taskId, auth.userId, officerUserId, note]
    );
    await notifyUser(
      {
        userId: officerUserId,
        requestId: task.request_id,
        taskId,
        type: 'NEW_TASK',
        title: `Task reassigned to you: ${task.reference_no}`,
        body: note || 'The College Administrator assigned this clearance task to you.',
        linkPath: `/office/tasks/${taskId}`,
      },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'TASK_REASSIGNED',
        entityType: 'CLEARANCE_TASK',
        entityId: taskId,
        requestId: task.request_id,
        detail: { officerUserId, note },
      },
      { db: conn }
    );

    return { taskId: Number(taskId), officerUserId: Number(officerUserId) };
  });
}

export async function listUnassignedTasks(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    `SELECT ct.task_id, ct.request_id, ct.office_id, ct.activated_at,
            cr.reference_no, o.title_en AS office_title, u.full_name AS student_name
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN office o ON o.office_id = ct.office_id
       JOIN user_account u ON u.user_id = cr.student_id
      WHERE cr.college_id = ? AND o.scope_type = 'COLLEGE'
        AND ct.task_status = 'PENDING' AND ct.officer_id IS NULL
      ORDER BY ct.activated_at ASC`,
    [collegeId]
  );
  return rows.map((r) => ({
    taskId: Number(r.task_id),
    requestId: Number(r.request_id),
    officeId: Number(r.office_id),
    referenceNo: r.reference_no,
    officeTitle: r.office_title,
    studentName: r.student_name,
    activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
  }));
}

export async function listCollegeOffices(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    `SELECT o.office_id, o.title_en, o.status, o.department_id,
            ot.office_type_id, ot.type_code, ot.default_title_en,
            d.name_en AS department_name,
            (SELECT COUNT(*) FROM role_assignment ra WHERE ra.office_id = o.office_id AND ra.status = 'ACTIVE') AS officer_count,
            (SELECT COUNT(*) FROM clearance_task ct WHERE ct.office_id = o.office_id AND ct.task_status IN ('PENDING','WAITING')) AS open_tasks
       FROM office o
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
       LEFT JOIN department d ON d.department_id = o.department_id
      WHERE o.college_id = ? AND o.scope_type = 'COLLEGE'
      ORDER BY o.title_en`,
    [collegeId]
  );

  return rows.map((r) => ({
    officeId: Number(r.office_id),
    officeTypeId: Number(r.office_type_id),
    officeTypeCode: r.type_code,
    title: r.title_en,
    departmentId: r.department_id ? Number(r.department_id) : null,
    departmentName: r.department_name ?? null,
    status: r.status,
    officerCount: Number(r.officer_count ?? 0),
    openTasks: Number(r.open_tasks ?? 0),
  }));
}

export async function createCollegeOffice(auth, { officeTypeId, departmentId = null, title }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [ins] = await conn.query(
      `INSERT INTO office (college_id, office_type_id, department_id, title_en, scope_type, status)
       VALUES (?, ?, ?, ?, 'COLLEGE', 'ACTIVE')`,
      [collegeId, officeTypeId, departmentId, title]
    );
    const officeId = Number(ins.insertId);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_CREATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: { title, officeTypeId, departmentId },
      },
      { db: conn }
    );
    return { officeId, title, status: 'ACTIVE' };
  });
}

export async function updateCollegeOffice(auth, officeId, { title }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      "SELECT office_id FROM office WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE' LIMIT 1",
      [officeId, collegeId]
    );
    if (!row) throw Errors.notFound();
    await conn.query('UPDATE office SET title_en = ? WHERE office_id = ?', [title, officeId]);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_UPDATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: { title },
      },
      { db: conn }
    );
    return { officeId: Number(officeId), title };
  });
}

export async function deactivateCollegeOffice(auth, officeId) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      "SELECT office_id FROM office WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE' LIMIT 1",
      [officeId, collegeId]
    );
    if (!row) throw Errors.notFound();

    const [[openRow]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM clearance_task WHERE office_id = ? AND task_status IN ('PENDING','WAITING')",
      [officeId]
    );
    if (Number(openRow.cnt) > 0) {
      throw Errors.conflict(
        ERROR_CODES.OFFICE_HAS_OPEN_TASKS,
        'Cannot deactivate an office while it still has open clearance tasks.'
      );
    }

    await conn.query("UPDATE office SET status = 'INACTIVE' WHERE office_id = ?", [officeId]);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_DEACTIVATED',
        entityType: 'OFFICE',
        entityId: officeId,
      },
      { db: conn }
    );
    return { officeId: Number(officeId), status: 'INACTIVE' };
  });
}

export async function listCollegeStaff(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    `SELECT u.user_id, u.university_email, u.full_name, u.status AS user_status,
            ra.assignment_id, ra.office_id, ra.valid_from, ra.valid_until, ra.status AS assignment_status,
            r.role_code, r.default_title AS role_title,
            o.title_en AS office_title
       FROM role_assignment ra
       JOIN user_account u ON u.user_id = ra.user_id
       JOIN role r ON r.role_id = ra.role_id
       JOIN office o ON o.office_id = ra.office_id
      WHERE ra.college_id = ? AND ra.scope_type = 'OFFICE'
      ORDER BY u.full_name`,
    [collegeId]
  );

  return rows.map((r) => ({
    userId: Number(r.user_id),
    assignmentId: Number(r.assignment_id),
    email: r.university_email,
    fullName: r.full_name,
    roleCode: r.role_code,
    roleTitle: r.role_title,
    officeId: Number(r.office_id),
    officeTitle: r.office_title,
    status: r.assignment_status,
    validUntil: r.valid_until ? String(r.valid_until).slice(0, 10) : null,
  }));
}

export async function createCollegeOfficer(auth, { email, fullName, officeId, validUntil = null }) {
  const collegeId = getCallerCollegeId(auth);
  const normalizedEmail = assertAauStaffEmail(email);

  return withTransaction(async (conn) => {
    const [[office]] = await conn.query(
      `SELECT o.office_id, ot.default_role_id, r.role_code
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE o.office_id = ? AND o.college_id = ? AND o.scope_type = 'COLLEGE' AND o.status = 'ACTIVE'
        LIMIT 1`,
      [officeId, collegeId]
    );
    if (!office) throw Errors.notFound('Office not found in your college.');

    const [[existingUser]] = await conn.query(
      'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
      [normalizedEmail]
    );
    let userId;
    if (existingUser) {
      userId = Number(existingUser.user_id);
      const [existingRoles] = await conn.query(
        `SELECT r.role_code FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
        [userId]
      );
      assertNoAdminRegistrarConflict(
        existingRoles.map((r) => r.role_code),
        office.role_code
      );
    } else {
      const [ins] = await conn.query(
        "INSERT INTO user_account (university_email, full_name, status, language) VALUES (?, ?, 'ACTIVE', 'en')",
        [normalizedEmail, fullName]
      );
      userId = Number(ins.insertId);
    }

    await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, ?, 'ACTIVE')`,
      [userId, office.default_role_id, collegeId, officeId, relativeDate(0), validUntil]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICER_ASSIGNED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: { email: normalizedEmail, officeId, roleCode: office.role_code },
      },
      { db: conn }
    );

    return { userId, email: normalizedEmail, fullName, officeId, roleCode: office.role_code };
  });
}

export async function deactivateCollegeOfficer(auth, userId) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [res] = await conn.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ? AND college_id = ? AND scope_type = 'OFFICE' AND status = 'ACTIVE'",
      [userId, collegeId]
    );
    if (res.affectedRows === 0) throw Errors.notFound();
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICER_DEACTIVATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
      },
      { db: conn }
    );
    return { userId: Number(userId), status: 'INACTIVE' };
  });
}

export async function listCollegeRecords(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const db = getPool();
  const { page, pageSize, offset } = parsePagination(query);

  const where = ['rec.college_id = ?'];
  const params = [collegeId];
  const state = String(query.state || 'ALL').toUpperCase();
  if (state === 'NEW' || state === 'FILED') {
    where.push('rec.record_state = ?');
    params.push(state);
  }
  if (query.q) {
    where.push('(cr.reference_no LIKE ? OR u.full_name LIKE ? OR sp.student_number LIKE ?)');
    params.push(`%${query.q}%`, `%${query.q}%`, `%${query.q}%`);
  }

  const whereSql = where.join(' AND ');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM college_record rec
       JOIN clearance_request cr ON cr.request_id = rec.request_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
      WHERE ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `SELECT rec.record_id, rec.record_state, rec.filed_at, rec.created_at,
            cr.request_id, cr.reference_no, cr.completed_at,
            ft.name_en AS form_name, u.full_name AS student_name, sp.student_number
       FROM college_record rec
       JOIN clearance_request cr ON cr.request_id = rec.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
      WHERE ${whereSql}
      ORDER BY rec.created_at DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return paginatedResult({
    page,
    pageSize,
    total: Number(total),
    items: rows.map((r) => ({
      recordId: Number(r.record_id),
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      formName: r.form_name,
      studentName: r.student_name,
      studentNumber: r.student_number,
      recordState: r.record_state,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      filedAt: r.filed_at ? new Date(r.filed_at).toISOString() : null,
    })),
  });
}

export async function getCollegeRecord(auth, recordId) {
  const collegeId = getCallerCollegeId(auth);
  const [[row]] = await getPool().query(
    `SELECT rec.*, cr.reference_no, cr.status AS request_status, cr.completed_at,
            ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            u.full_name AS student_name, sp.student_number,
            cd.qr_token, cd.pdf_hash, cd.snapshot
       FROM college_record rec
       JOIN clearance_request cr ON cr.request_id = rec.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN student_profile sp ON sp.user_id = cr.student_id
       LEFT JOIN completion_document cd ON cd.request_id = cr.request_id
      WHERE rec.record_id = ? AND rec.college_id = ?
      LIMIT 1`,
    [recordId, collegeId]
  );
  if (!row) throw Errors.notFound();
  const snap = typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;

  return {
    recordId: Number(row.record_id),
    requestId: Number(row.request_id),
    referenceNo: row.reference_no,
    requestStatus: row.request_status,
    recordState: row.record_state,
    formName: row.form_name,
    formNoLabel: formatFormNoLabel(row.official_form_no, row.form_no_status),
    studentName: row.student_name,
    studentNumber: row.student_number,
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    filedAt: row.filed_at ? new Date(row.filed_at).toISOString() : null,
    approvals: snap?.approvals || [],
    verifyUrl: row.qr_token ? buildVerifyUrl(row.qr_token) : null,
    pdfUrl: `/api/v1/requests/${row.request_id}/completion/pdf`,
  };
}

/**
 * Mark a completed college record as FILED (BR-053, DC-15).
 * Never alters clearance_request.status (remains COMPLETED).
 */
export async function markRecordFiled(auth, recordId) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT * FROM college_record WHERE record_id = ? AND college_id = ? FOR UPDATE',
      [recordId, collegeId]
    );
    if (!row) throw Errors.notFound();

    const now = toMysqlDatetime(new Date());
    await conn.query(
      'UPDATE college_record SET record_state = ?, filed_by = ?, filed_at = ? WHERE record_id = ?',
      [COLLEGE_RECORD_STATE.FILED, auth.userId, now, recordId]
    );
    await writeRequestHistory(
      { requestId: row.request_id, eventType: 'FILED', actorUserId: auth.userId },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'COLLEGE_RECORD_FILED',
        entityType: 'COLLEGE_RECORD',
        entityId: recordId,
        requestId: row.request_id,
      },
      { db: conn }
    );

    return { recordId: Number(recordId), recordState: COLLEGE_RECORD_STATE.FILED };
  });
}

export async function getCollegeSettings(auth) {
  const collegeId = getCallerCollegeId(auth);
  const db = getPool();
  const [[college]] = await db.query(
    'SELECT college_id, code, name_en, campus FROM college WHERE college_id = ? LIMIT 1',
    [collegeId]
  );
  if (!college) throw Errors.notFound();
  const lostId = await loadLostIdConfig(collegeId, db);
  return {
    college: {
      collegeId: Number(college.college_id),
      code: college.code,
      name: college.name_en,
      campus: college.campus,
    },
    lostId,
  };
}

export async function updateCollegeSettings(auth, body) {
  const collegeId = getCallerCollegeId(auth);
  await withTransaction(async (conn) => {
    const pairs = [
      ['lost_id.fee_amount', body.lostIdFeeAmount],
      ['lost_id.payment_account', body.lostIdPaymentAccount],
      ['lost_id.payment_instructions_en', body.lostIdPaymentInstructions],
    ];
    for (const [key, val] of pairs) {
      if (val === undefined) continue;
      await conn.query(
        `INSERT INTO system_configuration (config_key, scope_type, college_id, value_json, updated_by)
         VALUES (?, 'COLLEGE', ?, CAST(? AS JSON), ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_by = VALUES(updated_by)`,
        [key, collegeId, JSON.stringify({ value: val }), auth.userId]
      );
    }
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'COLLEGE_SETTINGS_UPDATED',
        entityType: 'COLLEGE',
        entityId: collegeId,
        detail: body,
      },
      { db: conn }
    );
  });
  return getCollegeSettings(auth);
}

export async function listCollegeAudit(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const db = getPool();
  const { page, pageSize, offset } = parsePagination(query);

  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM audit_log WHERE college_id = ?',
    [collegeId]
  );
  const [rows] = await db.query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.actor_role_code, al.actor_title,
            al.action, al.entity_type, al.entity_id, al.detail, u.full_name AS actor_name
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
      WHERE al.college_id = ?
      ORDER BY al.occurred_at DESC
      LIMIT ? OFFSET ?`,
    [collegeId, pageSize, offset]
  );

  return paginatedResult({
    page,
    pageSize,
    total: Number(total),
    items: rows.map((r) => ({
      auditId: Number(r.audit_id),
      auditRef: r.audit_ref,
      occurredAt: new Date(r.occurred_at).toISOString(),
      actorName: r.actor_name || 'System',
      actorRoleCode: r.actor_role_code ?? null,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id ? Number(r.entity_id) : null,
      detail: typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail ?? null,
    })),
  });
}

export async function listCollegeDepartments(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    'SELECT department_id, name_en FROM department WHERE college_id = ? ORDER BY name_en',
    [collegeId]
  );
  return rows.map((d) => ({ departmentId: Number(d.department_id), name: d.name_en }));
}
