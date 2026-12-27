import { getPool } from '../../db/pool.js';
import { buildVerifyUrl } from '../../services/qrService.js';
import { verifyStoredPdfHash } from '../../services/pdfService.js';
import {
  listMyRequests as listSvc,
  createStudentRequest,
  getMyRequestDetail,
  discardStudentDraft,
  saveStudentDraft,
  uploadDocumentForRequest,
  deleteDocumentFromDraft,
  submitStudentRequest,
  cancelStudentRequest,
  resubmitStudentRequest,
  getStudentRequestHistory,
  getStudentPayments,
  submitStudentPaymentEvidence,
  getStudentGateView,
} from './service.js';

export async function listMyRequests(req, res, next) {
  try {
    res.status(200).json(await listSvc(req.auth.userId, req.query));
  } catch (err) {
    next(err);
  }
}

export async function createRequest(req, res, next) {
  try {
    const created = await createStudentRequest(req.auth.userId, req.body.typeCode);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function getMyRequest(req, res, next) {
  try {
    res.status(200).json(await getMyRequestDetail(Number(req.params.requestId), req.auth.userId));
  } catch (err) {
    next(err);
  }
}

export async function discardDraft(req, res, next) {
  try {
    await discardStudentDraft(Number(req.params.requestId), req.auth.userId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function saveDraft(req, res, next) {
  try {
    res
      .status(200)
      .json(await saveStudentDraft(Number(req.params.requestId), req.auth.userId, req.body.fieldData));
  } catch (err) {
    next(err);
  }
}

export async function uploadRequestDocument(req, res, next) {
  try {
    const saved = await uploadDocumentForRequest(Number(req.params.requestId), req.auth.userId, {
      file: req.file,
      requirementKey: req.body?.requirementKey || null,
    });
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
}

export async function removeRequestDocument(req, res, next) {
  try {
    await deleteDocumentFromDraft(
      Number(req.params.requestId),
      Number(req.params.fileId),
      req.auth.userId
    );
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function submitRequest(req, res, next) {
  try {
    res.status(200).json(await submitStudentRequest(Number(req.params.requestId), req.auth.userId));
  } catch (err) {
    next(err);
  }
}

export async function cancelRequest(req, res, next) {
  try {
    res
      .status(200)
      .json(
        await cancelStudentRequest(Number(req.params.requestId), req.auth.userId, req.body?.reason)
      );
  } catch (err) {
    next(err);
  }
}

export async function resubmitRequest(req, res, next) {
  try {
    res
      .status(200)
      .json(
        await resubmitStudentRequest(Number(req.params.requestId), req.auth.userId, req.body)
      );
  } catch (err) {
    next(err);
  }
}

export async function getMyRequestHistory(req, res, next) {
  try {
    res.status(200).json(await getStudentRequestHistory(Number(req.params.requestId), req.auth.userId));
  } catch (err) {
    next(err);
  }
}

async function loadAuthorizedCompletion(requestId, auth) {
  const [[row]] = await getPool().query(
    `SELECT cr.request_id, cr.student_id, cr.college_id, cr.status,
            cd.pdf_path, cd.storage_driver, cd.pdf_hash, cd.qr_token, cd.template_version, cd.snapshot
       FROM clearance_request cr
       JOIN completion_document cd ON cd.request_id = cr.request_id
      WHERE cr.request_id = ? AND cr.status = 'COMPLETED'
      LIMIT 1`,
    [requestId]
  );
  if (!row) return null;

  const isOwner = Number(row.student_id) === Number(auth.userId);
  const isCollegeStaff = auth.assignments.some(
    (a) => a.college_id !== null && Number(a.college_id) === Number(row.college_id)
  );
  if (!isOwner && !isCollegeStaff) return null;
  return row;
}

export async function getCompletion(req, res, next) {
  try {
    const requestId = Number(req.params.requestId);
    const row = await loadAuthorizedCompletion(requestId, req.auth);
    if (!row) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', details: [] } });
    }
    const snap = typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;
    return res.status(200).json({
      requestId,
      referenceNo: snap.referenceNo,
      formName: snap.formName,
      formNoLabel: snap.formNoLabel,
      studentName: snap.studentName,
      completedAt: snap.completedAt,
      approvals: snap.approvals || [],
      hashShort: String(row.pdf_hash).slice(0, 12),
      templateVersion: row.template_version,
      verifyUrl: buildVerifyUrl(row.qr_token),
      pdfUrl: `/api/v1/requests/${requestId}/completion/pdf`,
    });
  } catch (err) {
    return next(err);
  }
}

export async function downloadCompletionPdf(req, res, next) {
  try {
    const requestId = Number(req.params.requestId);
    const row = await loadAuthorizedCompletion(requestId, req.auth);
    if (!row) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', details: [] } });
    }
    const { bytes } = await verifyStoredPdfHash(row.pdf_path, row.pdf_hash, {
      storageDriver: row.storage_driver || 'local',
    });
    if (!bytes) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'PDF file unavailable.', details: [] } });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Hash', row.pdf_hash);
    res.setHeader('Content-Disposition', `inline; filename="clearance-${requestId}.pdf"`);
    return res.status(200).send(bytes);
  } catch (err) {
    return next(err);
  }
}

export async function getMyPayments(req, res, next) {
  try {
    res.status(200).json(await getStudentPayments(Number(req.params.requestId), req.auth.userId));
  } catch (err) {
    next(err);
  }
}

export async function submitPaymentEvidence(req, res, next) {
  try {
    const updated = await submitStudentPaymentEvidence(
      Number(req.params.requestId),
      req.auth.userId,
      req.params.paymentCode,
      req.body || {},
      req.file
    );
    res.status(200).json(updated);
  } catch (err) {
    next(err);
  }
}

export async function getGateView(req, res, next) {
  try {
    res.status(200).json(await getStudentGateView(Number(req.params.requestId), req.auth.userId));
  } catch (err) {
    next(err);
  }
}
