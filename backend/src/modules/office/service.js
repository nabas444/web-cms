import { TASK_STATUS } from '../../config/constants.js';
import { workflowEngine } from '../../engine/index.js';
import { arePrecedingTasksApproved } from '../../engine/taskLifecycle.js';
import { deriveTaskDisplayState, toRouteDotState } from '../../engine/displayState.js';
import { formatFormNoLabel } from '../forms/service.js';
import { getPool } from '../../db/pool.js';
import { configService } from '../../services/configService.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import {
  buildAddisBuckets,
  computeTrend,
  findBucketKeyForDate,
  parseDashboardDateRange,
} from '../../utils/dateRange.js';
import { Errors } from '../../utils/errors.js';
import {
  findOfficeTaskQueue,
  findOfficeTaskCounts,
  findOfficeScopeBreakdown,
  findTaskReviewBundle,
  findMyDecisions,
  findRegistrarRecords,
  findRegistrarRecordById,
  findStudentPhotoFileForTask,
  insertRecordViewLog,
  findMyAccessLog,
} from './repo.js';
import { buildVerifyUrl } from '../../services/qrService.js';
import { readStoredFileBytes } from '../../services/fileStorage.js';

function getCallerOfficeId(auth) {
  const officeId = auth.primaryAssignment?.office_id;
  if (!officeId) throw Errors.forbidden('FORBIDDEN', 'No office assignment found.');
  return Number(officeId);
}

/**
 * Data minimisation helper (FR-029, BR-069): filters request field_data down to
 * the stage's configured `visible_fields` (or returns all when Registrar / ALL).
 */
export function filterVisibleFields(fieldData = {}, visibleFields = null) {
  if (!visibleFields || visibleFields === 'ALL') return fieldData;
  const list = typeof visibleFields === 'string' ? JSON.parse(visibleFields) : visibleFields;
  if (!Array.isArray(list) || list.includes('ALL')) return fieldData;
  const out = {};
  for (const key of list) {
    if (key in fieldData) out[key] = fieldData[key];
  }
  return out;
}

/**
 * Pure helper classifying a task handled by a cross-college office (Kennedy Library, UI-07):
 * - 6 Kilo campus UG/EV -> LOCAL
 * - All colleges GR/LI (or non-6-Kilo campus) -> CROSS_COLLEGE (BR-024, FR-047)
 */
export function deriveScopeTag({ officeScopeType, collegeCampus, typeCode }) {
  if (officeScopeType !== 'CROSS_COLLEGE') return 'LOCAL';
  if (collegeCampus === '6 Kilo' && (typeCode === 'UNDERGRADUATE' || typeCode === 'EVENING')) {
    return 'LOCAL';
  }
  return 'CROSS_COLLEGE';
}

export async function getOfficeDashboardData(auth, query = {}, { db = getPool(), now = new Date() } = {}) {
  const officeId = getCallerOfficeId(auth);
  const range = parseDashboardDateRange(query, { now });
  const isCrossCollege = auth.primaryAssignment.office_scope_type === 'CROSS_COLLEGE';
  const [snapshotCounts, queue, scopeInfo] = await Promise.all([
    findOfficeTaskCounts(officeId, db),
    findOfficeTaskQueue(officeId, { tab: 'PENDING', offset: 0, limit: 5 }, db),
    isCrossCollege ? findOfficeScopeBreakdown(officeId, db) : Promise.resolve(null),
  ]);

  // Period-filtered decided count & real workload series (strictly scoped to office_id)
  let decidedInPeriod = 0;
  let prevDecided = null;
  let workloadSeries = [];

  if (!range.isFullyFuture) {
    const decTimeSql = range.fromSql
      ? ' AND decided_at >= ? AND decided_at < ?'
      : ' AND decided_at IS NOT NULL';
    const decTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

    const actTimeSql = range.fromSql
      ? ' AND activated_at >= ? AND activated_at < ?'
      : ' AND activated_at IS NOT NULL';
    const actTimeParams = range.fromSql ? [range.fromSql, range.toSql] : [];

    const [[decRow]] = await db.query(
      `SELECT COUNT(*) AS cnt
         FROM clearance_task
        WHERE office_id = ? AND task_status = 'APPROVED'${decTimeSql}`,
      [officeId, ...decTimeParams]
    );
    decidedInPeriod = Number(decRow?.cnt ?? 0);

    if (range.prevFromSql && range.prevToSql) {
      const [[prevRow]] = await db.query(
        `SELECT COUNT(*) AS cnt
           FROM clearance_task
          WHERE office_id = ? AND task_status = 'APPROVED' AND decided_at >= ? AND decided_at < ?`,
        [officeId, range.prevFromSql, range.prevToSql]
      );
      prevDecided = Number(prevRow?.cnt ?? 0);
    }

    const [recDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(activated_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM clearance_task
        WHERE office_id = ?${actTimeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      [officeId, ...actTimeParams]
    );
    const [clrDaily] = await db.query(
      `SELECT DATE_FORMAT(DATE_ADD(decided_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS local_day,
              COUNT(*) AS cnt
         FROM clearance_task
        WHERE office_id = ? AND task_status IN ('APPROVED','RETURNED')${decTimeSql}
        GROUP BY local_day
        ORDER BY local_day ASC`,
      [officeId, ...decTimeParams]
    );

    const totalRec = recDaily.reduce((s, r) => s + Number(r.cnt || 0), 0);
    const totalClr = clrDaily.reduce((s, r) => s + Number(r.cnt || 0), 0);
    if (totalRec > 0 || totalClr > 0) {
      if (range.fromDate) {
        const buckets = buildAddisBuckets(range);
        const byKey = new Map(
          buckets.map((b) => [b.key, { label: b.label, received: 0, cleared: 0 }])
        );
        for (const r of recDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).received += Number(r.cnt || 0);
        }
        for (const r of clrDaily) {
          const k = findBucketKeyForDate(buckets, r.local_day);
          if (k && byKey.has(k)) byKey.get(k).cleared += Number(r.cnt || 0);
        }
        workloadSeries = [...byKey.values()];
      } else {
        const byMonth = new Map();
        for (const r of recDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, received: 0, cleared: 0 };
          cur.received += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        for (const r of clrDaily) {
          const m = String(r.local_day).slice(0, 7);
          const cur = byMonth.get(m) || { label: m, received: 0, cleared: 0 };
          cur.cleared += Number(r.cnt || 0);
          byMonth.set(m, cur);
        }
        workloadSeries = [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, pt]) => pt);
      }
    }
  } else if (range.prevFromSql && range.prevToSql) {
    const [[prevRow]] = await db.query(
      `SELECT COUNT(*) AS cnt
         FROM clearance_task
        WHERE office_id = ? AND task_status = 'APPROVED' AND decided_at >= ? AND decided_at < ?`,
      [officeId, range.prevFromSql, range.prevToSql]
    );
    prevDecided = Number(prevRow?.cnt ?? 0);
  }

  const decidedTrend = computeTrend(decidedInPeriod, prevDecided, range.trendLabel);

  // Real Office Calendar Events: withdrawal deadline + real SLA overdue due dates in this office's queue
  const calendarEvents = [];
  const withdrawalDate = await configService.get('deadline.withdrawal_date', {
    collegeId: auth.primaryAssignment.college_id || null,
    db,
  });
  if (withdrawalDate && /^\d{4}-\d{2}-\d{2}/.test(String(withdrawalDate))) {
    calendarEvents.push({
      date: String(withdrawalDate).slice(0, 10),
      title: 'Academic calendar withdrawal deadline',
    });
  }
  const [slaDueRows] = await db.query(
    `SELECT DATE_FORMAT(DATE_ADD(overdue_due_at, INTERVAL 3 HOUR), '%Y-%m-%d') AS due_day,
            COUNT(*) AS cnt
       FROM clearance_task
      WHERE office_id = ? AND task_status = 'PENDING' AND overdue_due_at IS NOT NULL
      GROUP BY due_day
      ORDER BY due_day ASC
      LIMIT 10`,
    [officeId]
  );
  for (const r of slaDueRows) {
    const n = Number(r.cnt || 0);
    calendarEvents.push({
      date: r.due_day,
      title: `SLA due cutoff (${n} pending task${n === 1 ? '' : 's'})`,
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
    office: {
      officeId,
      title: auth.primaryAssignment.office_title,
      officeTypeCode: auth.primaryAssignment.office_type_code,
      scopeType: auth.primaryAssignment.office_scope_type,
    },
    counts: {
      ...snapshotCounts,
      decided: decidedInPeriod,
    },
    trends: {
      decided: decidedTrend,
    },
    scopeBreakdown: scopeInfo
      ? { local: scopeInfo.local, crossCollege: scopeInfo.crossCollege }
      : null,
    workloadSeries,
    calendarEvents,
    previewTasks: queue.rows.map((r) => ({
      taskId: Number(r.task_id),
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      formName: r.form_name,
      typeCode: r.type_code,
      studentName: r.student_name,
      studentNumber: r.student_number,
      studentPhotoUrl: r.student_photo_file_id ? `/api/v1/files/${r.student_photo_file_id}` : null,
      collegeCode: r.college_code,
      scopeTag: deriveScopeTag({
        officeScopeType: auth.primaryAssignment.office_scope_type,
        collegeCampus: r.college_campus,
        typeCode: r.type_code,
      }),
      displayState: deriveTaskDisplayState(r),
      activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
    })),
  };
}

export async function listOfficeTasks(auth, query = {}) {
  const officeId = getCallerOfficeId(auth);
  const isCrossCollege = auth.primaryAssignment.office_scope_type === 'CROSS_COLLEGE';
  const parsedRange = query.dateRange ? parseDashboardDateRange(query) : null;
  const { page, pageSize, offset } = parsePagination(query);
  const [counts, { total, rows }, scopeInfo] = await Promise.all([
    findOfficeTaskCounts(officeId),
    findOfficeTaskQueue(officeId, {
      tab: (query.tab || 'PENDING').toUpperCase(),
      typeCode: query.typeCode || null,
      q: query.q || null,
      owningCollegeId: query.owningCollegeId || null,
      scopeTag: query.scopeTag ? String(query.scopeTag).toUpperCase() : null,
      dateRange: parsedRange,
      offset,
      limit: pageSize,
    }),
    isCrossCollege ? findOfficeScopeBreakdown(officeId) : Promise.resolve(null),
  ]);

  return {
    officeScopeType: auth.primaryAssignment.office_scope_type,
    counts,
    owningColleges: scopeInfo?.colleges || [],
    ...paginatedResult({
      page,
      pageSize,
      total,
      items: rows.map((r) => ({
        taskId: Number(r.task_id),
        requestId: Number(r.request_id),
        referenceNo: r.reference_no,
        typeCode: r.type_code,
        formName: r.form_name,
        officialFormNo: r.official_form_no ?? null,
        studentName: r.student_name,
        studentNumber: r.student_number,
        studentPhotoUrl: r.student_photo_file_id ? `/api/v1/files/${r.student_photo_file_id}` : null,
        collegeCode: r.college_code,
        collegeName: r.college_name,
        scopeTag: deriveScopeTag({
          officeScopeType: auth.primaryAssignment.office_scope_type,
          collegeCampus: r.college_campus,
          typeCode: r.type_code,
        }),
        displayState: deriveTaskDisplayState(r),
        roundNo: Number(r.round_no),
        activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : null,
        overdueAt: r.overdue_at ? new Date(r.overdue_at).toISOString() : null,
      })),
    }),
  };
}

export async function getNextPendingTask(auth) {
  const officeId = getCallerOfficeId(auth);
  const { rows } = await findOfficeTaskQueue(officeId, { tab: 'PENDING', offset: 0, limit: 1 });
  return rows[0] ? { taskId: Number(rows[0].task_id) } : { taskId: null };
}

export async function getTaskReview(auth, taskId) {
  const officeId = getCallerOfficeId(auth);
  const bundle = await findTaskReviewBundle(taskId, officeId);
  if (!bundle) throw Errors.notFound();

  const { task, latestVer, allTasks, checklist, documents, payment } = bundle;
  const rawFieldData =
    typeof latestVer?.field_data === 'string'
      ? JSON.parse(latestVer.field_data)
      : latestVer?.field_data || {};

  const visibleData =
    task.office_type_code === 'REGISTRAR'
      ? rawFieldData
      : filterVisibleFields(rawFieldData, task.visible_fields);

  const precedingOk = arePrecedingTasksApproved(allTasks, task.sequence_no);
  const requiresPaymentVerification = Boolean(payment);
  const paymentSubmitted = payment?.record?.verification_status === 'SUBMITTED';
  const canApprove =
    task.task_status === TASK_STATUS.PENDING &&
    precedingOk &&
    (!requiresPaymentVerification || paymentSubmitted);
  const canReturn = task.task_status === TASK_STATUS.PENDING;

  let blockedReason = null;
  if (!precedingOk) {
    blockedReason =
      'Approval is disabled until all mandatory preceding offices approve (BR-028, BR-050).';
  } else if (requiresPaymentVerification && !paymentSubmitted) {
    blockedReason =
      'Waiting for the student to upload required payment evidence before this stage can be verified.';
  }

  const paymentView = payment
    ? {
        paymentCode: payment.paymentType.payment_code,
        label: payment.paymentType.label_en,
        verificationStatus: payment.record?.verification_status || 'AWAITING_EVIDENCE',
        expectedAmount:
          payment.record?.expected_amount !== null && payment.record?.expected_amount !== undefined
            ? Number(payment.record.expected_amount)
            : null,
        expectedAccount: payment.record?.expected_account ?? null,
        receiptNo: payment.record?.receipt_no ?? null,
        receiptDate: payment.record?.receipt_date
          ? String(payment.record.receipt_date).slice(0, 10)
          : null,
        station: payment.record?.station ?? null,
        transactionId: payment.record?.transaction_id ?? null,
        paymentDate: payment.record?.payment_date
          ? String(payment.record.payment_date).slice(0, 10)
          : null,
        amountEntered:
          payment.record?.amount_entered !== null && payment.record?.amount_entered !== undefined
            ? Number(payment.record.amount_entered)
            : null,
        files: (payment.files || []).map((f) => ({
          fileId: Number(f.file_id),
          originalName: f.original_name,
          mimeType: f.mime_type,
          sizeBytes: Number(f.size_bytes),
          versionNo: Number(f.version_no),
          isCurrent: Boolean(f.is_current),
          uploadedAt: new Date(f.created_at).toISOString(),
          url: `/api/v1/files/${f.file_id}`,
        })),
      }
    : null;

  return {
    taskId: Number(task.task_id),
    requestId: Number(task.request_id),
    referenceNo: task.reference_no,
    typeCode: task.type_code,
    formName: task.form_name,
    formNoLabel: formatFormNoLabel(task.official_form_no, task.form_no_status),
    taskStatus: task.task_status,
    displayState: deriveTaskDisplayState(task),
    roundNo: Number(task.round_no),
    officeTitle: task.office_title,
    officeTypeCode: task.office_type_code,
    isCrossCollege: task.office_scope_type === 'CROSS_COLLEGE',
    scopeTag: deriveScopeTag({
      officeScopeType: task.office_scope_type,
      collegeCampus: task.college_campus,
      typeCode: task.type_code,
    }),
    owningCollegeCode: task.college_code ?? null,
    owningCollegeName: task.college_name ?? null,
    ownershipNotice:
      deriveScopeTag({
        officeScopeType: task.office_scope_type,
        collegeCampus: task.college_campus,
        typeCode: task.type_code,
      }) === 'CROSS_COLLEGE'
        ? `Cross-college review: this request remains owned by ${task.college_name} (${task.college_code}) and its completed record stays at the originating college (BR-024, FR-047, BR-058).`
        : null,
    activatedAt: task.activated_at ? new Date(task.activated_at).toISOString() : null,
    visibleFields: visibleData,
    requiresPaymentVerification,
    payment: paymentView,
    studentPhotoUrl:
      task.office_type_code === 'CAMPUS_POLICE'
        ? `/api/v1/office/tasks/${task.task_id}/student-photo`
        : null,
    precedingRoute: allTasks
      .filter((t) => Number(t.sequence_no) < Number(task.sequence_no))
      .map((t) => ({
        sequenceNo: Number(t.sequence_no),
        officeTitle: t.office_title,
        state: toRouteDotState(t.task_status),
        decidedAt: t.decided_at ? new Date(t.decided_at).toISOString() : null,
      })),
    checklist: checklist.map((c) => ({
      checklistItemId: Number(c.checklist_item_id),
      label: c.label_en,
      isOptional: Boolean(c.is_optional),
    })),
    documents: documents.map((d) => ({
      fileId: Number(d.file_id),
      originalName: d.original_name,
      mimeType: d.mime_type,
      sizeBytes: Number(d.size_bytes),
      versionNo: Number(d.version_no),
      uploadedAt: new Date(d.created_at).toISOString(),
      isCurrent: Boolean(d.is_current),
      url: `/api/v1/files/${d.file_id}`,
    })),
    actions: {
      canApprove,
      canReturn,
      blockedReason,
    },
  };
}

export async function approveOfficeTask(auth, taskId, body) {
  const officeId = getCallerOfficeId(auth);
  const bundle = await findTaskReviewBundle(taskId, officeId);
  if (!bundle) throw Errors.notFound();

  return workflowEngine.approve({
    taskId,
    officerUserId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    actorTitle: auth.primaryAssignment.default_title,
    internalNote: body.internalNote ?? null,
  });
}

export async function returnOfficeTask(auth, taskId, body) {
  const officeId = getCallerOfficeId(auth);
  const bundle = await findTaskReviewBundle(taskId, officeId);
  if (!bundle) throw Errors.notFound();

  return workflowEngine.returnTask({
    taskId,
    officerUserId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    actorTitle: auth.primaryAssignment.default_title,
    reasonCategoryId: body.reasonCategoryId ?? null,
    reason: body.reason,
    internalNote: body.internalNote ?? null,
    correctItemIds: body.correctItemIds,
  });
}

export async function listMyDecisions(auth, query = {}) {
  const { page, pageSize, offset } = parsePagination(query);
  const decisionType =
    query.tab === 'APPROVED' ? 'APPROVED' : query.tab === 'RETURNED' ? 'RETURNED' : null;
  const { total, rows } = await findMyDecisions(auth.userId, { decisionType, offset, limit: pageSize });
  return paginatedResult({
    page,
    pageSize,
    total,
    items: rows.map((r) => ({
      decisionId: Number(r.decision_id),
      taskId: Number(r.task_id),
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      formName: r.form_name,
      studentName: r.student_name,
      decisionType: r.decision_type,
      reason: r.reason ?? null,
      roundNo: Number(r.round_no),
      decidedAt: new Date(r.decided_at).toISOString(),
    })),
  });
}

export async function listRegistrarRecords(auth, query = {}) {
  const collegeId = auth.primaryAssignment?.college_id;
  if (!collegeId) throw Errors.forbidden('FORBIDDEN', 'College scope required.');
  const { page, pageSize, offset } = parsePagination(query);
  const { total, rows } = await findRegistrarRecords(collegeId, {
    typeCode: query.typeCode || null,
    q: query.q || null,
    offset,
    limit: pageSize,
  });
  return paginatedResult({
    page,
    pageSize,
    total,
    items: rows.map((r) => ({
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      typeCode: r.type_code,
      formName: r.form_name,
      formNoLabel: formatFormNoLabel(r.official_form_no, r.form_no_status),
      studentName: r.student_name,
      studentNumber: r.student_number,
      studentPhotoUrl: r.student_photo_file_id ? `/api/v1/files/${r.student_photo_file_id}` : null,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      qrToken: r.qr_token ?? null,
      hashShort: r.pdf_hash ? String(r.pdf_hash).slice(0, 12) : null,
    })),
  });
}

export async function getRegistrarRecord(auth, requestId) {
  const collegeId = auth.primaryAssignment?.college_id;
  if (!collegeId) throw Errors.forbidden('FORBIDDEN', 'College scope required.');
  const row = await findRegistrarRecordById(collegeId, requestId);
  if (!row) throw Errors.notFound();
  const snap = typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;
  return {
    requestId: Number(row.request_id),
    referenceNo: row.reference_no,
    typeCode: row.type_code,
    formName: row.form_name,
    formNoLabel: formatFormNoLabel(row.official_form_no, row.form_no_status),
    studentName: row.student_name,
    studentNumber: row.student_number,
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    approvals: snap?.approvals || [],
    hashShort: row.pdf_hash ? String(row.pdf_hash).slice(0, 12) : null,
    templateVersion: row.template_version,
    verifyUrl: buildVerifyUrl(row.qr_token),
    pdfUrl: `/api/v1/requests/${row.request_id}/completion/pdf`,
  };
}

export async function verifyPaymentAndApproveOfficeTask(auth, taskId, body) {
  const officeId = getCallerOfficeId(auth);
  const bundle = await findTaskReviewBundle(taskId, officeId);
  if (!bundle) throw Errors.notFound();

  return workflowEngine.approve({
    taskId,
    officerUserId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    actorTitle: auth.primaryAssignment.default_title,
    internalNote: body.internalNote ?? null,
    verifyPayment: true,
    officeId,
    officeTypeCode: auth.primaryAssignment.office_type_code,
  });
}

export async function returnPaymentEvidenceOfficeTask(auth, taskId, body) {
  const officeId = getCallerOfficeId(auth);
  const bundle = await findTaskReviewBundle(taskId, officeId);
  if (!bundle) throw Errors.notFound();

  return workflowEngine.returnTask({
    taskId,
    officerUserId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    actorTitle: auth.primaryAssignment.default_title,
    reasonCategoryId: body.reasonCategoryId ?? null,
    reason: body.reason,
    internalNote: body.internalNote ?? null,
    correctItemIds: body.correctItemIds,
    returnPayment: true,
    officeId,
    officeTypeCode: auth.primaryAssignment.office_type_code,
  });
}

/**
 * Campus Police only: opens student photo and writes append-only record_view_log (FR-113).
 */
export async function getStudentPhotoForTask(auth, taskId) {
  const officeId = getCallerOfficeId(auth);
  const row = await findStudentPhotoFileForTask(taskId, officeId);
  if (!row) throw Errors.notFound();

  await insertRecordViewLog({
    viewerId: auth.userId,
    requestId: row.request_id,
    studentId: row.student_id,
    item: 'STUDENT_PHOTO',
    fileId: row.photo_file_id ?? null,
  });

  if (!row.photo_file_id || !row.stored_path) {
    throw Errors.notFound('Student has no photo on file.');
  }

  const bytes = await readStoredFileBytes({
    file_id: row.photo_file_id,
    stored_path: row.stored_path,
    storage_driver: row.storage_driver,
  });
  return {
    bytes,
    mimeType: row.mime_type || 'image/jpeg',
    originalName: row.original_name || 'student-photo.jpg',
  };
}

export async function listMyAccessLog(auth, query = {}) {
  const { page, pageSize, offset } = parsePagination(query);
  const { total, rows } = await findMyAccessLog(auth.userId, { offset, limit: pageSize });
  return paginatedResult({
    page,
    pageSize,
    total,
    items: rows.map((r) => ({
      viewId: Number(r.view_id),
      requestId: Number(r.request_id),
      referenceNo: r.reference_no,
      studentName: r.student_name,
      studentNumber: r.student_number ?? null,
      item: r.item,
      fileId: r.file_id ? Number(r.file_id) : null,
      viewedAt: new Date(r.viewed_at).toISOString(),
    })),
  });
}
