import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { listForms, suggestForm, getFormDefinition } from './controller.js';

export function buildFormsRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  const submitGuard = [
    sessionMiddleware,
    requirePermission('SUBMIT_REQUEST', { legacyRoles: [ROLE_CODE.STUDENT], env }),
  ];
  router.get('/', ...submitGuard, listForms);
  router.get('/suggest', ...submitGuard, suggestForm);
  router.get('/:typeCode', ...submitGuard, getFormDefinition);
  return router;
}
