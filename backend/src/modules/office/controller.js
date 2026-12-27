import {
  getOfficeDashboardData,
  listOfficeTasks as listTasksSvc,
  getNextPendingTask,
  getTaskReview as getTaskReviewSvc,
  approveOfficeTask,
  returnOfficeTask,
  listMyDecisions as listDecisionsSvc,
  listRegistrarRecords as listRecordsSvc,
  getRegistrarRecord as getRecordSvc,
  verifyPaymentAndApproveOfficeTask,
  returnPaymentEvidenceOfficeTask,
  getStudentPhotoForTask as getStudentPhotoSvc,
  listMyAccessLog as listAccessLogSvc,
} from './service.js';
import { sanitizeDownloadFilename } from '../../utils/fileMagic.js';

export async function getOfficeDashboard(req, res, next) {
  try {
    res.status(200).json(await getOfficeDashboardData(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function listOfficeTasks(req, res, next) {
  try {
    res.status(200).json(await listTasksSvc(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function getNextTask(req, res, next) {
  try {
    res.status(200).json(await getNextPendingTask(req.auth));
  } catch (err) {
    next(err);
  }
}

export async function getTaskReview(req, res, next) {
  try {
    res.status(200).json(await getTaskReviewSvc(req.auth, Number(req.params.taskId)));
  } catch (err) {
    next(err);
  }
}

export async function approveTask(req, res, next) {
  try {
    res.status(200).json(await approveOfficeTask(req.auth, Number(req.params.taskId), req.body));
  } catch (err) {
    next(err);
  }
}

export async function returnTask(req, res, next) {
  try {
    res.status(200).json(await returnOfficeTask(req.auth, Number(req.params.taskId), req.body));
  } catch (err) {
    next(err);
  }
}

export async function listMyDecisions(req, res, next) {
  try {
    res.status(200).json(await listDecisionsSvc(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function listRegistrarRecords(req, res, next) {
  try {
    res.status(200).json(await listRecordsSvc(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function getRegistrarRecord(req, res, next) {
  try {
    res.status(200).json(await getRecordSvc(req.auth, Number(req.params.requestId)));
  } catch (err) {
    next(err);
  }
}

export async function verifyPaymentAndApprove(req, res, next) {
  try {
    res
      .status(200)
      .json(await verifyPaymentAndApproveOfficeTask(req.auth, Number(req.params.taskId), req.body));
  } catch (err) {
    next(err);
  }
}

export async function returnPaymentEvidence(req, res, next) {
  try {
    res
      .status(200)
      .json(await returnPaymentEvidenceOfficeTask(req.auth, Number(req.params.taskId), req.body));
  } catch (err) {
    next(err);
  }
}

export async function getStudentPhotoForTask(req, res, next) {
  try {
    const { bytes, mimeType, originalName } = await getStudentPhotoSvc(
      req.auth,
      Number(req.params.taskId)
    );
    const safeName = sanitizeDownloadFilename(originalName, 'student-photo');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.status(200).send(bytes);
  } catch (err) {
    next(err);
  }
}

export async function listMyAccessLog(req, res, next) {
  try {
    res.status(200).json(await listAccessLogSvc(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}
