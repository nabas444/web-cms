import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { createUploadMiddleware } from '../../middleware/upload.js';
import {
  createRequestSchema,
  saveDraftSchema,
  submitRequestSchema,
  cancelRequestSchema,
  resubmitRequestSchema,
} from './schemas.js';
import {
  listMyRequests,
  createRequest,
  getMyRequest,
  discardDraft,
  saveDraft,
  uploadRequestDocument,
  removeRequestDocument,
  submitRequest,
  cancelRequest,
  resubmitRequest,
  getMyRequestHistory,
  getCompletion,
  downloadCompletionPdf,
  getMyPayments,
  submitPaymentEvidence,
  getGateView,
} from './controller.js';

export function buildRequestsRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, ['requestId', 'fileId']);
  const viewOwn = [
    sessionMiddleware,
    requirePermission('VIEW_OWN_REQUESTS', { legacyRoles: [ROLE_CODE.STUDENT], env }),
  ];
  const submitOwn = [
    sessionMiddleware,
    requirePermission('SUBMIT_REQUEST', { legacyRoles: [ROLE_CODE.STUDENT], env }),
  ];
  const uploadDoc = createUploadMiddleware({ fieldName: 'file' });

  router.get('/', ...viewOwn, listMyRequests);
  router.post('/', ...submitOwn, validateBody(createRequestSchema), createRequest);
  router.get('/:requestId', ...viewOwn, getMyRequest);
  router.delete('/:requestId', ...submitOwn, discardDraft);
  router.put('/:requestId/draft', ...submitOwn, validateBody(saveDraftSchema), saveDraft);
  router.post('/:requestId/documents', ...submitOwn, uploadDoc, uploadRequestDocument);
  router.delete('/:requestId/documents/:fileId', ...submitOwn, removeRequestDocument);
  router.post('/:requestId/submit', ...submitOwn, validateBody(submitRequestSchema), submitRequest);
  router.post('/:requestId/cancel', ...submitOwn, validateBody(cancelRequestSchema), cancelRequest);
  router.post(
    '/:requestId/resubmit',
    ...submitOwn,
    validateBody(resubmitRequestSchema),
    resubmitRequest
  );
  router.get('/:requestId/history', ...viewOwn, getMyRequestHistory);
  router.get('/:requestId/payments', ...viewOwn, getMyPayments);
  router.put(
    '/:requestId/payments/:paymentCode/evidence',
    ...submitOwn,
    uploadDoc,
    submitPaymentEvidence
  );
  router.get('/:requestId/gate', ...viewOwn, getGateView);

  const completionGuard = [
    sessionMiddleware,
    requirePermission(['VIEW_OWN_REQUESTS', 'VIEW_COMPLETED_RECORDS'], {
      legacyRoles: [ROLE_CODE.STUDENT, ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.REGISTRAR_OFFICER],
      env,
    }),
  ];
  router.get('/:requestId/completion', ...completionGuard, getCompletion);
  router.get('/:requestId/completion/pdf', ...completionGuard, downloadCompletionPdf);

  return router;
}
