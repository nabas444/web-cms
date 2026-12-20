import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { getStudentDashboard } from './controller.js';

export function buildStudentRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  router.get(
    '/dashboard',
    sessionMiddleware,
    requirePermission(['VIEW_OWN_REQUESTS', 'SUBMIT_REQUEST'], {
      legacyRoles: [ROLE_CODE.STUDENT],
      env,
    }),
    getStudentDashboard
  );
  return router;
}
