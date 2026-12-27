import {
  FORM_TYPE_CODE,
  REQUEST_STATUS,
  TASK_STATUS,
  COLLEGE_RECORD_STATE,
  STUDY_LEVEL,
  MODALITY,
} from '../config/constants.js';
import { withTransaction } from '../db/tx.js';
import { getStudent } from '../services/studentRecord.js';
import { writeAudit } from '../services/auditService.js';
import { writeRequestHistory } from '../services/historyService.js';
import {
  notifyUser,
  notifyOfficeOfficers,
  notifyCollegeAdmins,
} from '../services/notificationService.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';
import { toMysqlDatetime } from '../utils/dates.js';
import { assertAllowedTransition, loadTransitions } from './transitions.js';
import { resolveWorkflowRoute } from './routeResolver.js';
import { nextRequestReference } from './reference.js';
import { computeReturnLimitDate } from './deadlines.js';
import { validateFieldData } from './fieldValidation.js';
import {
  findNextWaitingTask,
  arePrecedingTasksApproved,
  activateTask,
  resumeReturnedTask,
} from './taskLifecycle.js';
import { generateCompletionRecord } from './completion.js';
import {
  ensureDraftPolicePayment,
  assertAndMarkPolicePaymentSubmitted,
  openIdReplacementPayment,
  verifyPaymentBeforeApprove,
  returnPaymentBeforeTaskReturn,
} from './payments.js';

/**
 * Pure eligibility rule (BR-052):
 * A student can only request clearance matching their own college and modality/level.
 * LOST_ID is available to any active student within their own college.
 */
export function assertStudentFormEligibility(student, formTypeCode) {
  if (!student) {
    throw Errors.forbidden(ERROR_CODES.NOT_ELIGIBLE_FOR_FORM, 'Student record not found.');
  }
  if (formTypeCode === FORM_TYPE_CODE.LOST_ID) return;

  if (
    formTypeCode === FORM_TYPE_CODE.UNDERGRADUATE &&
    (student.level !== STUDY_LEVEL.UNDERGRADUATE || student.modality !== MODALITY.REGULAR)
  ) {
    throw Errors.forbidden(
      ERROR_CODES.NOT_ELIGIBLE_FOR_FORM,
      'Undergraduate regular clearance is restricted to regular undergraduate students.'
    );
  }
  if (
    formTypeCode === FORM_TYPE_CODE.EVENING &&
    student.modality !== MODALITY.EVENING
  ) {
    throw Errors.forbidden(
      ERROR_CODES.NOT_ELIGIBLE_FOR_FORM,
      'Evening clearance is restricted to evening modality students.'
    );
  }
  if (
    formTypeCode === FORM_TYPE_CODE.GRADUATE &&
    student.level !== STUDY_LEVEL.GRADUATE
  ) {
    throw Errors.forbidden(
      ERROR_CODES.NOT_ELIGIBLE_FOR_FORM,
      'Graduate clearance is restricted to graduate students.'
    );
  }
}

export function buildPrefilledRecordFields(fieldDefs, student) {
  const data = {};
  for (const def of fieldDefs) {
    if (def.source !== 'RECORD') continue;
    const attr = def.record_attribute;
    if (attr === 'full_name') data[def.field_key] = student.fullName;
    else if (attr === 'student_number') data[def.field_key] = student.studentNumber;
    else if (attr === 'college') data[def.field_key] = student.college.name;
    else if (attr === 'department') data[def.field_key] = student.department;
    else if (attr === 'program') data[def.field_key] = student.program;
    else if (attr === 'modality') data[def.field_key] = student.modality;
    else if (attr === 'level') data[def.field_key] = student.level;
    else if (attr === 'is_foreign') data[def.field_key] = student.isForeign;
    else if (attr === 'year_class') data[def.field_key] = student.yearClass;
    else if (attr === 'semester') data[def.field_key] = student.semester;
  }
  return data;
}

export async function createDraft({ studentId, formTypeCode }) {
  return withTransaction(async (conn) => {
    const student = await getStudent(studentId, { db: conn });
    assertStudentFormEligibility(student, formTypeCode);

    const [[formType]] = await conn.query(
      "SELECT * FROM form_type WHERE type_code = ? AND status = 'ACTIVE' LIMIT 1",
      [formTypeCode]
    );
    if (!formType) throw Errors.notFound('Form type not found.');

    const [[openReq]] = await conn.query(
      `SELECT request_id FROM clearance_request
        WHERE student_id = ? AND form_type_id = ? AND status IN ('DRAFT','IN_REVIEW','RETURNED')
        LIMIT 1`,
      [studentId, formType.form_type_id]
    );
    if (openReq) {
      throw Errors.conflict(
        ERROR_CODES.OPEN_REQUEST_EXISTS,
        'You already have an open request of this type.',
        [{ field: 'requestId', message: String(openReq.request_id) }]
      );
    }

    const [[workflow]] = await conn.query(
      `SELECT workflow_id FROM workflow_definition
        WHERE form_type_id = ? AND status = 'ACTIVE'
        ORDER BY version_no DESC LIMIT 1`,
      [formType.form_type_id]
    );
    if (!workflow) throw Errors.conflict(ERROR_CODES.WORKFLOW_INVALID, 'No active workflow found.');

    const [fieldDefs] = await conn.query(
      'SELECT * FROM form_field_definition WHERE form_type_id = ? ORDER BY sort_order',
      [formType.form_type_id]
    );

    const [res] = await conn.query(
      `INSERT INTO clearance_request (student_id, form_type_id, workflow_id, college_id, status)
       VALUES (?, ?, ?, ?, ?)`,
      [studentId, formType.form_type_id, workflow.workflow_id, student.college.collegeId, REQUEST_STATUS.DRAFT]
    );
    const requestId = Number(res.insertId);
    const prefilled = buildPrefilledRecordFields(fieldDefs, student);

    await conn.query(
      `INSERT INTO request_version (request_id, version_no, kind, field_data, created_by)
       VALUES (?, 0, 'DRAFT', ?, ?)`,
      [requestId, JSON.stringify(prefilled), studentId]
    );

    if (formTypeCode === FORM_TYPE_CODE.LOST_ID) {
      await ensureDraftPolicePayment(conn, {
        requestId,
        formTypeId: formType.form_type_id,
        collegeId: student.college.collegeId,
      });
    }

    return { requestId, workflowId: Number(workflow.workflow_id) };
  });
}

export async function submit({ requestId, studentId }) {
  return withTransaction(async (conn) => {
    const transitions = await loadTransitions(conn);
    const [[reqRow]] = await conn.query(
      `SELECT cr.*, ft.type_code, ft.ref_code, ft.return_limit_days, ft.return_limit_field
         FROM clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
        WHERE cr.request_id = ? AND cr.student_id = ?
        FOR UPDATE`,
      [requestId, studentId]
    );
    if (!reqRow) throw Errors.notFound();

    const nextStatus = assertAllowedTransition(transitions, {
      entityType: 'REQUEST',
      fromStatus: reqRow.status,
      action: 'SUBMIT',
      actorKind: 'STUDENT',
    });

    const [[draftVer]] = await conn.query(
      "SELECT field_data FROM request_version WHERE request_id = ? AND kind = 'DRAFT' LIMIT 1",
      [requestId]
    );
    const fieldData =
      typeof draftVer?.field_data === 'string'
        ? JSON.parse(draftVer.field_data)
        : draftVer?.field_data || {};

    const [fieldDefs] = await conn.query(
      'SELECT * FROM form_field_definition WHERE form_type_id = ? ORDER BY sort_order',
      [reqRow.form_type_id]
    );
    const validationErrors = validateFieldData(fieldDefs, fieldData);
    if (validationErrors.length > 0) {
      throw Errors.validation('Some fields need your attention.', validationErrors);
    }

    if (reqRow.type_code === FORM_TYPE_CODE.LOST_ID) {
      await assertAndMarkPolicePaymentSubmitted(conn, requestId);
    }

    // Drafts always submit against the latest ACTIVE workflow version so workflow updates
    // apply to newly submitted drafts while already-submitted requests keep their original route.
    const [[activeWorkflow]] = await conn.query(
      `SELECT workflow_id
         FROM workflow_definition
        WHERE form_type_id = ? AND status = 'ACTIVE'
        ORDER BY version_no DESC
        LIMIT 1`,
      [reqRow.form_type_id]
    );
    if (!activeWorkflow) {
      throw Errors.conflict(ERROR_CODES.WORKFLOW_INVALID, 'No active workflow found.');
    }
    const effectiveWorkflowId = Number(activeWorkflow.workflow_id);
    if (effectiveWorkflowId !== Number(reqRow.workflow_id)) {
      await conn.query(
        'UPDATE clearance_request SET workflow_id = ? WHERE request_id = ?',
        [effectiveWorkflowId, requestId]
      );
      reqRow.workflow_id = effectiveWorkflowId;
    }

    const student = await getStudent(studentId, { db: conn });
    const [stages] = await conn.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS default_office_title,
              ot.is_department_scoped, r.default_title AS default_role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no`,
      [effectiveWorkflowId]
    );
    const [offices] = await conn.query("SELECT * FROM office WHERE status = 'ACTIVE'");
    const [ccs] = await conn.query("SELECT * FROM cross_college_scope WHERE status = 'ACTIVE'");

    const resolvedRoute = resolveWorkflowRoute({
      stages,
      formTypeId: reqRow.form_type_id,
      formTypeCode: reqRow.type_code,
      student,
      offices,
      crossCollegeScopes: ccs,
    });

    const missingOffices = resolvedRoute.filter((step) => step.applies && !step.officeId);
    if (missingOffices.length > 0) {
      const names = missingOffices.map((s) => s.officeTitle || s.officeTypeCode).join(', ');
      throw Errors.conflict(
        ERROR_CODES.WORKFLOW_INVALID,
        `Cannot submit yet — the following clearing office(s) are not configured for your college: ${names}. Ask your College or System Administrator to create or activate them in Offices.`
      );
    }

    const applyingOfficeIds = [
      ...new Set(resolvedRoute.filter((step) => step.applies && step.officeId).map((s) => s.officeId)),
    ];
    if (applyingOfficeIds.length > 0) {
      const [staffedRows] = await conn.query(
        `SELECT DISTINCT office_id
           FROM v_active_role_assignment
          WHERE office_id IN (?)
            AND is_approving = 1`,
        [applyingOfficeIds]
      );
      const staffedSet = new Set(staffedRows.map((r) => Number(r.office_id)));
      const unstaffed = resolvedRoute.filter(
        (step) => step.applies && step.officeId && !staffedSet.has(Number(step.officeId))
      );
      if (unstaffed.length > 0) {
        const names = unstaffed.map((s) => s.officeTitle || s.officeTypeCode).join(', ');
        throw Errors.conflict(
          ERROR_CODES.WORKFLOW_INVALID,
          `Cannot submit yet — the following clearing office(s) have no active officer assigned: ${names}. Ask your College or System Administrator to assign an active officer.`
        );
      }
    }

    const referenceNo = await nextRequestReference(conn, {
      formTypeId: reqRow.form_type_id,
      refCode: reqRow.ref_code,
    });
    const returnLimitDate = computeReturnLimitDate(reqRow, fieldData);
    const now = new Date();

    await conn.query(
      `INSERT INTO request_version (request_id, version_no, kind, field_data, created_by)
       VALUES (?, 1, 'SUBMITTED', ?, ?)`,
      [requestId, JSON.stringify(fieldData), studentId]
    );

    const insertedTasks = [];
    for (const step of resolvedRoute) {
      const [tRes] = await conn.query(
        `INSERT INTO clearance_task (request_id, stage_id, sequence_no, office_id, task_status, skip_reason)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [requestId, step.stageId, step.sequenceNo, step.officeId, step.initialTaskStatus, step.skipReason]
      );
      insertedTasks.push({
        task_id: Number(tRes.insertId),
        sequence_no: step.sequenceNo,
        office_id: step.officeId,
        office_type_id: step.officeTypeId,
        task_status: step.initialTaskStatus,
      });
    }

    const firstTask = findNextWaitingTask(insertedTasks);
    if (!firstTask) {
      throw Errors.conflict(ERROR_CODES.WORKFLOW_INVALID, 'Workflow has no applicable stages.');
    }

    await activateTask(conn, firstTask, { activatedAt: now });

    await conn.query(
      `UPDATE clearance_request
          SET reference_no = ?, status = ?, current_task_id = ?, return_limit_date = ?, submitted_at = ?
        WHERE request_id = ?`,
      [referenceNo, nextStatus, firstTask.task_id, returnLimitDate, toMysqlDatetime(now), requestId]
    );

    await writeRequestHistory(
      { requestId, eventType: 'SUBMITTED', actorUserId: studentId, taskId: firstTask.task_id, detail: { referenceNo } },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: studentId,
        actorRoleCode: 'ROLE_STUDENT',
        collegeId: reqRow.college_id,
        action: 'REQUEST_SUBMITTED',
        entityType: 'CLEARANCE_REQUEST',
        entityId: requestId,
        requestId,
        detail: { referenceNo, formTypeCode: reqRow.type_code },
      },
      { db: conn }
    );

    await notifyUser(
      {
        userId: studentId,
        requestId,
        taskId: firstTask.task_id,
        type: 'SYSTEM',
        title: `Clearance request ${referenceNo} submitted`,
        body: 'Your request has been routed to the first clearing office.',
        linkPath: `/student/requests/${requestId}`,
      },
      { db: conn }
    );
    await notifyOfficeOfficers(
      {
        officeId: firstTask.office_id,
        requestId,
        taskId: firstTask.task_id,
        type: 'NEW_TASK',
        title: `New clearance task: ${referenceNo}`,
        body: 'A student clearance request is awaiting your office review.',
        linkPath: `/office/tasks/${firstTask.task_id}`,
      },
      { db: conn }
    );

    return { requestId, referenceNo, status: nextStatus, currentTaskId: firstTask.task_id };
  });
}

export async function approve({
  taskId,
  officerUserId,
  actorRoleCode,
  actorTitle,
  internalNote = null,
  verifyPayment = false,
  officeId = null,
  officeTypeCode = null,
}) {
  return withTransaction(async (conn) => {
    const transitions = await loadTransitions(conn);
    const [[task]] = await conn.query(
      `SELECT ct.*, cr.college_id, cr.student_id, cr.reference_no, cr.form_type_id,
              cr.status AS request_status, ws.office_type_id, ot.type_code AS office_type_code,
              ft.type_code AS form_type_code
         FROM clearance_task ct
         JOIN clearance_request cr ON cr.request_id = ct.request_id
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ct.task_id = ?
        FOR UPDATE`,
      [taskId]
    );
    if (!task) throw Errors.notFound();

    const [[paymentReq]] = await conn.query(
      `SELECT payment_code FROM payment_type
        WHERE form_type_id = ? AND verify_office_type_id = ? AND is_required = 1
        LIMIT 1`,
      [task.form_type_id, task.office_type_id]
    );
    if (paymentReq && !verifyPayment) {
      throw Errors.conflict(
        ERROR_CODES.PAYMENT_VERIFICATION_REQUIRED,
        'This stage requires payment verification before approval.'
      );
    }

    const [allTasks] = await conn.query(
      `SELECT ct.*, ws.office_type_id, ot.type_code AS office_type_code
         FROM clearance_task ct
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ct.request_id = ?
        ORDER BY ct.sequence_no`,
      [task.request_id]
    );

    if (!arePrecedingTasksApproved(allTasks, task.sequence_no)) {
      throw Errors.conflict(
        ERROR_CODES.TASK_NOT_PENDING,
        'All preceding mandatory offices must approve first.'
      );
    }

    const nextTaskStatus = assertAllowedTransition(transitions, {
      entityType: 'TASK',
      fromStatus: task.task_status,
      action: 'APPROVE',
      actorKind: 'OFFICER',
    });

    if (paymentReq && verifyPayment) {
      await verifyPaymentBeforeApprove(conn, {
        task,
        officerUserId,
        actorRoleCode,
        actorTitle,
        officeId: officeId ?? task.office_id,
        officeTypeCode: officeTypeCode ?? task.office_type_code,
      });
    }

    const now = new Date();
    await conn.query(
      `INSERT INTO approval_decision (task_id, decided_by, decision_type, internal_note, round_no)
       VALUES (?, ?, 'APPROVED', ?, ?)`,
      [taskId, officerUserId, internalNote, task.round_no]
    );
    await conn.query(
      'UPDATE clearance_task SET task_status = ?, decided_at = ? WHERE task_id = ?',
      [nextTaskStatus, toMysqlDatetime(now), taskId]
    );

    await writeRequestHistory(
      { requestId: task.request_id, eventType: 'APPROVED', actorUserId: officerUserId, officeId: task.office_id, taskId },
      { db: conn }
    );

    const remaining = allTasks.map((t) =>
      Number(t.task_id) === Number(taskId) ? { ...t, task_status: TASK_STATUS.APPROVED } : t
    );
    const nextWaiting = findNextWaitingTask(remaining);

    if (nextWaiting) {
      await activateTask(conn, nextWaiting, { activatedAt: now });
      await conn.query(
        'UPDATE clearance_request SET current_task_id = ? WHERE request_id = ?',
        [nextWaiting.task_id, task.request_id]
      );
      if (
        task.form_type_code === FORM_TYPE_CODE.LOST_ID &&
        nextWaiting.office_type_code === 'REGISTRAR'
      ) {
        await openIdReplacementPayment(conn, {
          requestId: task.request_id,
          formTypeId: task.form_type_id,
          collegeId: task.college_id,
          studentId: task.student_id,
          referenceNo: task.reference_no,
        });
      }
      await writeAudit(
        {
          actorId: officerUserId,
          actorRoleCode,
          actorTitle,
          collegeId: task.college_id,
          action: 'TASK_APPROVED',
          entityType: 'CLEARANCE_TASK',
          entityId: taskId,
          requestId: task.request_id,
          detail: { nextTaskId: nextWaiting.task_id },
        },
        { db: conn }
      );
      await notifyUser(
        {
          userId: task.student_id,
          requestId: task.request_id,
          taskId,
          type: 'DECISION',
          title: `Stage approved on ${task.reference_no}`,
          body: 'Your clearance request moved to the next office.',
          linkPath: `/student/requests/${task.request_id}`,
        },
        { db: conn }
      );
      await notifyOfficeOfficers(
        {
          officeId: nextWaiting.office_id,
          requestId: task.request_id,
          taskId: nextWaiting.task_id,
          type: 'NEW_TASK',
          title: `Clearance task ready: ${task.reference_no}`,
          body: 'Previous stages are approved. This request is now ready for your office review.',
          linkPath: `/office/tasks/${nextWaiting.task_id}`,
        },
        { db: conn }
      );
      return {
        completed: false,
        requestId: Number(task.request_id),
        requestStatus: task.request_status,
        nextTaskId: Number(nextWaiting.task_id),
      };
    }

    // Last stage approved -> COMPLETED (BR-053)
    const completedStatus = assertAllowedTransition(transitions, {
      entityType: 'REQUEST',
      fromStatus: task.request_status,
      action: 'COMPLETE',
      actorKind: 'SYSTEM',
    });

    await conn.query(
      'UPDATE clearance_request SET status = ?, current_task_id = NULL, completed_at = ? WHERE request_id = ?',
      [completedStatus, toMysqlDatetime(now), task.request_id]
    );
    await conn.query(
      `INSERT INTO college_record (request_id, college_id, record_state)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE record_state = record_state`,
      [task.request_id, task.college_id, COLLEGE_RECORD_STATE.NEW]
    );
    const completion = await generateCompletionRecord(conn, task.request_id);
    await writeRequestHistory(
      { requestId: task.request_id, eventType: 'COMPLETED', actorUserId: officerUserId, officeId: task.office_id, taskId },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: officerUserId,
        actorRoleCode,
        actorTitle,
        collegeId: task.college_id,
        action: 'REQUEST_COMPLETED',
        entityType: 'CLEARANCE_REQUEST',
        entityId: task.request_id,
        requestId: task.request_id,
      },
      { db: conn }
    );
    await notifyUser(
      {
        userId: task.student_id,
        requestId: task.request_id,
        taskId,
        type: 'COMPLETED',
        title: `Clearance completed: ${task.reference_no}`,
        body: 'All offices have approved your clearance. Your official PDF Completion Record is ready.',
        linkPath: `/student/requests/${task.request_id}/record`,
      },
      { db: conn }
    );
    await notifyCollegeAdmins(
      {
        collegeId: task.college_id,
        requestId: task.request_id,
        type: 'COMPLETED',
        title: `Completed clearance ready for filing: ${task.reference_no}`,
        body: 'Registrar final approval completed this request. Record it in the College Records console.',
        linkPath: '/college/records',
      },
      { db: conn }
    );

    return {
      completed: true,
      requestId: Number(task.request_id),
      requestStatus: completedStatus,
      nextTaskId: null,
      completion,
    };
  });
}

export async function returnTask({
  taskId,
  officerUserId,
  actorRoleCode,
  actorTitle,
  reasonCategoryId = null,
  reason,
  internalNote = null,
  correctItemIds = [],
  returnPayment = false,
  officeId = null,
  officeTypeCode = null,
}) {
  if (!reason || !String(reason).trim()) {
    throw Errors.validation('A written return reason is required.', [
      { field: 'reason', message: 'Required.' },
    ]);
  }

  return withTransaction(async (conn) => {
    const transitions = await loadTransitions(conn);
    const [[task]] = await conn.query(
      `SELECT ct.*, cr.college_id, cr.student_id, cr.reference_no, cr.status AS request_status,
              ot.type_code AS office_type_code
         FROM clearance_task ct
         JOIN clearance_request cr ON cr.request_id = ct.request_id
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ct.task_id = ?
        FOR UPDATE`,
      [taskId]
    );
    if (!task) throw Errors.notFound();

    const nextTaskStatus = assertAllowedTransition(transitions, {
      entityType: 'TASK',
      fromStatus: task.task_status,
      action: 'RETURN',
      actorKind: 'OFFICER',
    });
    const nextReqStatus = assertAllowedTransition(transitions, {
      entityType: 'REQUEST',
      fromStatus: task.request_status,
      action: 'RETURN',
      actorKind: 'SYSTEM',
    });

    if (returnPayment) {
      await returnPaymentBeforeTaskReturn(conn, {
        task,
        officerUserId,
        actorRoleCode,
        actorTitle,
        officeId: officeId ?? task.office_id,
        officeTypeCode: officeTypeCode ?? task.office_type_code,
        reason,
      });
    }

    const now = new Date();
    await conn.query(
      `INSERT INTO approval_decision
         (task_id, decided_by, decision_type, reason_category_id, reason, internal_note, correct_item_ids, round_no)
       VALUES (?, ?, 'RETURNED', ?, ?, ?, ?, ?)`,
      [
        taskId,
        officerUserId,
        reasonCategoryId,
        reason.trim(),
        internalNote,
        JSON.stringify(correctItemIds),
        task.round_no,
      ]
    );

    await conn.query(
      'UPDATE clearance_task SET task_status = ?, decided_at = ? WHERE task_id = ?',
      [nextTaskStatus, toMysqlDatetime(now), taskId]
    );
    await conn.query(
      'UPDATE clearance_request SET status = ? WHERE request_id = ?',
      [nextReqStatus, task.request_id]
    );

    await writeRequestHistory(
      {
        requestId: task.request_id,
        eventType: 'RETURNED',
        actorUserId: officerUserId,
        officeId: task.office_id,
        taskId,
        detail: { reason: reason.trim() },
      },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: officerUserId,
        actorRoleCode,
        actorTitle,
        collegeId: task.college_id,
        action: 'TASK_RETURNED',
        entityType: 'CLEARANCE_TASK',
        entityId: taskId,
        requestId: task.request_id,
        detail: { reason: reason.trim() },
      },
      { db: conn }
    );
    await notifyUser(
      {
        userId: task.student_id,
        requestId: task.request_id,
        taskId,
        type: 'RETURNED',
        title: `Action needed on ${task.reference_no}`,
        body: `Your request was returned for correction: ${reason.trim()}`,
        linkPath: `/student/requests/${task.request_id}/correct`,
      },
      { db: conn }
    );

    return { taskId: Number(taskId), requestId: Number(task.request_id), requestStatus: nextReqStatus, status: nextReqStatus };
  });
}

export async function resubmit({ requestId, studentId, updatedFields = {}, explanation = null }) {
  return withTransaction(async (conn) => {
    const transitions = await loadTransitions(conn);
    const [[reqRow]] = await conn.query(
      'SELECT * FROM clearance_request WHERE request_id = ? AND student_id = ? FOR UPDATE',
      [requestId, studentId]
    );
    if (!reqRow) throw Errors.notFound();

    const nextReqStatus = assertAllowedTransition(transitions, {
      entityType: 'REQUEST',
      fromStatus: reqRow.status,
      action: 'RESUBMIT',
      actorKind: 'STUDENT',
    });

    const [[returnedTask]] = await conn.query(
      `SELECT ct.*, ws.office_type_id
         FROM clearance_task ct
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
        WHERE ct.request_id = ? AND ct.task_status = 'RETURNED'
        LIMIT 1`,
      [requestId]
    );
    if (!returnedTask) {
      throw Errors.conflict(ERROR_CODES.REQUEST_NOT_EDITABLE, 'No returned task to resume.');
    }

    assertAllowedTransition(transitions, {
      entityType: 'TASK',
      fromStatus: returnedTask.task_status,
      action: 'RESUBMIT',
      actorKind: 'STUDENT',
    });

    const [[latestVer]] = await conn.query(
      'SELECT version_no, field_data FROM request_version WHERE request_id = ? ORDER BY version_no DESC LIMIT 1',
      [requestId]
    );
    const prevData =
      typeof latestVer?.field_data === 'string'
        ? JSON.parse(latestVer.field_data)
        : latestVer?.field_data || {};
    const mergedData = { ...prevData, ...updatedFields };
    const nextVersionNo = Number(latestVer?.version_no ?? 0) + 1;

    await conn.query(
      `INSERT INTO request_version (request_id, version_no, kind, field_data, explanation, created_by)
       VALUES (?, ?, 'RESUBMITTED', ?, ?, ?)`,
      [requestId, nextVersionNo, JSON.stringify(mergedData), explanation, studentId]
    );

    const { roundNo } = await resumeReturnedTask(conn, returnedTask);

    await conn.query(
      'UPDATE clearance_request SET status = ?, current_task_id = ? WHERE request_id = ?',
      [nextReqStatus, returnedTask.task_id, requestId]
    );

    await writeRequestHistory(
      {
        requestId,
        eventType: 'RESUBMITTED',
        actorUserId: studentId,
        officeId: returnedTask.office_id,
        taskId: returnedTask.task_id,
        detail: { versionNo: nextVersionNo, roundNo },
      },
      { db: conn }
    );
    await writeAudit(
      {
        actorId: studentId,
        actorRoleCode: 'ROLE_STUDENT',
        collegeId: reqRow.college_id,
        action: 'REQUEST_RESUBMITTED',
        entityType: 'CLEARANCE_REQUEST',
        entityId: requestId,
        requestId,
        detail: { taskId: returnedTask.task_id, roundNo },
      },
      { db: conn }
    );
    await notifyOfficeOfficers(
      {
        officeId: returnedTask.office_id,
        requestId,
        taskId: returnedTask.task_id,
        type: 'RESUBMITTED',
        title: `Resubmitted clearance task: ${reqRow.reference_no}`,
        body: `Student resubmitted corrections (Round ${roundNo}).`,
        linkPath: `/office/tasks/${returnedTask.task_id}`,
      },
      { db: conn }
    );

    return { requestId, taskId: Number(returnedTask.task_id), roundNo, status: nextReqStatus };
  });
}

export async function cancel({ requestId, studentId, cancelReason = null }) {
  return withTransaction(async (conn) => {
    const transitions = await loadTransitions(conn);
    const [[reqRow]] = await conn.query(
      'SELECT * FROM clearance_request WHERE request_id = ? AND student_id = ? FOR UPDATE',
      [requestId, studentId]
    );
    if (!reqRow) throw Errors.notFound();

    const nextStatus = assertAllowedTransition(transitions, {
      entityType: 'REQUEST',
      fromStatus: reqRow.status,
      action: 'CANCEL',
      actorKind: 'STUDENT',
    });

    if (reqRow.status === REQUEST_STATUS.IN_REVIEW) {
      const [[decided]] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM approval_decision ad
           JOIN clearance_task ct ON ct.task_id = ad.task_id
          WHERE ct.request_id = ?`,
        [requestId]
      );
      if (Number(decided.cnt) > 0) {
        throw Errors.conflict(
          ERROR_CODES.CANCEL_NOT_ALLOWED,
          'Cannot cancel after an office has recorded a decision.'
        );
      }
    }

    const now = new Date();
    await conn.query(
      `UPDATE clearance_task SET task_status = 'CANCELLED'
        WHERE request_id = ? AND task_status IN ('WAITING','PENDING')`,
      [requestId]
    );
    await conn.query(
      `UPDATE clearance_request
          SET status = ?, current_task_id = NULL, cancelled_at = ?, cancel_reason = ?
        WHERE request_id = ?`,
      [nextStatus, toMysqlDatetime(now), cancelReason, requestId]
    );
    await writeRequestHistory(
      { requestId, eventType: 'CANCELLED', actorUserId: studentId, detail: { cancelReason } },
      { db: conn }
    );

    return { requestId, status: nextStatus };
  });
}

export const workflowEngine = {
  createDraft,
  submit,
  approve,
  returnTask,
  resubmit,
  cancel,
};
