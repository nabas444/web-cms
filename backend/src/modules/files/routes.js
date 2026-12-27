import { Router } from 'express';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { getFile } from './controller.js';

export function buildFilesRouter({ sessionMiddleware = requireSession } = {}) {
  const router = Router();
  registerPositiveIntParams(router, ['fileId']);
  // Purpose-specific authorization (USER_PHOTO vs SUPPORTING_DOCUMENT / PAYMENT_EVIDENCE)
  // is enforced in files/service.js (loadAuthorizedFile).
  router.get(
    '/:fileId',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    getFile
  );
  return router;
}
