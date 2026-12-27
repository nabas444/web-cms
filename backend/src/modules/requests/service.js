import { REQUEST_STATUS, TASK_STATUS, PAYMENT_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { workflowEngine } from '../../engine/index.js';
import { loadLostIdConfig, submitPaymentEvidence as submitPaymentSvc } from '../../engine/payments.js';
import { getStudent } from '../../services/studentRecord.js';
import { toRouteDotState } from '../../engine/displayState.js';
import { buildNextStepText } from '../../engine/nextStep.js';
import { saveUploadedFile } from '../../services/fileStorage.js';
import { formatFormNoLabel } from '../forms/service.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import {
  listStudentRequests,
  findStudentRequestFull,
  updateDraftFieldData,
  removeSupportingFile,
} from './repo.js';

function primaryActionFor(status) {
  if (status === REQUEST_STATUS.DRAFT) return 'CONTINUE';
  if (status === REQUEST_STATUS.RETURNED) return 'CORRECT';
  if (status === REQUEST_STATUS.COMPLETED) return 'DOWNLOAD_PDF';
  return 'VIEW';
}

/**
 * Pure helper enforcing DC-31: on resubmit, filters updatedFields so ONLY keys
 * explicitly listed in the returned decision's correctable_items can be changed.
 */
export function filterEditableResubmitFields(updatedFields = {}, correctItems = []) {
  const allowedKeys = new Set();
  for (const item of correctItems) {
    const keys =
      typeof item.field_keys === 'string' ? JSON.parse(item.field_keys) : item.field_keys || [];
    for (const k of keys) allowedKeys.add(k);
  }
  if (allowedKeys.size === 0) return {};
  const filtered = {};
  for (const [k, v] of Object.entries(updatedFields)) {
    if (allowedKeys.has(k)) filtered[k] = v;
  }
  return filtered;
}

export async function listMyRequests(studentId, query = {}) {
  const { page, pageSize, offset } = parsePagination(query);
  const { total, rows } = await listStudentRequests(studentId, {
    status: query.status || null,
    typeCode: query.typeCode || null,
    q: query.q || null,
    offset,
    limit: pageSize,
  });

  const items = rows.map((r) => ({
    requestId: Number(r.request_id),
    referenceNo: r.reference_no ?? null,
    typeCode: r.type_code,
    formName: r.form_name,
    status: r.status,
    currentOfficeTitle: r.current_office_title ?? null,
    returnedByOfficeTitle: r.status === REQUEST_STATUS.RETURNED ? r.current_office_title ?? null : null,
    submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
    updatedAt: new Date(r.updated_at).toISOString(),
    routeDots: [],
    primaryAction: primaryActionFor(r.status),
  }));

  return paginatedResult({ page, pageSize, total, items });
}

export async function getMyRequestDetail(requestId, studentId) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();

  const {
    reqRow,
    latestVer,
    fields,
    documentRequirements = [],
    tasks,
    files,
    history,
    hasDecisions,
    completionDocumentId,
    returnInfo,
  } = bundle;

  const fieldData =
    typeof latestVer?.field_data === 'string'
      ? JSON.parse(latestVer.field_data)
      : latestVer?.field_data || {};

  const isDraft = reqRow.status === REQUEST_STATUS.DRAFT;
  const isReturned = reqRow.status === REQUEST_STATUS.RETURNED;
  const canCancel =
    isDraft || (reqRow.status === REQUEST_STATUS.IN_REVIEW && !hasDecisions);

  return {
    requestId: Number(reqRow.request_id),
    referenceNo: reqRow.reference_no ?? null,
    typeCode: reqRow.type_code,
    formName: reqRow.form_name,
    officialFormNo: reqRow.official_form_no ?? null,
    formNoLabel: formatFormNoLabel(reqRow.official_form_no, reqRow.form_no_status),
    status: reqRow.status,
    submittedAt: reqRow.submitted_at ? new Date(reqRow.submitted_at).toISOString() : null,
    updatedAt: new Date(reqRow.updated_at).toISOString(),
    returnLimitDate: reqRow.return_limit_date
      ? String(reqRow.return_limit_date).slice(0, 10)
      : null,
    fieldData,
    fields: fields.map((f) => ({
      fieldKey: f.field_key,
      section: f.section,
      sortOrder: Number(f.sort_order),
      label: f.label_en,
      inputType: f.input_type,
      source: f.source,
      recordAttribute: f.record_attribute ?? null,
      options: typeof f.options === 'string' ? JSON.parse(f.options) : f.options ?? null,
      isRequired: Boolean(f.is_required),
      requiredWhen:
        typeof f.required_when === 'string' ? JSON.parse(f.required_when) : f.required_when ?? null,
      maxLength: f.max_length ? Number(f.max_length) : null,
      showInReview: Boolean(f.show_in_review),
      help: f.help_en ?? null,
    })),
    documentRequirements: documentRequirements.map((dr) => ({
      requirementId: Number(dr.requirement_id),
      requirementKey: dr.requirement_key,
      label: dr.label_en,
      isRequired: Boolean(dr.is_required),
      sortOrder: Number(dr.sort_order),
    })),
    documents: files.map((f) => ({
      fileId: Number(f.file_id),
      originalName: f.original_name,
      mimeType: f.mime_type,
      sizeBytes: Number(f.size_bytes),
      versionNo: Number(f.version_no),
      requirementKey: f.requirement_key ?? null,
      uploadedAt: new Date(f.created_at).toISOString(),
      isCurrent: Boolean(f.is_current),
      url: `/api/v1/files/${f.file_id}`,
    })),
    payments: [],
    route: tasks.map((t) => ({
      sequenceNo: Number(t.sequence_no),
      officeTitle: t.office_title,
      roleTitle: t.role_title,
      applies: t.task_status !== TASK_STATUS.SKIPPED,
      conditionLabel: t.skip_reason ?? null,
      state: toRouteDotState(t.task_status),
      taskId: Number(t.task_id),
      decidedAt: t.decided_at ? new Date(t.decided_at).toISOString() : null,
      isCrossCollege: t.scope_type === 'CROSS_COLLEGE',
    })),
    nextStep: buildNextStepText(reqRow, tasks),
    returnInfo: returnInfo
      ? {
          officeTitle: returnInfo.retDec.office_title,
          reason: returnInfo.retDec.reason,
          reasonCategory: returnInfo.retDec.reason_category ?? null,
          returnedAt: new Date(returnInfo.retDec.decided_at).toISOString(),
          roundNo: Number(returnInfo.retDec.round_no),
          correctItems: returnInfo.correctItems.map((ci) => ({
            itemId: Number(ci.item_id),
            itemKey: ci.item_key,
            label: ci.label_en,
            target: ci.target,
            fieldKeys:
              typeof ci.field_keys === 'string' ? JSON.parse(ci.field_keys) : ci.field_keys ?? [],
          })),
        }
      : null,
    completion: {
      available: Boolean(completionDocumentId),
      documentId: completionDocumentId,
    },
    actions: {
      canEdit: isDraft,
      canSubmit: isDraft,
      canDiscard: isDraft,
      canCancel,
      canResubmit: isReturned,
      openPayment: null,
    },
    history: history.map((h) => ({
      historyId: Number(h.history_id),
      eventType: h.event_type,
      officeTitle: h.office_title ?? null,
      actorName: h.actor_name ?? null,
      detail: typeof h.detail === 'string' ? JSON.parse(h.detail) : h.detail ?? null,
      createdAt: new Date(h.created_at).toISOString(),
    })),
  };
}

export async function createStudentRequest(studentId, typeCode) {
  const { requestId } = await workflowEngine.createDraft({ studentId, formTypeCode: typeCode });
  return getMyRequestDetail(requestId, studentId);
}

export async function saveStudentDraft(requestId, studentId, incomingFieldData) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();
  if (bundle.reqRow.status !== REQUEST_STATUS.DRAFT) {
    throw Errors.conflict(ERROR_CODES.REQUEST_NOT_EDITABLE, 'Only drafts can be edited.');
  }

  const prevData =
    typeof bundle.latestVer?.field_data === 'string'
      ? JSON.parse(bundle.latestVer.field_data)
      : bundle.latestVer?.field_data || {};

  // Protect RECORD-sourced fields from modification (DC-03)
  const recordKeys = new Set(
    bundle.fields.filter((f) => f.source === 'RECORD').map((f) => f.field_key)
  );
  const merged = { ...prevData };
  for (const [key, val] of Object.entries(incomingFieldData)) {
    if (!recordKeys.has(key)) {
      merged[key] = val;
    }
  }

  await updateDraftFieldData(requestId, merged);
  return getMyRequestDetail(requestId, studentId);
}

export const MAX_DOCUMENTS_PER_REQUEST = 10;

export function assertDocumentCountWithinLimit(currentFiles = [], { replacingExisting = false, maxFiles = MAX_DOCUMENTS_PER_REQUEST } = {}) {
  if (replacingExisting) return;
  const activeCount = currentFiles.filter((f) => f.is_current && !f.deleted_at).length;
  if (activeCount >= maxFiles) {
    throw Errors.validation(
      `Maximum of ${maxFiles} supporting documents per request reached. Remove an existing document before uploading another.`
    );
  }
}

export async function uploadDocumentForRequest(requestId, studentId, { file, requirementKey = null }) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();
  if (
    bundle.reqRow.status !== REQUEST_STATUS.DRAFT &&
    bundle.reqRow.status !== REQUEST_STATUS.RETURNED
  ) {
    throw Errors.conflict(ERROR_CODES.REQUEST_NOT_EDITABLE, 'Cannot upload documents in this state.');
  }

  const existing = requirementKey
    ? bundle.files.find((f) => f.requirement_key === requirementKey && f.is_current)
    : null;

  assertDocumentCountWithinLimit(bundle.files, { replacingExisting: Boolean(existing) });

  return saveUploadedFile({
    purpose: 'SUPPORTING_DOCUMENT',
    requestId,
    requirementKey,
    uploadedBy: studentId,
    originalName: file.originalname,
    mimeType: file.mimetype,
    buffer: file.buffer,
    replacesFileId: existing ? Number(existing.file_id) : null,
  });
}

export async function deleteDocumentFromDraft(requestId, fileId, studentId) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();
  if (bundle.reqRow.status !== REQUEST_STATUS.DRAFT) {
    throw Errors.conflict(ERROR_CODES.REQUEST_NOT_EDITABLE, 'Documents can only be removed while in draft.');
  }
  const removed = await removeSupportingFile(requestId, fileId);
  if (!removed) throw Errors.notFound();
}

export async function submitStudentRequest(requestId, studentId) {
  await workflowEngine.submit({ requestId, studentId });
  return getMyRequestDetail(requestId, studentId);
}

export async function discardStudentDraft(requestId, studentId) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();
  if (bundle.reqRow.status !== REQUEST_STATUS.DRAFT) {
    throw Errors.conflict(ERROR_CODES.CANCEL_NOT_ALLOWED, 'Only draft requests can be discarded.');
  }
  await workflowEngine.cancel({ requestId, studentId, cancelReason: 'Draft discarded by student' });
}

export async function cancelStudentRequest(requestId, studentId, reason) {
  await workflowEngine.cancel({ requestId, studentId, cancelReason: reason });
  return getMyRequestDetail(requestId, studentId);
}

export async function resubmitStudentRequest(requestId, studentId, { fieldData, explanation }) {
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle) throw Errors.notFound();
  const allowedUpdates = filterEditableResubmitFields(
    fieldData,
    bundle.returnInfo?.correctItems || []
  );
  await workflowEngine.resubmit({
    requestId,
    studentId,
    updatedFields: allowedUpdates,
    explanation,
  });
  return getMyRequestDetail(requestId, studentId);
}

export async function getStudentRequestHistory(requestId, studentId) {
  const detail = await getMyRequestDetail(requestId, studentId);
  return detail.history;
}

export async function getStudentPayments(requestId, studentId) {
  const db = getPool();
  const [[reqRow]] = await db.query(
    `SELECT cr.request_id, cr.college_id, cr.status, ft.type_code
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
      WHERE cr.request_id = ? AND cr.student_id = ?
      LIMIT 1`,
    [requestId, studentId]
  );
  if (!reqRow) throw Errors.notFound();

  const cfg = await loadLostIdConfig(reqRow.college_id, db);
  const [rows] = await db.query(
    `SELECT pr.*, pt.label_en, pt.collect_when
       FROM payment_record pr
       JOIN payment_type pt ON pt.payment_type_id = pr.payment_type_id
      WHERE pr.request_id = ?
      ORDER BY pr.payment_id ASC`,
    [requestId]
  );

  const out = [];
  for (const r of rows) {
    const [files] = await db.query(
      `SELECT file_id, original_name, mime_type, size_bytes, version_no, is_current, created_at
         FROM uploaded_file
        WHERE payment_id = ? AND purpose = 'PAYMENT_EVIDENCE'
        ORDER BY version_no DESC`,
      [r.payment_id]
    );
    const [[lastVerif]] = await db.query(
      `SELECT result, reason, created_at
         FROM payment_verification
        WHERE payment_id = ?
        ORDER BY created_at DESC LIMIT 1`,
      [r.payment_id]
    );

    const isPolice = r.payment_code === PAYMENT_CODE.WOREDA_POLICE;
    out.push({
      paymentId: Number(r.payment_id),
      paymentCode: r.payment_code,
      label: r.label_en,
      collectWhen: r.collect_when,
      verificationStatus: r.verification_status,
      expectedAmount: r.expected_amount !== null ? Number(r.expected_amount) : isPolice ? 300 : cfg.feeAmount,
      expectedAccount: r.expected_account || (isPolice ? 'Woreda / Sub-city Police (Cash)' : cfg.paymentAccount),
      instructions: isPolice
        ? `Pay ${cfg.policeFeeHint} in cash at your local Woreda / Sub-city Police station and upload the receipt.`
        : cfg.instructionsEn,
      receiptNo: r.receipt_no ?? null,
      receiptDate: r.receipt_date ? String(r.receipt_date).slice(0, 10) : null,
      station: r.station ?? null,
      transactionId: r.transaction_id ?? null,
      paymentDate: r.payment_date ? String(r.payment_date).slice(0, 10) : null,
      amountEntered: r.amount_entered !== null ? Number(r.amount_entered) : null,
      roundNo: Number(r.round_no),
      lastReturnReason: lastVerif?.result === 'RETURNED' ? lastVerif.reason : null,
      files: files.map((f) => ({
        fileId: Number(f.file_id),
        originalName: f.original_name,
        mimeType: f.mime_type,
        sizeBytes: Number(f.size_bytes),
        versionNo: Number(f.version_no),
        isCurrent: Boolean(f.is_current),
        uploadedAt: new Date(f.created_at).toISOString(),
        url: `/api/v1/files/${f.file_id}`,
      })),
    });
  }
  return out;
}

export async function submitStudentPaymentEvidence(requestId, studentId, paymentCode, payload, file) {
  await submitPaymentSvc({ requestId, studentId, paymentCode, payload, file });
  const payments = await getStudentPayments(requestId, studentId);
  return payments.find((p) => p.paymentCode === paymentCode) || payments[0];
}

/**
 * Read-only Gate Display for Lost ID (UI-01, BR-005, DC-21).
 * Makes ZERO database mutations. Guards have no account.
 */
export async function getStudentGateView(requestId, studentId) {
  const db = getPool();
  const bundle = await findStudentRequestFull(requestId, studentId);
  if (!bundle || bundle.reqRow.type_code !== 'LOST_ID') throw Errors.notFound();

  const student = await getStudent(studentId, { db });
  const [[policePayment]] = await db.query(
    `SELECT receipt_no, receipt_date, station, verification_status
       FROM payment_record
      WHERE request_id = ? AND payment_code = 'WOREDA_POLICE'
      LIMIT 1`,
    [requestId]
  );

  return {
    student: {
      fullName: student.fullName,
      studentNumber: student.studentNumber,
      collegeCode: student.college.code,
      yearLabel: student.yearClass || null,
      photoUrl: null,
    },
    referenceNo: bundle.reqRow.reference_no ?? null,
    status: bundle.reqRow.status,
    route: bundle.tasks.map((t) => ({
      sequenceNo: Number(t.sequence_no),
      officeTitle: t.office_title,
      state: toRouteDotState(t.task_status),
    })),
    policeReceipt: policePayment
      ? {
          receiptNo: policePayment.receipt_no ?? null,
          receiptDate: policePayment.receipt_date
            ? String(policePayment.receipt_date).slice(0, 10)
            : null,
          station: policePayment.station ?? null,
          verificationStatus: policePayment.verification_status,
        }
      : null,
    notice: 'Gate inspection changes no status. The guard checks this screen and the paper receipt.',
  };
}
