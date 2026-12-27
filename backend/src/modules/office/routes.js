import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { approveTaskSchema, returnTaskSchema } from './schemas.js';
import {
  getOfficeDashboard,
  listOfficeTasks,
  getNextTask,
  getTaskReview,
  approveTask,
  returnTask,
  listMyDecisions,
  listRegistrarRecords,
  getRegistrarRecord,
  verifyPaymentAndApprove,
  returnPaymentEvidence,
  getStudentPhotoForTask,
  listMyAccessLog,
} from './controller.js';

export function buildOfficeRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, ['taskId', 'requestId']);
  const viewQueue = [
    sessionMiddleware,
    requirePermission('VIEW_TASK_QUEUE', { legacyRoles: ['OFFICE_ROLES'], env }),
  ];
  const decideTask = [
    sessionMiddleware,
    requirePermission('APPROVE_RETURN_TASK', { legacyRoles: ['OFFICE_ROLES'], env }),
  ];
  const verifyPayment = [
    sessionMiddleware,
    requirePermission(['VERIFY_PAYMENT_1', 'VERIFY_PAYMENT_2'], {
      legacyRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER, ROLE_CODE.REGISTRAR_OFFICER],
      env,
    }),
  ];
  const viewStudentPhoto = [
    sessionMiddleware,
    requirePermission('VIEW_STUDENT_PHOTO', {
      legacyRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER],
      env,
    }),
  ];
  const viewOfficeRecords = [
    sessionMiddleware,
    requirePermission(['VIEW_TASK_QUEUE', 'VIEW_COMPLETED_RECORDS'], {
      match: 'all',
      legacyRoles: [ROLE_CODE.REGISTRAR_OFFICER],
      env,
    }),
  ];

  router.get('/dashboard', ...viewQueue, getOfficeDashboard);
  router.get('/tasks', ...viewQueue, listOfficeTasks);
  router.get('/tasks/next', ...viewQueue, getNextTask);
  router.get('/tasks/:taskId', ...viewQueue, getTaskReview);
  router.post('/tasks/:taskId/approve', ...decideTask, validateBody(approveTaskSchema), approveTask);
  router.post('/tasks/:taskId/return', ...decideTask, validateBody(returnTaskSchema), returnTask);
  router.post(
    '/tasks/:taskId/payment-verification/approve',
    ...verifyPayment,
    validateBody(approveTaskSchema),
    verifyPaymentAndApprove
  );
  router.post(
    '/tasks/:taskId/payment-verification/return',
    ...verifyPayment,
    validateBody(returnTaskSchema),
    returnPaymentEvidence
  );
  router.get('/tasks/:taskId/student-photo', ...viewStudentPhoto, getStudentPhotoForTask);
  router.get('/decisions', ...viewQueue, listMyDecisions);
  router.get('/access-log', ...viewStudentPhoto, listMyAccessLog);
  router.get('/records', ...viewOfficeRecords, listRegistrarRecords);
  router.get('/records/:requestId', ...viewOfficeRecords, getRegistrarRecord);

  return router;
}
