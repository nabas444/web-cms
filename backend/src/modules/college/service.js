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
import {
  isExplicitPagination,
  parsePagination,
  paginatedResult,
} from '../../utils/pagination.js';
import { toMysqlDatetime, relativeDate } from '../../utils/dates.js';
import {
  buildAddisBuckets,
  computeTrend,
  findBucketKeyForDate,
  formatAddisIsoDate,
  parseDashboardDateRange,
} from '../../utils/dateRange.js';
import { configService } from '../../services/configService.js';
import {
  assertOfficeNotStranded,
  assertOfficerMatchesTargetOfficeType,
  releaseOfficerOpenTasksToPool,
} from '../../services/officeAssignmentRules.js';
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
      'College Administrator and Registrar Officer roles cannot be combined.'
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

export async function listOverdueTasks(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 100,
    maxPageSize: 100,
  });
  const fromClause = `
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
       JOIN office o ON o.office_id = ct.office_id
       LEFT JOIN user_account ou ON ou.user_id = ct.officer_id
      WHERE cr.college_id = ? AND ct.task_status = 'PENDING' AND ct.overdue_at IS NOT NULL`;
  const [rows] = await getPool().query(
    `SELECT ct.task_id, ct.request_id, ct.office_id, ct.activated_at, ct.overdue_at,
            cr.reference_no, ft.name_en AS form_name, u.full_name AS student_name,
            o.title_en AS office_title, o.scope_type AS office_scope_type,
            ou.full_name AS assigned_officer_name
      ${fromClause}
      ORDER BY ct.overdue_at ASC
      LIMIT ? OFFSET ?`,
    [collegeId, pageSize, offset]
  );

  const items = rows.map((r) => ({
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

  if (explicit) {
    const [[countRow]] = await getPool().query(`SELECT COUNT(*) AS total ${fromClause}`, [collegeId]);
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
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
        'Cross-college tasks (e.g. Kennedy Library) can only be reminded, not reassigned.'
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

export async function listUnassignedTasks(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 100,
    maxPageSize: 100,
  });
  const fromClause = `
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN office o ON o.office_id = ct.office_id
       JOIN user_account u ON u.user_id = cr.student_id
      WHERE cr.college_id = ? AND o.scope_type = 'COLLEGE'
        AND ct.task_status = 'PENDING' AND ct.officer_id IS NULL`;
  const [rows] = await getPool().query(
    `SELECT ct.task_id, ct.request_id, ct.office_id, ct.activated_at,
            cr.reference_no, o.title_en AS office_title, u.full_name AS student_name
      ${fromClause}
      ORDER BY ct.activated_at ASC
      LIMIT ? OFFSET ?`,
    [collegeId, pageSize, offset]
  );
  const items = rows.map((r) => ({
    taskId: Number(r.task_id),
    requestId: Number(r.request_id),
    officeId: Number(r.office_id),
    referenceNo: r.reference_no,
    officeTitle: r.office_title,
    studentName: r.student_name,
    activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
  }));
  if (explicit) {
    const [[countRow]] = await getPool().query(`SELECT COUNT(*) AS total ${fromClause}`, [collegeId]);
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function listCollegeOffices(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 100,
    maxPageSize: 100,
  });
  const [rows] = await getPool().query(
    `SELECT o.office_id, o.title_en, o.status, o.is_locked_by_admin,
            o.deactivated_reason, o.department_id, o.effective_from,
            ot.office_type_id, ot.type_code, ot.default_title_en,
            d.name_en AS department_name,
            (SELECT COUNT(*) FROM role_assignment ra WHERE ra.office_id = o.office_id AND ra.status = 'ACTIVE') AS officer_count,
            (SELECT COUNT(*) FROM clearance_task ct WHERE ct.office_id = o.office_id AND ct.task_status IN ('PENDING','WAITING')) AS open_tasks
       FROM office o
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
       LEFT JOIN department d ON d.department_id = o.department_id
      WHERE o.college_id = ? AND o.scope_type = 'COLLEGE'
      ORDER BY o.title_en
      LIMIT ? OFFSET ?`,
    [collegeId, pageSize, offset]
  );

  const items = rows.map((r) => ({
    officeId: Number(r.office_id),
    officeTypeId: Number(r.office_type_id),
    officeTypeCode: r.type_code,
    title: r.title_en,
    departmentId: r.department_id ? Number(r.department_id) : null,
    departmentName: r.department_name ?? null,
    status: r.status,
    isLockedByAdmin: Boolean(r.is_locked_by_admin),
    deactivatedReason: r.deactivated_reason ?? null,
    effectiveFrom: r.effective_from ? String(r.effective_from).slice(0, 10) : null,
    officerCount: Number(r.officer_count ?? 0),
    openTasks: Number(r.open_tasks ?? 0),
  }));

  if (explicit) {
    const [[countRow]] = await getPool().query(
      "SELECT COUNT(*) AS total FROM office o WHERE o.college_id = ? AND o.scope_type = 'COLLEGE'",
      [collegeId]
    );
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function createCollegeOffice(auth, { officeTypeId, departmentId = null, title }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[ot]] = await conn.query(
      'SELECT office_type_id, type_code, default_title_en FROM office_type WHERE office_type_id = ? LIMIT 1',
      [officeTypeId]
    );
    if (!ot) {
      throw Errors.validation('Selected office type does not exist.', [
        { field: 'officeTypeId', message: 'Invalid office type.' },
      ]);
    }

    let resolvedDeptId = null;
    if (departmentId) {
      const [[dept]] = await conn.query(
        'SELECT department_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
        [departmentId, collegeId]
      );
      if (!dept) {
        throw Errors.notFound('Department not found in your college.');
      }
      resolvedDeptId = Number(dept.department_id);
    }

    const cleanTitle = String(title || '').trim();
    const [[dupOffice]] = await conn.query(
      `SELECT office_id
         FROM office
        WHERE college_id = ?
          AND office_type_id = ?
          AND COALESCE(department_id, 0) = COALESCE(?, 0)
          AND LOWER(TRIM(title_en)) = LOWER(?)
        LIMIT 1`,
      [collegeId, officeTypeId, resolvedDeptId, cleanTitle]
    );
    if (dupOffice) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `An office named "${cleanTitle}" already exists for this office type and department.`,
        [{ field: 'title', message: 'Duplicate office in this college.' }]
      );
    }

    const effectiveFrom = relativeDate(0);
    const [ins] = await conn.query(
      `INSERT INTO office
         (college_id, office_type_id, department_id, title_en, scope_type, status, is_locked_by_admin, effective_from, created_by)
       VALUES (?, ?, ?, ?, 'COLLEGE', 'ACTIVE', 0, ?, ?)`,
      [collegeId, officeTypeId, resolvedDeptId, cleanTitle, effectiveFrom, auth.userId]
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
        detail: {
          before: null,
          after: {
            officeId,
            collegeId,
            officeTypeId,
            officeTypeCode: ot.type_code,
            departmentId: resolvedDeptId,
            title,
            status: 'ACTIVE',
            isLockedByAdmin: false,
            effectiveFrom,
          },
        },
      },
      { db: conn }
    );
    return {
      officeId,
      officeTypeId,
      officeTypeCode: ot.type_code,
      departmentId: resolvedDeptId,
      title,
      status: 'ACTIVE',
      isLockedByAdmin: false,
      effectiveFrom,
    };
  });
}

export async function updateCollegeOffice(auth, officeId, { title, departmentId }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT office_id, college_id, office_type_id, department_id, title_en, status, is_locked_by_admin
         FROM office
        WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE'
        LIMIT 1`,
      [officeId, collegeId]
    );
    if (!row) throw Errors.notFound();
    if (Number(row.is_locked_by_admin) === 1) {
      throw Errors.forbidden(
        'OFFICE_LOCKED_BY_SYSTEM_ADMIN',
        'This office is managed or locked by the System Administrator and cannot be edited by a College Administrator.'
      );
    }

    let nextDeptId = row.department_id ? Number(row.department_id) : null;
    if (departmentId !== undefined) {
      if (departmentId === null) {
        nextDeptId = null;
      } else {
        const [[dept]] = await conn.query(
          'SELECT department_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
          [departmentId, collegeId]
        );
        if (!dept) throw Errors.notFound('Department not found in your college.');
        nextDeptId = Number(dept.department_id);
      }
    }

    const cleanTitle = String(title || '').trim();
    const [[dupOffice]] = await conn.query(
      `SELECT office_id
         FROM office
        WHERE college_id = ?
          AND office_type_id = ?
          AND COALESCE(department_id, 0) = COALESCE(?, 0)
          AND LOWER(TRIM(title_en)) = LOWER(?)
          AND office_id <> ?
        LIMIT 1`,
      [collegeId, row.office_type_id, nextDeptId, cleanTitle, officeId]
    );
    if (dupOffice) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `An office named "${cleanTitle}" already exists for this office type and department.`,
        [{ field: 'title', message: 'Duplicate office in this college.' }]
      );
    }

    await conn.query(
      'UPDATE office SET title_en = ?, department_id = ? WHERE office_id = ?',
      [cleanTitle, nextDeptId, officeId]
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_UPDATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: {
          before: {
            title: row.title_en,
            departmentId: row.department_id ? Number(row.department_id) : null,
            status: row.status,
          },
          after: {
            title,
            departmentId: nextDeptId,
            status: row.status,
          },
        },
      },
      { db: conn }
    );
    return { officeId: Number(officeId), title, departmentId: nextDeptId };
  });
}

export async function deactivateCollegeOffice(auth, officeId, { reason }) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT office_id, title_en, status, is_locked_by_admin
         FROM office
        WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE'
        LIMIT 1`,
      [officeId, collegeId]
    );
    if (!row) throw Errors.notFound();
    if (Number(row.is_locked_by_admin) === 1) {
      throw Errors.forbidden(
        'OFFICE_LOCKED_BY_SYSTEM_ADMIN',
        'This office is managed or locked by the System Administrator and cannot be deactivated by a College Administrator.'
      );
    }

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

    await conn.query(
      "UPDATE office SET status = 'INACTIVE', deactivated_by = ?, deactivated_reason = ? WHERE office_id = ?",
      [auth.userId, reason, officeId]
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_DEACTIVATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: {
          reason,
          before: { title: row.title_en, status: row.status },
          after: { title: row.title_en, status: 'INACTIVE', deactivatedReason: reason },
        },
      },
      { db: conn }
    );
    return { officeId: Number(officeId), status: 'INACTIVE', deactivatedReason: reason };
  });
}

export async function reactivateCollegeOffice(auth, officeId) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT office_id, title_en, status, is_locked_by_admin, deactivated_reason
         FROM office
        WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE'
        LIMIT 1`,
      [officeId, collegeId]
    );
    if (!row) throw Errors.notFound();
    if (Number(row.is_locked_by_admin) === 1) {
      throw Errors.forbidden(
        'OFFICE_LOCKED_BY_SYSTEM_ADMIN',
        'This office was locked or deactivated by the System Administrator and cannot be reactivated by a College Administrator.'
      );
    }

    await conn.query(
      "UPDATE office SET status = 'ACTIVE', deactivated_by = NULL, deactivated_reason = NULL WHERE office_id = ?",
      [officeId]
    );
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICE_REACTIVATED',
        entityType: 'OFFICE',
        entityId: officeId,
        detail: {
          before: {
            title: row.title_en,
            status: row.status,
            deactivatedReason: row.deactivated_reason ?? null,
          },
          after: { title: row.title_en, status: 'ACTIVE', deactivatedReason: null },
        },
      },
      { db: conn }
    );
    return { officeId: Number(officeId), status: 'ACTIVE' };
  });
}

export async function listCollegeStaff(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 100,
    maxPageSize: 100,
  });
  const [rows] = await getPool().query(
    `SELECT u.user_id, u.university_email, u.full_name, u.status AS user_status,
            u.photo_file_id,
            ra.assignment_id, ra.office_id, ra.valid_from, ra.valid_until, ra.status AS assignment_status,
            r.role_code, r.default_title AS role_title,
            o.title_en AS office_title, o.is_locked_by_admin AS office_locked,
            o.office_type_id, ot.type_code AS office_type_code
       FROM role_assignment ra
       JOIN user_account u ON u.user_id = ra.user_id
       JOIN role r ON r.role_id = ra.role_id
       JOIN office o ON o.office_id = ra.office_id
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
      WHERE ra.college_id = ? AND ra.scope_type = 'OFFICE'
      ORDER BY ra.status = 'ACTIVE' DESC, u.full_name ASC
      LIMIT ? OFFSET ?`,
    [collegeId, pageSize, offset]
  );

  const items = rows.map((r) => ({
    userId: Number(r.user_id),
    assignmentId: Number(r.assignment_id),
    email: r.university_email,
    fullName: r.full_name,
    userStatus: r.user_status,
    photoUrl: r.photo_file_id ? `/api/v1/files/${Number(r.photo_file_id)}` : null,
    roleCode: r.role_code,
    roleTitle: r.role_title,
    officeId: Number(r.office_id),
    officeTitle: r.office_title,
    officeTypeId: Number(r.office_type_id),
    officeTypeCode: r.office_type_code,
    officeLocked: Boolean(r.office_locked),
    status: r.assignment_status,
    validUntil: r.valid_until ? String(r.valid_until).slice(0, 10) : null,
  }));

  if (explicit) {
    const [[countRow]] = await getPool().query(
      "SELECT COUNT(*) AS total FROM role_assignment ra WHERE ra.college_id = ? AND ra.scope_type = 'OFFICE'",
      [collegeId]
    );
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

/**
 * Lists existing officer accounts eligible for assignment by this College Administrator:
 * - Must already exist in user_account with ACTIVE or INVITED status (College Admin NEVER creates accounts)
 * - Must NOT be a Student or System Admin
 * - Must belong to this college (has an OFFICE role_assignment in this college, active or inactive)
 *   and must NOT hold an active assignment in another college.
 */
export async function listEligibleCollegeOfficers(auth) {
  const collegeId = getCallerCollegeId(auth);
  const [rows] = await getPool().query(
    `SELECT DISTINCT u.user_id, u.university_email, u.full_name, u.status AS user_status, u.photo_file_id
       FROM user_account u
       JOIN role_assignment ra_own
         ON ra_own.user_id = u.user_id
        AND ra_own.college_id = ?
        AND ra_own.scope_type = 'OFFICE'
      WHERE u.status IN ('ACTIVE', 'INVITED')
        AND NOT EXISTS (
          SELECT 1 FROM student_profile sp WHERE sp.user_id = u.user_id
        )
        AND NOT EXISTS (
          SELECT 1
            FROM role_assignment ra_sys
            JOIN role r_sys ON r_sys.role_id = ra_sys.role_id
           WHERE ra_sys.user_id = u.user_id
             AND ra_sys.status = 'ACTIVE'
             AND r_sys.role_code IN ('ROLE_SYSTEM_ADMIN', 'ROLE_STUDENT')
        )
        AND NOT EXISTS (
          SELECT 1
            FROM role_assignment ra_other
           WHERE ra_other.user_id = u.user_id
             AND ra_other.status = 'ACTIVE'
             AND ra_other.college_id IS NOT NULL
             AND ra_other.college_id <> ?
        )
      ORDER BY u.full_name ASC`,
    [collegeId, collegeId]
  );

  return rows.map((r) => ({
    userId: Number(r.user_id),
    email: r.university_email,
    fullName: r.full_name,
    userStatus: r.user_status,
    photoUrl: r.photo_file_id ? `/api/v1/files/${Number(r.photo_file_id)}` : null,
  }));
}

/**
 * Assigns an EXISTING officer account belonging to this college to an active office of this college.
 * Never creates a user account (BR-007 amendment).
 */
export async function assignExistingCollegeOfficer(auth, { userId, officeId, validUntil = null }) {
  const collegeId = getCallerCollegeId(auth);

  return withTransaction(async (conn) => {
    const [[office]] = await conn.query(
      `SELECT o.office_id, o.title_en, o.status, ot.default_role_id, r.role_code
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE o.office_id = ? AND o.college_id = ? AND o.scope_type = 'COLLEGE' AND o.status = 'ACTIVE'
        LIMIT 1`,
      [officeId, collegeId]
    );
    if (!office) throw Errors.notFound('Active office not found in your college.');

    const [[user]] = await conn.query(
      'SELECT user_id, university_email, full_name, status FROM user_account WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (!user) throw Errors.notFound('Officer account not found.');
    if (!['ACTIVE', 'INVITED'].includes(user.status)) {
      throw Errors.validation('Cannot assign a suspended or deactivated user account.');
    }

    const [[studentRow]] = await conn.query(
      'SELECT user_id FROM student_profile WHERE user_id = ? LIMIT 1',
      [userId]
    );
    if (studentRow) {
      throw Errors.forbidden(
        ERROR_CODES.FORBIDDEN,
        'Student accounts cannot be assigned to clearing offices by a College Administrator.'
      );
    }

    const [allAssignments] = await conn.query(
      `SELECT ra.assignment_id, ra.college_id, ra.office_id, ra.scope_type, ra.status, r.role_code
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.user_id = ?`,
      [userId]
    );

    const activeRoles = allAssignments
      .filter((a) => a.status === 'ACTIVE')
      .map((a) => a.role_code);
    if (activeRoles.includes(ROLE_CODE.SYSTEM_ADMIN) || activeRoles.includes(ROLE_CODE.STUDENT)) {
      throw Errors.forbidden(
        ERROR_CODES.FORBIDDEN,
        'Only existing officer accounts belonging to your college can be assigned.'
      );
    }

    const hasOtherCollegeActive = allAssignments.some(
      (a) => a.status === 'ACTIVE' && a.college_id !== null && Number(a.college_id) !== collegeId
    );
    const belongsToThisCollege = allAssignments.some(
      (a) => a.scope_type === 'OFFICE' && Number(a.college_id) === collegeId
    );
    if (hasOtherCollegeActive || !belongsToThisCollege) {
      throw Errors.forbidden(
        ERROR_CODES.FORBIDDEN,
        'Only existing officers belonging to your college can be assigned to its offices.'
      );
    }

    assertNoAdminRegistrarConflict(activeRoles, office.role_code);

    const alreadyAssigned = allAssignments.some(
      (a) => a.status === 'ACTIVE' && Number(a.office_id) === Number(officeId)
    );
    if (alreadyAssigned) {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        'This officer is already actively assigned to that office.'
      );
    }

    const beforeActiveOfficeIds = allAssignments
      .filter((a) => a.status === 'ACTIVE' && a.office_id)
      .map((a) => Number(a.office_id));

    const [ins] = await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, ?, 'ACTIVE', ?)`,
      [userId, office.default_role_id, collegeId, officeId, relativeDate(0), validUntil, auth.userId]
    );
    const assignmentId = Number(ins.insertId);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICER_ASSIGNED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: assignmentId,
        detail: {
          targetUserId: Number(userId),
          email: user.university_email,
          officeId: Number(officeId),
          officeTitle: office.title_en,
          roleCode: office.role_code,
          before: { activeOfficeIds: beforeActiveOfficeIds },
          after: {
            assignmentId,
            activeOfficeIds: [...beforeActiveOfficeIds, Number(officeId)],
            validUntil,
          },
        },
      },
      { db: conn }
    );

    return {
      assignmentId,
      userId: Number(userId),
      email: user.university_email,
      fullName: user.full_name,
      officeId: Number(officeId),
      officeTitle: office.title_en,
      roleCode: office.role_code,
      validUntil,
      status: 'ACTIVE',
    };
  });
}

export async function removeCollegeOfficerAssignment(
  auth,
  assignmentId,
  { reason = null, replacementUserId = null } = {}
) {
  const collegeId = getCallerCollegeId(auth);
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT ra.assignment_id, ra.user_id, ra.office_id, ra.role_id, ra.status,
              u.university_email, o.title_en AS office_title, o.office_type_id,
              ot.default_role_id, r.role_code
         FROM role_assignment ra
         JOIN user_account u ON u.user_id = ra.user_id
         JOIN office o ON o.office_id = ra.office_id
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.assignment_id = ?
          AND ra.college_id = ?
          AND ra.scope_type = 'OFFICE'
        LIMIT 1
        FOR UPDATE`,
      [assignmentId, collegeId]
    );
    if (!row) throw Errors.notFound();
    if (row.status !== 'ACTIVE') {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Assignment is already inactive.');
    }

    const repId = replacementUserId ? Number(replacementUserId) : null;
    if (repId && repId === Number(row.user_id)) {
      throw Errors.validation('Replacement officer must be a different user.');
    }

    await assertOfficeNotStranded(conn, Number(row.office_id), {
      excludingAssignmentId: Number(assignmentId),
      replacementUserId: repId,
    });

    let replacementAssignmentId = null;
    if (repId) {
      const [[repUser]] = await conn.query(
        'SELECT user_id, university_email, status FROM user_account WHERE user_id = ? LIMIT 1',
        [repId]
      );
      if (!repUser || repUser.status !== 'ACTIVE') {
        throw Errors.validation('Replacement officer must be an active user account.');
      }
      const [repAssignments] = await conn.query(
        `SELECT ra.college_id, ra.office_id, ra.scope_type, ra.status, r.role_code
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ?`,
        [repId]
      );
      const repActiveRoles = repAssignments.filter((a) => a.status === 'ACTIVE').map((a) => a.role_code);
      const repBelongs = repAssignments.some(
        (a) => a.scope_type === 'OFFICE' && Number(a.college_id) === collegeId
      );
      const repOtherCollege = repAssignments.some(
        (a) => a.status === 'ACTIVE' && a.college_id !== null && Number(a.college_id) !== collegeId
      );
      if (
        !repBelongs ||
        repOtherCollege ||
        repActiveRoles.includes(ROLE_CODE.SYSTEM_ADMIN) ||
        repActiveRoles.includes(ROLE_CODE.STUDENT)
      ) {
        throw Errors.forbidden(
          ERROR_CODES.FORBIDDEN,
          'Replacement officer must be an existing officer belonging to your college.'
        );
      }
      assertNoAdminRegistrarConflict(repActiveRoles, row.role_code);

      const alreadyInOffice = repAssignments.some(
        (a) => a.status === 'ACTIVE' && Number(a.office_id) === Number(row.office_id)
      );
      if (!alreadyInOffice) {
        const [insRep] = await conn.query(
          `INSERT INTO role_assignment
             (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
           VALUES (?, ?, 'OFFICE', ?, ?, ?, NULL, 'ACTIVE', ?)`,
          [repId, row.default_role_id, collegeId, row.office_id, relativeDate(0), auth.userId]
        );
        replacementAssignmentId = Number(insRep.insertId);
      }
    }

    const releasedTasks = await releaseOfficerOpenTasksToPool(conn, {
      officeId: Number(row.office_id),
      userId: Number(row.user_id),
    });

    await conn.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE assignment_id = ?",
      [assignmentId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICER_UNASSIGNED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: Number(assignmentId),
        detail: {
          targetUserId: Number(row.user_id),
          email: row.university_email,
          officeId: Number(row.office_id),
          officeTitle: row.office_title,
          roleCode: row.role_code,
          reason: reason || null,
          replacementUserId: repId,
          replacementAssignmentId,
          releasedTasksToPool: releasedTasks,
          before: { status: 'ACTIVE', officeId: Number(row.office_id) },
          after: { status: 'INACTIVE', officeId: Number(row.office_id) },
        },
      },
      { db: conn }
    );

    return {
      assignmentId: Number(assignmentId),
      userId: Number(row.user_id),
      status: 'INACTIVE',
      replacementAssignmentId,
      releasedTasksToPool: releasedTasks,
    };
  });
}

/**
 * Atomically moves an active college officer to another active office of the SAME office type
 * within the same college. Enforces office-type matching, strand guard, and office-pool fallback.
 */
export async function moveCollegeOfficerAssignment(
  auth,
  assignmentId,
  { targetOfficeId, validUntil = null, replacementUserId = null, reason = null }
) {
  const collegeId = getCallerCollegeId(auth);

  return withTransaction(async (conn) => {
    const [[source]] = await conn.query(
      `SELECT ra.assignment_id, ra.user_id, ra.office_id, ra.role_id, ra.status,
              u.university_email, u.full_name, u.status AS user_status,
              o.title_en AS office_title, o.office_type_id AS source_office_type_id,
              r.role_code
         FROM role_assignment ra
         JOIN user_account u ON u.user_id = ra.user_id
         JOIN office o ON o.office_id = ra.office_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.assignment_id = ?
          AND ra.college_id = ?
          AND ra.scope_type = 'OFFICE'
        LIMIT 1
        FOR UPDATE`,
      [assignmentId, collegeId]
    );
    if (!source) throw Errors.notFound('Officer assignment not found in your college.');
    if (source.status !== 'ACTIVE') {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Only active assignments can be moved.');
    }
    if (Number(source.office_id) === Number(targetOfficeId)) {
      throw Errors.validation('Officer is already assigned to that office.');
    }

    const [[targetOffice]] = await conn.query(
      `SELECT o.office_id, o.title_en, o.status, o.office_type_id, ot.default_role_id, r.role_code
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role r ON r.role_id = ot.default_role_id
        WHERE o.office_id = ? AND o.college_id = ? AND o.scope_type = 'COLLEGE' AND o.status = 'ACTIVE'
        LIMIT 1`,
      [targetOfficeId, collegeId]
    );
    if (!targetOffice) {
      throw Errors.notFound('Target active office not found in your college.');
    }

    assertOfficerMatchesTargetOfficeType({
      sourceOfficeTypeId: source.source_office_type_id,
      sourceRoleId: source.role_id,
      targetOfficeTypeId: targetOffice.office_type_id,
      targetRoleId: targetOffice.default_role_id,
    });

    const [[dupTarget]] = await conn.query(
      `SELECT assignment_id FROM role_assignment
        WHERE user_id = ? AND office_id = ? AND status = 'ACTIVE' LIMIT 1`,
      [source.user_id, targetOfficeId]
    );
    if (dupTarget) {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Officer is already actively assigned to that office.');
    }

    const repId = replacementUserId ? Number(replacementUserId) : null;
    if (repId && repId === Number(source.user_id)) {
      throw Errors.validation('Replacement officer must be a different user.');
    }

    await assertOfficeNotStranded(conn, Number(source.office_id), {
      excludingAssignmentId: Number(assignmentId),
      replacementUserId: repId,
    });

    let replacementAssignmentId = null;
    if (repId) {
      const [[repUser]] = await conn.query(
        'SELECT user_id, status FROM user_account WHERE user_id = ? LIMIT 1',
        [repId]
      );
      if (!repUser || repUser.status !== 'ACTIVE') {
        throw Errors.validation('Replacement officer must be an active user account.');
      }
      const [repAssignments] = await conn.query(
        `SELECT ra.college_id, ra.office_id, ra.scope_type, ra.status, r.role_code
           FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ?`,
        [repId]
      );
      const repActiveRoles = repAssignments.filter((a) => a.status === 'ACTIVE').map((a) => a.role_code);
      const repBelongs = repAssignments.some(
        (a) => a.scope_type === 'OFFICE' && Number(a.college_id) === collegeId
      );
      const repOtherCollege = repAssignments.some(
        (a) => a.status === 'ACTIVE' && a.college_id !== null && Number(a.college_id) !== collegeId
      );
      if (
        !repBelongs ||
        repOtherCollege ||
        repActiveRoles.includes(ROLE_CODE.SYSTEM_ADMIN) ||
        repActiveRoles.includes(ROLE_CODE.STUDENT)
      ) {
        throw Errors.forbidden(
          ERROR_CODES.FORBIDDEN,
          'Replacement officer must be an existing officer belonging to your college.'
        );
      }
      assertNoAdminRegistrarConflict(repActiveRoles, source.role_code);

      const [insRep] = await conn.query(
        `INSERT INTO role_assignment
           (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
         VALUES (?, ?, 'OFFICE', ?, ?, ?, NULL, 'ACTIVE', ?)`,
        [repId, source.role_id, collegeId, source.office_id, relativeDate(0), auth.userId]
      );
      replacementAssignmentId = Number(insRep.insertId);
    }

    const releasedTasks = await releaseOfficerOpenTasksToPool(conn, {
      officeId: Number(source.office_id),
      userId: Number(source.user_id),
    });

    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE assignment_id = ?", [
      assignmentId,
    ]);

    const [ins] = await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, valid_until, status, created_by)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, ?, 'ACTIVE', ?)`,
      [
        source.user_id,
        targetOffice.default_role_id,
        collegeId,
        targetOfficeId,
        relativeDate(0),
        validUntil,
        auth.userId,
      ]
    );
    const newAssignmentId = Number(ins.insertId);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'OFFICER_MOVED',
        entityType: 'ROLE_ASSIGNMENT',
        entityId: newAssignmentId,
        detail: {
          targetUserId: Number(source.user_id),
          email: source.university_email,
          fromAssignmentId: Number(assignmentId),
          fromOfficeId: Number(source.office_id),
          fromOfficeTitle: source.office_title,
          toAssignmentId: newAssignmentId,
          toOfficeId: Number(targetOfficeId),
          toOfficeTitle: targetOffice.title_en,
          roleCode: targetOffice.role_code,
          reason: reason || null,
          replacementUserId: repId,
          replacementAssignmentId,
          releasedTasksToPool: releasedTasks,
        },
      },
      { db: conn }
    );

    return {
      previousAssignmentId: Number(assignmentId),
      assignmentId: newAssignmentId,
      userId: Number(source.user_id),
      officeId: Number(targetOfficeId),
      officeTitle: targetOffice.title_en,
      roleCode: targetOffice.role_code,
      replacementAssignmentId,
      releasedTasksToPool: releasedTasks,
      status: 'ACTIVE',
    };
  });
}

/**
 * Legacy route disabled: College Administrators can NEVER create user accounts.
 */
export async function createCollegeOfficer() {
  throw Errors.forbidden(
    ERROR_CODES.FORBIDDEN,
    'Only the System Administrator can create officer accounts. Assign an existing college officer instead.'
  );
}

/**
 * Legacy direct deactivation route disabled (Fix 11): College Administrators can never
 * directly deactivate user accounts. They must submit a deactivation proposal to the System Admin.
 */
export async function deactivateCollegeOfficer() {
  throw Errors.forbidden(
    ERROR_CODES.FORBIDDEN,
    'College Administrators cannot deactivate user accounts directly. Submit an account deactivation proposal to the System Administrator instead.'
  );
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
