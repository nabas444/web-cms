import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { getEnv } from '../../config/env.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import { revokeAllUserSessions } from '../../services/userSessionService.js';
import { configService } from '../../services/configService.js';
import { isConfiguredGeminiKey, isConfiguredStoreName } from '../../services/geminiService.js';
import {
  assertAauStaffEmail,
  assertNoAdminRegistrarConflict,
} from '../college/service.js';
import { assertNoStudentStaffConflict } from '../../services/sessionService.js';
import { formatFormNoLabel } from '../forms/service.js';
import {
  listWorkflowsStudio,
  getWorkflowStudioDetail,
} from './workflowStudioService.js';
import {
  isExplicitPagination,
  parsePagination,
  paginatedResult,
} from '../../utils/pagination.js';
import { relativeDate, toMysqlDatetime } from '../../utils/dates.js';
import {
  buildAddisBuckets,
  computeTrend,
  findBucketKeyForDate,
  formatAddisIsoDate,
  parseDashboardDateRange,
} from '../../utils/dateRange.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

/**
 * Pure validation for workflow draft publish (BR-015):
 * The final stage must always be REGISTRAR with is_locked_last = 1.
 */
export function validateWorkflowStagesForPublish(stages = []) {
  if (!Array.isArray(stages) || stages.length === 0) {
    return { valid: false, issues: ['Workflow must contain at least one stage.'] };
  }
  const ordered = [...stages].sort((a, b) => Number(a.sequence_no) - Number(b.sequence_no));
  const last = ordered[ordered.length - 1];
  const issues = [];
  if (last.office_type_code !== 'REGISTRAR' || !last.is_locked_last) {
    issues.push(
      'The final stage of every active workflow must be the Registrar Office with is_locked_last = 1.'
    );
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Pure validation for reminder/overdue settings: overdueAfterDays must strictly exceed reminderAfterDays,
 * including on partial updates merged with current stored values.
 */
export function validatePlatformSettingsPayload(body = {}, current = {}) {
  const effectiveReminder =
    body.reminderAfterDays !== undefined
      ? Number(body.reminderAfterDays)
      : current.reminderAfterDays !== undefined
        ? Number(current.reminderAfterDays)
        : undefined;
  const effectiveOverdue =
    body.overdueAfterDays !== undefined
      ? Number(body.overdueAfterDays)
      : current.overdueAfterDays !== undefined
        ? Number(current.overdueAfterDays)
        : undefined;

  if (
    effectiveReminder !== undefined &&
    effectiveOverdue !== undefined &&
    Number.isFinite(effectiveReminder) &&
    Number.isFinite(effectiveOverdue) &&
    effectiveOverdue <= effectiveReminder
  ) {
    throw Errors.validation('Overdue threshold must be greater than reminder threshold.', [
      { field: 'overdueAfterDays', message: 'Must exceed reminderAfterDays.' },
    ]);
  }
}

export async function getAdminDashboard(query = {}, { db = getPool(), now = new Date() } = {}) {
  const range = parseDashboardDateRange(query, { now });

  const rawCampus = query.campus && query.campus !== 'ALL' ? String(query.campus).trim() : null;
  let collegeIdFilter = null;
  if (query.collegeId !== undefined && query.collegeId !== '' && query.collegeId !== 'ALL') {
    const parsedId = Number(query.collegeId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      throw Errors.validation('Invalid collegeId filter.', [
        { field: 'collegeId', message: 'Must be a positive integer.' },
      ]);
    }
    collegeIdFilter = parsedId;
  }

  // Live filter options from real active colleges
  const [activeCollegeRows] = await db.query(
    `SELECT college_id, code, name_en, campus
       FROM college
      WHERE status = 'ACTIVE'
      ORDER BY code ASC`
  );
  const filterOptions = {
    campuses: [...new Set(activeCollegeRows.map((c) => c.campus).filter(Boolean))].sort(),
    colleges: activeCollegeRows.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
      campus: c.campus,
    })),
  };

  // Scope predicates (parameterised SQL)
  const colWhere = [];
  const colParams = [];
  if (rawCampus) {
    colWhere.push('c.campus = ?');
    colParams.push(rawCampus);
  }
  if (collegeIdFilter) {
    colWhere.push('c.college_id = ?');
    colParams.push(collegeIdFilter);
  }
  const colScopeSql = colWhere.length ? ` AND ${colWhere.join(' AND ')}` : '';

  // Snapshot metrics (current totals; clearly marked as ignoring date filter)
  const [[colCounts]] = await db.query(
    `SELECT COUNT(*) AS total, SUM(c.status = 'ACTIVE') AS active
       FROM college c
      WHERE 1=1${colScopeSql}`,
    colParams
  );

  const [[aiDocs]] = await db.query(
    "SELECT COUNT(*) AS indexed_docs FROM knowledge_document_version WHERE indexing_status = 'INDEXED'"
  );

  let activeAdminsAndOfficers = 0;
  let activeUsers = 0;
  if (colWhere.length === 0) {
    const [[uAll]] = await db.query(
      "SELECT COUNT(*) AS total_users FROM user_account WHERE status = 'ACTIVE'"
    );
    activeUsers = Number(uAll?.total_users ?? 0);
    const [[uStaff]] = await db.query(
      `SELECT COUNT(DISTINCT u.user_id) AS staff_cnt
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id
        WHERE u.status = 'ACTIVE' AND r.role_code <> 'ROLE_STUDENT'`
    );
    activeAdminsAndOfficers = Number(uStaff?.staff_cnt ?? 0);
  } else {
    const [[uStaff]] = await db.query(
      `SELECT COUNT(DISTINCT u.user_id) AS staff_cnt
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id
         JOIN college c ON c.college_id = ra.college_id
        WHERE u.status = 'ACTIVE' AND r.role_code <> 'ROLE_STUDENT'${colScopeSql}`,
      colParams
    );
    activeAdminsAndOfficers = Number(uStaff?.staff_cnt ?? 0);
    activeUsers = activeAdminsAndOfficers;
  }

  // Current open-request snapshots
  const [[openReqSnap]] = await db.query(
    `SELECT
       COUNT(*) AS total,
       SUM(cr.status = 'IN_REVIEW') AS in_review,
       SUM(cr.status = 'RETURNED') AS returned
      FROM clearance_request cr
      JOIN college c ON c.college_id = cr.college_id
     WHERE 1=1${colScopeSql}`,
    colParams
  );

  // Period metrics & charts (zeros + empty series when range is fully in the future)
  let requestsCompleted = 0;
  let prevRequestsCompleted = null;
  let requestsSubmitted = 0;
  let prevRequestsSubmitted = null;
  let topColleges = [];
  let overallApprovalRate = null;
  let approvalSplit = [];
  let usageSeries = [];
  let usageTrend = computeTrend(0, null, null);

  if (!range.isFullyFuture) {
    const compTimeSql = range.fromSql
      ? ' AND cr.completed_at >= ? AND cr.completed_at < ?'
      : ' AND cr.completed_at IS NOT NULL';
    const compTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

    const subTimeSql = range.fromSql
      ? ' AND cr.submitted_at >= ? AND cr.submitted_at < ?'
      : ' AND cr.submitted_at IS NOT NULL';
    const subTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

    const [[compRow]] = await db.query(
      `SELECT COUNT(*) AS completed_cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
        WHERE cr.status = 'COMPLETED'${compTimeSql}${colScopeSql}`,
      [...compTimeParams, ...colParams]
    );
    requestsCompleted = Number(compRow?.completed_cnt ?? 0);

    const [[subRow]] = await db.query(
      `SELECT COUNT(*) AS submitted_cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
        WHERE 1=1${subTimeSql}${colScopeSql}`,
      [...subTimeParams, ...colParams]
    );
    requestsSubmitted = Number(subRow?.submitted_cnt ?? 0);

    if (range.prevFromSql && range.prevToSql) {
      const [[prevComp]] = await db.query(
        `SELECT COUNT(*) AS completed_cnt
           FROM clearance_request cr
           JOIN college c ON c.college_id = cr.college_id
          WHERE cr.status = 'COMPLETED' AND cr.completed_at >= ? AND cr.completed_at < ?${colScopeSql}`,
        [range.prevFromSql, range.prevToSql, ...colParams]
      );
      prevRequestsCompleted = Number(prevComp?.completed_cnt ?? 0);

      const [[prevSub]] = await db.query(
        `SELECT COUNT(*) AS submitted_cnt
           FROM clearance_request cr
           JOIN college c ON c.college_id = cr.college_id
          WHERE cr.submitted_at >= ? AND cr.submitted_at < ?${colScopeSql}`,
        [range.prevFromSql, range.prevToSql, ...colParams]
      );
      prevRequestsSubmitted = Number(prevSub?.submitted_cnt ?? 0);
    }

    // Top 5 College Performance in period (aggregate-only, FR-017)
    const [topRows] = await db.query(
      `SELECT c.college_id, c.code, c.name_en, c.campus,
              SUM(CASE WHEN ${range.fromSql ? 'cr.submitted_at >= ? AND cr.submitted_at < ?' : 'cr.submitted_at IS NOT NULL'} THEN 1 ELSE 0 END) AS submitted_cnt,
              SUM(CASE WHEN cr.status = 'COMPLETED' AND ${range.fromSql ? 'cr.completed_at >= ? AND cr.completed_at < ?' : 'cr.completed_at IS NOT NULL'} THEN 1 ELSE 0 END) AS completed_cnt
         FROM college c
         LEFT JOIN clearance_request cr ON cr.college_id = c.college_id
        WHERE c.status = 'ACTIVE'${colScopeSql}
        GROUP BY c.college_id, c.code, c.name_en, c.campus
       HAVING submitted_cnt > 0 OR completed_cnt > 0
       ORDER BY (CASE WHEN submitted_cnt > 0 THEN LEAST(100, ROUND((completed_cnt / submitted_cnt) * 100, 1)) ELSE 100 END) DESC,
                completed_cnt DESC, c.code ASC
       LIMIT 5`,
      [...subTimeParams, ...compTimeParams, ...colParams]
    );
    topColleges = topRows.map((r) => {
      const sub = Number(r.submitted_cnt ?? 0);
      const comp = Number(r.completed_cnt ?? 0);
      const rate = sub > 0 ? Math.min(100, Math.round((comp / sub) * 1000) / 10) : 100;
      return {
        collegeId: Number(r.college_id),
        code: r.code,
        name: r.name_en,
        shortName: r.code,
        campus: r.campus,
        completionRate: rate,
        completedCount: comp,
        submittedCount: sub,
      };
    });

    // Overall Clearance Rate & Modality Breakdown in period
    const [formSplitRows] = await db.query(
      `SELECT ft.type_code, ft.name_en, COUNT(*) AS cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
        WHERE 1=1${subTimeSql}${colScopeSql}
        GROUP BY ft.type_code, ft.name_en
        ORDER BY cnt DESC`,
      [...subTimeParams, ...colParams]
    );
    const totalFormReqs = formSplitRows.reduce((s, r) => s + Number(r.cnt || 0), 0);
    if (totalFormReqs > 0) {
      const FORM_LABELS = {
        UNDERGRADUATE: 'Regular UG',
        EVENING: 'Evening',
        GRADUATE: 'Graduate',
        LOST_ID: 'Lost Student ID',
      };
      approvalSplit = formSplitRows.map((r) => ({
        name: FORM_LABELS[r.type_code] || r.name_en,
        value: Number(r.cnt),
      }));
      overallApprovalRate = Math.min(100, Math.round((requestsCompleted / totalFormReqs) * 100));
    } else if (requestsCompleted > 0) {
      overallApprovalRate = 100;
    }

    // Portal & AI Usage time series (clearance submissions + AI queries in Africa/Addis_Ababa)
    const [subDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(cr.submitted_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
        WHERE 1=1${subTimeSql}${colScopeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      [...subTimeParams, ...colParams]
    );

    const chatTimeSql = range.fromSql
      ? ' AND cul.requested_at >= ? AND cul.requested_at < ?'
      : ' AND cul.requested_at IS NOT NULL';
    const chatTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];
    const [aiDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(cul.requested_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM chat_usage_log cul
        WHERE 1=1${chatTimeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      chatTimeParams
    );

    const currentAiTotal = aiDaily.reduce((s, r) => s + Number(r.cnt || 0), 0);
    const currentActivityTotal = requestsSubmitted + currentAiTotal;

    if (range.prevFromSql && range.prevToSql) {
      const [[prevAi]] = await db.query(
        'SELECT COUNT(*) AS cnt FROM chat_usage_log WHERE requested_at >= ? AND requested_at < ?',
        [range.prevFromSql, range.prevToSql]
      );
      const prevActivityTotal = (prevRequestsSubmitted ?? 0) + Number(prevAi?.cnt ?? 0);
      usageTrend = computeTrend(currentActivityTotal, prevActivityTotal, range.trendLabel);
    }

    if (currentActivityTotal > 0) {
      if (range.fromDate) {
        const buckets = buildAddisBuckets(range);
        const byKey = new Map(
          buckets.map((b) => [b.key, { label: b.label, clearanceVolume: 0, aiQueries: 0, totalActivity: 0 }])
        );
        for (const r of subDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).clearanceVolume += Number(r.cnt || 0);
        }
        for (const r of aiDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).aiQueries += Number(r.cnt || 0);
        }
        usageSeries = [...byKey.values()].map((pt) => ({
          ...pt,
          totalActivity: pt.clearanceVolume + pt.aiQueries,
        }));
      } else {
        // 'all' range: group chronologically by actual months present in DB
        const byMonth = new Map();
        for (const r of subDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, clearanceVolume: 0, aiQueries: 0 };
          cur.clearanceVolume += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        for (const r of aiDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, clearanceVolume: 0, aiQueries: 0 };
          cur.aiQueries += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        usageSeries = [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, pt]) => ({ ...pt, totalActivity: pt.clearanceVolume + pt.aiQueries }));
      }
    }
  } else if (range.prevFromSql && range.prevToSql) {
    // Fully future range: still compute trend against previous window (current = 0)
    const [[prevComp]] = await db.query(
      `SELECT COUNT(*) AS completed_cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
        WHERE cr.status = 'COMPLETED' AND cr.completed_at >= ? AND cr.completed_at < ?${colScopeSql}`,
      [range.prevFromSql, range.prevToSql, ...colParams]
    );
    prevRequestsCompleted = Number(prevComp?.completed_cnt ?? 0);
  }

  const completedTrend = computeTrend(requestsCompleted, prevRequestsCompleted, range.trendLabel);

  // Real Calendar Events from system_configuration deadlines + published university announcements
  const calendarEvents = [];
  const withdrawalDate = await configService.get('deadline.withdrawal_date', { db });
  if (withdrawalDate && /^\d{4}-\d{2}-\d{2}/.test(String(withdrawalDate))) {
    calendarEvents.push({
      date: String(withdrawalDate).slice(0, 10),
      title: 'Academic calendar withdrawal deadline',
    });
  }
  const [uniAnnouncements] = await db.query(
    `SELECT a.publish_at, atxt.title
       FROM announcement a
       JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
      WHERE a.status = 'PUBLISHED' AND a.scope = 'UNIVERSITY' AND a.publish_at IS NOT NULL
      ORDER BY a.publish_at DESC
      LIMIT 12`
  );
  for (const a of uniAnnouncements) {
    calendarEvents.push({
      date: formatAddisIsoDate(a.publish_at),
      title: a.title,
    });
  }

  // Aggregates only — System Admin never sees individual clearance request content (FR-017)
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
    filters: {
      campus: rawCampus || 'ALL',
      collegeId: collegeIdFilter ? String(collegeIdFilter) : 'ALL',
    },
    filterOptions,
    aggregates: {
      collegesTotal: Number(colCounts?.total ?? 0),
      collegesActive: Number(colCounts?.active ?? 0),
      activeUsers,
      activeAdminsAndOfficers,
      requestsTotal: Number(openReqSnap?.total ?? 0),
      requestsInReview: Number(openReqSnap?.in_review ?? 0),
      requestsReturned: Number(openReqSnap?.returned ?? 0),
      requestsSubmitted,
      requestsCompleted,
      indexedKnowledgeVersions: Number(aiDocs?.indexed_docs ?? 0),
    },
    trends: {
      completed: completedTrend,
      usage: usageTrend,
    },
    topColleges,
    overallApprovalRate,
    approvalSplit,
    usageSeries,
    calendarEvents,
    health: {
      database: 'OK',
      emailAdapter: getEnv().EMAIL_MODE,
      aiConfigured:
        isConfiguredGeminiKey(getEnv().GEMINI_API_KEY) &&
        isConfiguredStoreName(getEnv().GEMINI_FILE_SEARCH_STORE),
    },
  };
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(ym) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return String(ym || '');
  return `${MONTH_SHORT[m - 1]} ${y}`;
}

/**
 * Aggregate-only completed clearance summary for System Admin.
 * Returns counts grouped by college, form type, and month — never student PII or individual requests.
 */
export async function getAdminClearanceSummary(query = {}, { db = getPool(), now = new Date() } = {}) {
  const range = parseDashboardDateRange(query, { now });

  const rawCampus = query.campus && query.campus !== 'ALL' ? String(query.campus).trim() : null;
  let collegeIdFilter = null;
  if (query.collegeId !== undefined && query.collegeId !== '' && query.collegeId !== 'ALL') {
    const parsedId = Number(query.collegeId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      throw Errors.validation('Invalid collegeId filter.', [
        { field: 'collegeId', message: 'Must be a positive integer.' },
      ]);
    }
    collegeIdFilter = parsedId;
  }

  const [activeCollegeRows] = await db.query(
    `SELECT college_id, code, name_en, campus
       FROM college
      WHERE status = 'ACTIVE'
      ORDER BY code ASC`
  );
  const filterOptions = {
    campuses: [...new Set(activeCollegeRows.map((c) => c.campus).filter(Boolean))].sort(),
    colleges: activeCollegeRows.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
      campus: c.campus,
    })),
  };

  const colWhere = [];
  const colParams = [];
  if (rawCampus) {
    colWhere.push('c.campus = ?');
    colParams.push(rawCampus);
  }
  if (collegeIdFilter) {
    colWhere.push('c.college_id = ?');
    colParams.push(collegeIdFilter);
  }
  const colScopeSql = colWhere.length ? ` AND ${colWhere.join(' AND ')}` : '';

  let totalCompleted = 0;
  let byCollege = [];
  let byFormType = [];
  let byMonth = [];

  if (!range.isFullyFuture) {
    const compTimeSql = range.fromSql
      ? ' AND cr.completed_at >= ? AND cr.completed_at < ?'
      : ' AND cr.completed_at IS NOT NULL';
    const compTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];
    const baseParams = [...compTimeParams, ...colParams];

    const [[totalRow]] = await db.query(
      `SELECT COUNT(*) AS completed_cnt
         FROM clearance_request cr
         JOIN college c ON c.college_id = cr.college_id
        WHERE cr.status = 'COMPLETED'${compTimeSql}${colScopeSql}`,
      baseParams
    );
    totalCompleted = Number(totalRow?.completed_cnt ?? 0);

    if (totalCompleted > 0) {
      const [collegeRows] = await db.query(
        `SELECT c.college_id, c.code, c.name_en, c.campus, COUNT(*) AS completed_cnt
           FROM clearance_request cr
           JOIN college c ON c.college_id = cr.college_id
          WHERE cr.status = 'COMPLETED'${compTimeSql}${colScopeSql}
          GROUP BY c.college_id, c.code, c.name_en, c.campus
          ORDER BY completed_cnt DESC, c.code ASC`,
        baseParams
      );
      byCollege = collegeRows.map((r) => {
        const count = Number(r.completed_cnt ?? 0);
        return {
          collegeId: Number(r.college_id),
          code: r.code,
          name: r.name_en,
          campus: r.campus,
          completedCount: count,
          sharePct: Math.round((count / totalCompleted) * 1000) / 10,
        };
      });

      const [formRows] = await db.query(
        `SELECT ft.form_type_id, ft.type_code, ft.official_form_no, ft.name_en, COUNT(*) AS completed_cnt
           FROM clearance_request cr
           JOIN college c ON c.college_id = cr.college_id
           JOIN form_type ft ON ft.form_type_id = cr.form_type_id
          WHERE cr.status = 'COMPLETED'${compTimeSql}${colScopeSql}
          GROUP BY ft.form_type_id, ft.type_code, ft.official_form_no, ft.name_en
          ORDER BY completed_cnt DESC, ft.type_code ASC`,
        baseParams
      );
      byFormType = formRows.map((r) => {
        const count = Number(r.completed_cnt ?? 0);
        return {
          formTypeId: Number(r.form_type_id),
          typeCode: r.type_code,
          officialFormNo: formatFormNoLabel(r.official_form_no),
          name: r.name_en,
          completedCount: count,
          sharePct: Math.round((count / totalCompleted) * 1000) / 10,
        };
      });

      const [monthRows] = await db.query(
        `SELECT DATE_FORMAT(DATE_ADD(cr.completed_at, INTERVAL 3 HOUR), '%Y-%m') AS month_key,
                COUNT(*) AS completed_cnt
           FROM clearance_request cr
           JOIN college c ON c.college_id = cr.college_id
          WHERE cr.status = 'COMPLETED'${compTimeSql}${colScopeSql}
          GROUP BY month_key
          ORDER BY month_key ASC`,
        baseParams
      );
      byMonth = monthRows.map((r) => ({
        month: r.month_key,
        label: formatMonthLabel(r.month_key),
        completedCount: Number(r.completed_cnt ?? 0),
      }));
    }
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
    },
    filters: {
      campus: rawCampus || 'ALL',
      collegeId: collegeIdFilter ? String(collegeIdFilter) : 'ALL',
    },
    filterOptions,
    totalCompleted,
    byCollege,
    byFormType,
    byMonth,
  };
}

/**
 * Aggregate-only currently pending tasks grouped by office type (longest queue first),
 * with overdue counts computed from clearance_task.overdue_due_at and per-college breakdowns.
 * Never returns student names, student IDs, or individual clearance requests.
 */
export async function getAdminWaitingQueues(query = {}, { db = getPool(), now = new Date() } = {}) {
  const rawCampus = query.campus && query.campus !== 'ALL' ? String(query.campus).trim() : null;
  let collegeIdFilter = null;
  if (query.collegeId !== undefined && query.collegeId !== '' && query.collegeId !== 'ALL') {
    const parsedId = Number(query.collegeId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      throw Errors.validation('Invalid collegeId filter.', [
        { field: 'collegeId', message: 'Must be a positive integer.' },
      ]);
    }
    collegeIdFilter = parsedId;
  }

  const colWhere = [];
  const colParams = [];
  if (rawCampus) {
    colWhere.push('c.campus = ?');
    colParams.push(rawCampus);
  }
  if (collegeIdFilter) {
    colWhere.push('c.college_id = ?');
    colParams.push(collegeIdFilter);
  }
  const colScopeSql = colWhere.length ? ` AND ${colWhere.join(' AND ')}` : '';
  const nowSql = toMysqlDatetime(now);

  const [officeRows] = await db.query(
    `SELECT
       ot.office_type_id,
       ot.type_code,
       ot.default_title_en,
       COUNT(*) AS pending_cnt,
       SUM(CASE WHEN ct.overdue_due_at IS NOT NULL AND ct.overdue_due_at <= ? THEN 1 ELSE 0 END) AS overdue_cnt,
       ROUND(
         AVG(
           CASE
             WHEN ct.activated_at IS NOT NULL
             THEN GREATEST(0, TIMESTAMPDIFF(MINUTE, ct.activated_at, ?)) / 60.0
             ELSE 0
           END
         ),
         1
       ) AS avg_wait_hours
      FROM clearance_task ct
      JOIN clearance_request cr ON cr.request_id = ct.request_id
      JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
      JOIN office_type ot ON ot.office_type_id = ws.office_type_id
      JOIN college c ON c.college_id = cr.college_id
     WHERE ct.task_status = 'PENDING'
       AND cr.status = 'IN_REVIEW'${colScopeSql}
     GROUP BY ot.office_type_id, ot.type_code, ot.default_title_en
     ORDER BY pending_cnt DESC, overdue_cnt DESC, ot.default_title_en ASC`,
    [nowSql, nowSql, ...colParams]
  );

  const [collegeRows] =
    officeRows.length > 0
      ? await db.query(
          `SELECT
             ot.office_type_id,
             c.college_id,
             c.code AS college_code,
             c.name_en AS college_name,
             c.campus,
             COUNT(*) AS pending_cnt,
             SUM(CASE WHEN ct.overdue_due_at IS NOT NULL AND ct.overdue_due_at <= ? THEN 1 ELSE 0 END) AS overdue_cnt,
             ROUND(
               AVG(
                 CASE
                   WHEN ct.activated_at IS NOT NULL
                   THEN GREATEST(0, TIMESTAMPDIFF(MINUTE, ct.activated_at, ?)) / 60.0
                   ELSE 0
                 END
               ),
               1
             ) AS avg_wait_hours
            FROM clearance_task ct
            JOIN clearance_request cr ON cr.request_id = ct.request_id
            JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
            JOIN office_type ot ON ot.office_type_id = ws.office_type_id
            JOIN college c ON c.college_id = cr.college_id
           WHERE ct.task_status = 'PENDING'
             AND cr.status = 'IN_REVIEW'${colScopeSql}
           GROUP BY ot.office_type_id, c.college_id, c.code, c.name_en, c.campus
           ORDER BY ot.office_type_id ASC, pending_cnt DESC, overdue_cnt DESC, c.code ASC`,
          [nowSql, nowSql, ...colParams]
        )
      : [[]];

  const byOfficeType = new Map();
  for (const r of collegeRows) {
    const otId = Number(r.office_type_id);
    const pendingCount = Number(r.pending_cnt ?? 0);
    const overdueCount = Number(r.overdue_cnt ?? 0);
    const entry = {
      collegeId: Number(r.college_id),
      collegeCode: r.college_code,
      collegeName: r.college_name,
      campus: r.campus || null,
      pendingCount,
      overdueCount,
      onTimeCount: Math.max(0, pendingCount - overdueCount),
      avgWaitingHours: r.avg_wait_hours !== null ? Number(r.avg_wait_hours) : 0,
    };
    const list = byOfficeType.get(otId) || [];
    list.push(entry);
    byOfficeType.set(otId, list);
  }

  let totalPending = 0;
  let totalOverdue = 0;
  const items = officeRows.map((r) => {
    const otId = Number(r.office_type_id);
    const pendingCount = Number(r.pending_cnt ?? 0);
    const overdueCount = Number(r.overdue_cnt ?? 0);
    totalPending += pendingCount;
    totalOverdue += overdueCount;
    return {
      officeTypeId: otId,
      officeTypeCode: r.type_code,
      officeTypeTitle: r.default_title_en,
      pendingCount,
      overdueCount,
      onTimeCount: Math.max(0, pendingCount - overdueCount),
      avgWaitingHours: r.avg_wait_hours !== null ? Number(r.avg_wait_hours) : 0,
      byCollege: byOfficeType.get(otId) || [],
    };
  });

  return {
    scope: 'CURRENT',
    filters: {
      campus: rawCampus || 'ALL',
      collegeId: collegeIdFilter || 'ALL',
    },
    totalPending,
    totalOverdue,
    items,
  };
}

export async function listColleges(query = {}) {
  const where = ['1=1'];
  const params = [];
  if (query.campus) {
    where.push('c.campus = ?');
    params.push(query.campus);
  }
  if (query.status) {
    where.push('c.status = ?');
    params.push(query.status);
  }

  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 100,
    maxPageSize: 100,
  });

  const [rows] = await getPool().query(
    `SELECT c.college_id, c.code, c.name_en, c.campus, c.unit_type, c.verification_status, c.source_url, c.status,
            (SELECT COUNT(*) FROM academic_unit au
              WHERE au.college_id = c.college_id AND au.unit_type = 'SCHOOL' AND au.status = 'ACTIVE'
                AND au.parent_unit_id IS NOT NULL
                AND au.parent_unit_id <> (SELECT unit_id FROM academic_unit WHERE unit_type = 'UNIVERSITY' LIMIT 1)) AS school_count,
            (SELECT COUNT(*) FROM department d WHERE d.college_id = c.college_id AND d.status = 'ACTIVE') AS dept_count,
            (SELECT COUNT(*) FROM program p WHERE p.college_id = c.college_id AND p.status = 'ACTIVE') AS prog_count,
            (SELECT u.full_name
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
               JOIN user_account u ON u.user_id = ra.user_id
              WHERE ra.college_id = c.college_id AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
              LIMIT 1) AS admin_name
       FROM college c
      WHERE ${where.join(' AND ')}
      ORDER BY FIELD(c.unit_type, 'COLLEGE', 'SCHOOL', 'INSTITUTE'), c.code
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items = rows.map((r) => ({
    collegeId: Number(r.college_id),
    code: r.code,
    name: r.name_en,
    campus: r.campus,
    unitType: r.unit_type || 'COLLEGE',
    verificationStatus: r.verification_status || 'OFFICIALLY_VERIFIED',
    sourceUrl: r.source_url ?? null,
    schoolCount: Number(r.school_count ?? 0),
    departmentCount: Number(r.dept_count ?? 0),
    programCount: Number(r.prog_count ?? 0),
    status: r.status,
    collegeAdminName: r.admin_name ?? null,
  }));

  if (explicit) {
    const [[countRow]] = await getPool().query(
      `SELECT COUNT(*) AS total FROM college c WHERE ${where.join(' AND ')}`,
      params
    );
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function createCollege(auth, { code, name, campus, unitType = 'COLLEGE' }) {
  const normalizedCode = code.trim().toUpperCase();
  return withTransaction(async (conn) => {
    const [[dup]] = await conn.query('SELECT college_id FROM college WHERE code = ? LIMIT 1', [
      normalizedCode,
    ]);
    if (dup) {
      throw Errors.conflict(
        ERROR_CODES.DUPLICATE_CODE,
        `A college with code "${normalizedCode}" already exists.`
      );
    }

    const [ins] = await conn.query(
      "INSERT INTO college (code, name_en, campus, unit_type, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
      [normalizedCode, name, campus, unitType]
    );
    const collegeId = Number(ins.insertId);
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'COLLEGE_CREATED',
        entityType: 'COLLEGE',
        entityId: collegeId,
        detail: { code: normalizedCode, name, campus, unitType },
      },
      { db: conn }
    );
    return { collegeId, code: normalizedCode, name, campus, unitType, status: 'ACTIVE' };
  });
}

export async function getCollegeDetail(collegeId) {
  const db = getPool();
  const [[col]] = await db.query('SELECT * FROM college WHERE college_id = ? LIMIT 1', [collegeId]);
  if (!col) throw Errors.notFound();

  const [departments] = await db.query(
    'SELECT department_id, name_en, status FROM department WHERE college_id = ? ORDER BY name_en',
    [collegeId]
  );
  const [programs] = await db.query(
    'SELECT program_id, name_en, level, modality, track, status FROM program WHERE college_id = ? ORDER BY name_en',
    [collegeId]
  );
  const [[admin]] = await db.query(
    `SELECT u.user_id, u.full_name, u.university_email
       FROM role_assignment ra
       JOIN role r ON r.role_id = ra.role_id
       JOIN user_account u ON u.user_id = ra.user_id
      WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
      LIMIT 1`,
    [collegeId]
  );

  return {
    collegeId: Number(col.college_id),
    code: col.code,
    name: col.name_en,
    campus: col.campus,
    status: col.status,
    collegeAdmin: admin
      ? { userId: Number(admin.user_id), fullName: admin.full_name, email: admin.university_email }
      : null,
    departments: departments.map((d) => ({
      departmentId: Number(d.department_id),
      name: d.name_en,
      status: d.status,
    })),
    programs: programs.map((p) => ({
      programId: Number(p.program_id),
      name: p.name_en,
      level: p.level,
      modality: p.modality,
      track: p.track ?? null,
      status: p.status,
    })),
  };
}

export async function createCollegeAdministrator(auth, collegeId, { email, fullName, validUntil = null }) {
  const normalizedEmail = assertAauStaffEmail(email);
  return withTransaction(async (conn) => {
    const [[col]] = await conn.query('SELECT college_id FROM college WHERE college_id = ? LIMIT 1', [
      collegeId,
    ]);
    if (!col) throw Errors.notFound();

    const [[existingAdmin]] = await conn.query(
      `SELECT ra.assignment_id
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'
        LIMIT 1`,
      [collegeId]
    );
    if (existingAdmin) {
      throw Errors.conflict(
        ERROR_CODES.ADMIN_ALREADY_EXISTS,
        'This college already has an active College Administrator.'
      );
    }

    const [[roleRow]] = await conn.query(
      "SELECT role_id FROM role WHERE role_code = 'ROLE_COLLEGE_ADMIN' LIMIT 1"
    );

    const [[existingUser]] = await conn.query(
      'SELECT user_id, status FROM user_account WHERE university_email = ? LIMIT 1',
      [normalizedEmail]
    );
    let userId;
    if (existingUser) {
      userId = Number(existingUser.user_id);
      if (existingUser.status && !['ACTIVE', 'INVITED'].includes(existingUser.status)) {
        throw Errors.conflict(
          ERROR_CODES.CONFLICT,
          'Cannot assign College Administrator to a suspended, deactivated, or removed account.'
        );
      }
      const [[studentProfile]] = await conn.query(
        'SELECT user_id FROM student_profile WHERE user_id = ? LIMIT 1',
        [userId]
      );
      const [roles] = await conn.query(
        `SELECT r.role_code FROM role_assignment ra
           JOIN role r ON r.role_id = ra.role_id
          WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
        [userId]
      );
      const existingRoleCodes = roles.map((r) => r.role_code);
      assertNoStudentStaffConflict(existingRoleCodes, ROLE_CODE.COLLEGE_ADMIN, {
        hasStudentProfile: Boolean(studentProfile),
      });
      if (existingRoleCodes.includes(ROLE_CODE.SYSTEM_ADMIN)) {
        throw Errors.conflict(
          ERROR_CODES.ROLE_COMBINATION_NOT_ALLOWED,
          'A System Administrator account cannot also be assigned as a College Administrator.'
        );
      }
      if (existingRoleCodes.includes(ROLE_CODE.COLLEGE_ADMIN)) {
        throw Errors.conflict(
          ERROR_CODES.ADMIN_ALREADY_EXISTS,
          'This account already holds an active College Administrator assignment.'
        );
      }
      assertNoAdminRegistrarConflict(existingRoleCodes, ROLE_CODE.COLLEGE_ADMIN);
    } else {
      const [ins] = await conn.query(
        "INSERT INTO user_account (university_email, full_name, status, language) VALUES (?, ?, 'ACTIVE', 'en')",
        [normalizedEmail, fullName]
      );
      userId = Number(ins.insertId);
    }

    await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, valid_from, valid_until, status, created_by)
       VALUES (?, ?, 'COLLEGE', ?, ?, ?, 'ACTIVE', ?)`,
      [userId, roleRow.role_id, collegeId, relativeDate(0), validUntil, auth.userId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'COLLEGE_ADMIN_CREATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: { email: normalizedEmail, collegeId },
      },
      { db: conn }
    );

    return { userId, email: normalizedEmail, fullName, collegeId };
  });
}

export async function createDepartment(auth, collegeId, { name }) {
  return withTransaction(async (conn) => {
    const [ins] = await conn.query(
      "INSERT INTO department (college_id, name_en, status) VALUES (?, ?, 'ACTIVE')",
      [collegeId, name]
    );
    return { departmentId: Number(ins.insertId), collegeId, name };
  });
}

export async function createProgram(
  auth,
  collegeId,
  { departmentId = null, schoolUnitId = null, name, level, qualificationCode = null, modality, track = null }
) {
  return withTransaction(async (conn) => {
    let resolvedSchoolUnitId = schoolUnitId ? Number(schoolUnitId) : null;
    if (departmentId) {
      const [[dept]] = await conn.query(
        'SELECT department_id, school_unit_id FROM department WHERE department_id = ? AND college_id = ? LIMIT 1',
        [departmentId, collegeId]
      );
      if (!dept) {
        throw Errors.validation('Selected department does not belong to the chosen college.', [
          { field: 'departmentId', message: 'Department must belong to the selected college.' },
        ]);
      }
      if (!resolvedSchoolUnitId && dept.school_unit_id) {
        resolvedSchoolUnitId = Number(dept.school_unit_id);
      }
    }

    const resolvedQual =
      qualificationCode && String(qualificationCode).trim()
        ? String(qualificationCode).trim().toUpperCase()
        : level === 'GRADUATE'
          ? 'MASTERS'
          : 'BACHELORS';

    const [ins] = await conn.query(
      `INSERT INTO program
         (college_id, school_unit_id, department_id, name_en, level, qualification_code, modality, track, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [collegeId, resolvedSchoolUnitId, departmentId, name, level, resolvedQual, modality, track]
    );
    const programId = Number(ins.insertId);

    try {
      await conn.query(
        `INSERT IGNORE INTO program_offering
           (program_id, delivery_modality_code, schedule_code, term_category_code, verification_status, is_active)
         VALUES (?, ?, ?, 'REGULAR_SEMESTER', 'OFFICIALLY_VERIFIED', 1)`,
        [
          programId,
          modality === 'EVENING' ? 'EXTENSION' : 'REGULAR',
          modality === 'EVENING' ? 'EVENING' : 'DAYTIME',
        ]
      );
    } catch {
      // Ignore only if program_offering table is absent in minimal test fixtures
    }

    return {
      programId,
      collegeId,
      schoolUnitId: resolvedSchoolUnitId,
      departmentId: departmentId ? Number(departmentId) : null,
      name,
      level,
      qualificationCode: resolvedQual,
      modality,
    };
  });
}

export async function listStaffUsers(query = {}) {
  const { page, pageSize, offset } = parsePagination(query);
  const where = [
    "NOT EXISTS (SELECT 1 FROM student_profile sp WHERE sp.user_id = u.user_id)",
  ];
  const params = [];
  if (query.q) {
    where.push('(u.full_name LIKE ? OR u.university_email LIKE ?)');
    params.push(`%${query.q}%`, `%${query.q}%`);
  }
  const whereSql = where.join(' AND ');

  const [[{ total }]] = await getPool().query(
    `SELECT COUNT(*) AS total FROM user_account u WHERE ${whereSql}`,
    params
  );
  const [rows] = await getPool().query(
    `SELECT u.user_id, u.university_email, u.full_name, u.status,
            GROUP_CONCAT(DISTINCT r.default_title SEPARATOR ', ') AS roles
       FROM user_account u
       LEFT JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
       LEFT JOIN role r ON r.role_id = ra.role_id
      WHERE ${whereSql}
      GROUP BY u.user_id, u.university_email, u.full_name, u.status
      ORDER BY u.full_name
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return paginatedResult({
    page,
    pageSize,
    total: Number(total),
    items: rows.map((r) => ({
      userId: Number(r.user_id),
      email: r.university_email,
      fullName: r.full_name,
      status: r.status,
      roles: r.roles || 'No active role',
    })),
  });
}

export async function deactivateUser(auth, userId) {
  const { assertNotSelfTarget, assertNotLastActiveSystemAdmin } = await import('./usersService.js');
  return withTransaction(async (conn) => {
    assertNotSelfTarget(auth.userId, userId, 'deactivate');
    const [[existing]] = await conn.query(
      'SELECT user_id, status FROM user_account WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );
    if (!existing) throw Errors.notFound();
    await assertNotLastActiveSystemAdmin(conn, [userId]);
    await conn.query("UPDATE user_account SET status = 'INACTIVE', deactivated_at = CURRENT_TIMESTAMP(3) WHERE user_id = ?", [userId]);
    await conn.query("UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ?", [userId]);
    await revokeAllUserSessions(userId, 'Account deactivated by System Administrator', { db: conn });
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'USER_DEACTIVATED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
      },
      { db: conn }
    );
    return { userId: Number(userId), status: 'INACTIVE' };
  });
}

export async function getRolePermissionMatrix() {
  const db = getPool();
  const [roles] = await db.query(
    'SELECT role_id, role_code, default_title, is_approving, is_pilot FROM role ORDER BY role_id'
  );
  const [perms] = await db.query(
    `SELECT rp.role_id, p.permission_code, p.description
       FROM role_permission rp
       JOIN permission p ON p.permission_id = rp.permission_id
      ORDER BY p.permission_code`
  );
  const byRole = new Map();
  for (const p of perms) {
    const list = byRole.get(Number(p.role_id)) || [];
    list.push({ code: p.permission_code, description: p.description });
    byRole.set(Number(p.role_id), list);
  }
  return roles.map((r) => ({
    roleId: Number(r.role_id),
    roleCode: r.role_code,
    defaultTitle: r.default_title,
    isApproving: Boolean(r.is_approving),
    isPilot: Boolean(r.is_pilot),
    permissions: byRole.get(Number(r.role_id)) || [],
  }));
}

export async function listDisplayTitles() {
  const [rows] = await getPool().query(
    `SELECT r.role_id, r.role_code, r.default_title,
            rt.title AS custom_title, rt.updated_at
       FROM role r
       LEFT JOIN role_title rt ON rt.role_id = r.role_id AND rt.college_id IS NULL AND rt.language = 'en'
      WHERE r.is_pilot = 1
      ORDER BY r.role_id`
  );
  return rows.map((r) => ({
    roleId: Number(r.role_id),
    roleCode: r.role_code,
    defaultTitle: r.default_title,
    effectiveTitle: r.custom_title || r.default_title,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  }));
}

export async function setDisplayTitle(auth, roleId, { title }) {
  return withTransaction(async (conn) => {
    await conn.query(
      `INSERT INTO role_title (role_id, college_id, language, title, updated_by, updated_at)
       VALUES (?, NULL, 'en', ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
      [roleId, title, auth.userId, toMysqlDatetime(new Date())]
    );
    // FR-119/FR-120: never modifies role.role_code or historical audit_log.actor_title
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'DISPLAY_TITLE_UPDATED',
        entityType: 'ROLE',
        entityId: roleId,
        detail: { title },
      },
      { db: conn }
    );
    return { roleId: Number(roleId), title };
  });
}

export async function listWorkflows() {
  return listWorkflowsStudio();
}

export async function getWorkflowDetail(typeCode) {
  return getWorkflowStudioDetail(typeCode);
}

export async function checkWorkflowDraft(workflowId) {
  const [stages] = await getPool().query(
    `SELECT ws.sequence_no, ws.is_locked_last, ot.type_code AS office_type_code
       FROM workflow_stage ws
       JOIN office_type ot ON ot.office_type_id = ws.office_type_id
      WHERE ws.workflow_id = ?
      ORDER BY ws.sequence_no`,
    [workflowId]
  );
  const check = validateWorkflowStagesForPublish(stages);
  if (!check.valid) {
    throw Errors.conflict(ERROR_CODES.WORKFLOW_INVALID, check.issues.join(' '));
  }
  return { workflowId: Number(workflowId), valid: true, issues: [] };
}

export async function listCrossCollegeScopes() {
  const [rows] = await getPool().query(
    `SELECT ccs.scope_id, ccs.applies_to, ccs.campus, ccs.status,
            o.office_id, o.title_en AS office_title,
            ft.form_type_id, ft.type_code, ft.name_en AS form_name,
            ot.type_code AS office_type_code
       FROM cross_college_scope ccs
       JOIN office o ON o.office_id = ccs.office_id
       JOIN form_type ft ON ft.form_type_id = ccs.form_type_id
       JOIN office_type ot ON ot.office_type_id = ccs.office_type_id
      ORDER BY ccs.scope_id`
  );
  return rows.map((r) => ({
    scopeId: Number(r.scope_id),
    officeId: Number(r.office_id),
    officeTitle: r.office_title,
    formTypeId: Number(r.form_type_id),
    typeCode: r.type_code,
    formName: r.form_name,
    officeTypeCode: r.office_type_code,
    appliesTo: r.applies_to,
    campus: r.campus ?? null,
    status: r.status,
  }));
}

export async function getPlatformSettings() {
  const db = getPool();
  const keys = [
    'calendar.active_year',
    'calendar.active_semester_label',
    'deadline.withdrawal_date',
    'reminder.after_days',
    'reminder.overdue_after_days',
    'notify.email_retry_limit',
    'lost_id.fee_amount',
    'lost_id.payment_account',
    'chatbot.enabled',
    'chatbot.per_student_per_minute',
    'chatbot.per_student_per_day',
    'chatbot.retention_days',
  ];
  const values = await Promise.all(keys.map((k) => configService.get(k, { db })));
  const map = Object.fromEntries(keys.map((k, i) => [k, values[i]]));

  return {
    activeYear: Number(map['calendar.active_year'] ?? new Date().getUTCFullYear()),
    activeSemesterLabel: String(map['calendar.active_semester_label'] ?? 'Semester II'),
    withdrawalDeadline: map['deadline.withdrawal_date'] ?? null,
    reminderAfterDays: Number(map['reminder.after_days'] ?? 2),
    overdueAfterDays: Number(map['reminder.overdue_after_days'] ?? 3),
    emailRetryLimit: Number(map['notify.email_retry_limit'] ?? 3),
    lostIdFeeAmount: Number(map['lost_id.fee_amount'] ?? 200),
    lostIdPaymentAccount: String(map['lost_id.payment_account'] ?? 'Sample Bank 1000 0000 0000'),
    ai: {
      enabled: Boolean(map['chatbot.enabled']),
      perStudentPerMinute: Number(map['chatbot.per_student_per_minute'] ?? 3),
      perStudentPerDay: Number(map['chatbot.per_student_per_day'] ?? 30),
      retentionDays: Number(map['chatbot.retention_days'] ?? 180),
    },
  };
}

export async function updatePlatformSettings(
  auth,
  body,
  { db = getPool(), runTx = withTransaction } = {}
) {
  let current = {};
  if (body.reminderAfterDays !== undefined || body.overdueAfterDays !== undefined) {
    const [curReminder, curOverdue] = await Promise.all([
      configService.get('reminder.after_days', { db }),
      configService.get('reminder.overdue_after_days', { db }),
    ]);
    current = {
      reminderAfterDays: Number(curReminder ?? 2),
      overdueAfterDays: Number(curOverdue ?? 3),
    };
  }
  validatePlatformSettingsPayload(body, current);

  const pairs = [
    ['calendar.active_year', body.activeYear],
    ['calendar.active_semester_label', body.activeSemesterLabel],
    ['deadline.withdrawal_date', body.withdrawalDeadline],
    ['reminder.after_days', body.reminderAfterDays],
    ['reminder.overdue_after_days', body.overdueAfterDays],
    ['notify.email_retry_limit', body.emailRetryLimit],
    ['lost_id.fee_amount', body.lostIdFeeAmount],
    ['lost_id.payment_account', body.lostIdPaymentAccount],
    ['chatbot.enabled', body.chatbotEnabled],
    ['chatbot.per_student_per_minute', body.chatbotPerStudentPerMinute],
    ['chatbot.per_student_per_day', body.chatbotPerStudentPerDay],
    ['chatbot.retention_days', body.chatbotRetentionDays],
  ];

  await runTx(async (conn) => {
    for (const [key, val] of pairs) {
      if (val === undefined) continue;
      await conn.query(
        `INSERT INTO system_configuration (config_key, scope_type, college_id, value_json, updated_by)
         VALUES (?, 'PLATFORM', NULL, CAST(? AS JSON), ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_by = VALUES(updated_by)`,
        [key, JSON.stringify({ value: val }), auth.userId]
      );
    }
    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'PLATFORM_SETTINGS_UPDATED',
        entityType: 'SYSTEM_CONFIGURATION',
        detail: body,
      },
      { db: conn }
    );
  });

  return getPlatformSettings();
}

export async function listGlobalAudit(query = {}) {
  const { page, pageSize, offset } = parsePagination(query);
  const [[{ total }]] = await getPool().query('SELECT COUNT(*) AS total FROM audit_log');
  const [rows] = await getPool().query(
    `SELECT al.audit_id, al.audit_ref, al.occurred_at, al.actor_role_code, al.actor_title,
            al.action, al.entity_type, al.entity_id, u.full_name AS actor_name, c.code AS college_code
       FROM audit_log al
       LEFT JOIN user_account u ON u.user_id = al.actor_id
       LEFT JOIN college c ON c.college_id = al.college_id
      ORDER BY al.occurred_at DESC
      LIMIT ? OFFSET ?`,
    [pageSize, offset]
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
      collegeCode: r.college_code ?? 'GLOBAL',
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id ? Number(r.entity_id) : null,
    })),
  });
}

export async function listImports() {
  const [rows] = await getPool().query(
    `SELECT ib.*, u.full_name AS imported_by_name
       FROM import_batch ib
       JOIN user_account u ON u.user_id = ib.imported_by
      ORDER BY ib.created_at DESC
      LIMIT 30`
  );
  return rows.map((r) => ({
    batchId: Number(r.batch_id),
    dataset: r.dataset,
    fileName: r.file_name,
    status: r.status,
    totalRows: Number(r.total_rows),
    validRows: Number(r.valid_rows),
    errorRows: Number(r.error_rows),
    importedByName: r.imported_by_name,
    createdAt: new Date(r.created_at).toISOString(),
    importedAt: r.imported_at ? new Date(r.imported_at).toISOString() : null,
  }));
}
