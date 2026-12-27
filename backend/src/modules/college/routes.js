import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import {
  remindOfficeSchema,
  reassignTaskSchema,
  createOfficeSchema,
  updateOfficeSchema,
  deactivateOfficeSchema,
  assignExistingOfficerSchema,
  removeOfficerAssignmentSchema,
  moveOfficerAssignmentSchema,
  updateCollegeSettingsSchema,
} from './schemas.js';
import { createCollegeProposalSchema } from '../proposals/schemas.js';
import {
  listCollegeProposals,
  createCollegeProposal,
  withdrawCollegeProposal,
} from '../proposals/service.js';
import {
  getCollegeDashboard,
  listCollegeRequests,
  getCollegeRequest,
  listOverdueTasks,
  remindOfficeTask,
  reassignCollegeTask,
  listUnassignedTasks,
  listCollegeOffices,
  createCollegeOffice,
  updateCollegeOffice,
  deactivateCollegeOffice,
  reactivateCollegeOffice,
  listCollegeStaff,
  listEligibleCollegeOfficers,
  assignExistingCollegeOfficer,
  removeCollegeOfficerAssignment,
  moveCollegeOfficerAssignment,
  createCollegeOfficer,
  deactivateCollegeOfficer,
  listCollegeRecords,
  getCollegeRecord,
  markRecordFiled,
  getCollegeSettings,
  updateCollegeSettings,
  listCollegeDepartments,
} from './service.js';
import {
  getCollegePeople,
  getCollegePersonDetail,
  exportCollegePeopleCsv,
} from './peopleService.js';
import {
  getCollegeAcademicOverview,
  listCollegeAcademicDepartments,
  listCollegeAcademicPrograms,
  listCollegeAcademicModalities,
  getCollegeAcademicTree,
  getCollegeAcademicDetail,
  exportCollegeAcademicCsv,
} from './academicStructureService.js';

export function buildCollegeRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, [
    'requestId',
    'taskId',
    'entityId',
    'officeId',
    'userId',
    'assignmentId',
    'proposalId',
    'recordId',
  ]);
  const collegeLegacy = [ROLE_CODE.COLLEGE_ADMIN];
  const monitorGuard = [
    sessionMiddleware,
    requirePermission('MONITOR_COLLEGE_REQUESTS', { legacyRoles: collegeLegacy, env }),
  ];
  const remindGuard = [
    sessionMiddleware,
    requirePermission('SEND_REMINDER', { legacyRoles: collegeLegacy, env }),
  ];
  const reassignGuard = [
    sessionMiddleware,
    requirePermission('REASSIGN_TASK', { legacyRoles: collegeLegacy, env }),
  ];
  const officesGuard = [
    sessionMiddleware,
    requirePermission('MANAGE_OFFICES_OFFICERS', { legacyRoles: collegeLegacy, env }),
  ];
  const proposalsGuard = [
    sessionMiddleware,
    requirePermission('SUBMIT_PROPOSALS', { legacyRoles: collegeLegacy, env }),
  ];
  const recordsGuard = [
    sessionMiddleware,
    requirePermission(['MONITOR_COLLEGE_REQUESTS', 'VIEW_COMPLETED_RECORDS'], {
      match: 'all',
      legacyRoles: collegeLegacy,
      env,
    }),
  ];
  const markFiledGuard = [
    sessionMiddleware,
    requirePermission('MARK_RECORD_FILED', { legacyRoles: collegeLegacy, env }),
  ];
  const settingsGuard = [
    sessionMiddleware,
    requirePermission('MANAGE_COLLEGE_SETTINGS', { legacyRoles: collegeLegacy, env }),
  ];
  const wrap = (fn) => async (req, res, next) => {
    try {
      const out = await fn(req);
      res.status(out?.__status || 200).json(out?.__data ?? out);
    } catch (err) {
      next(err);
    }
  };

  router.get('/dashboard', ...monitorGuard, wrap((req) => getCollegeDashboard(req.auth, req.query)));
  router.get('/requests', ...monitorGuard, wrap((req) => listCollegeRequests(req.auth, req.query)));
  router.get('/requests/:requestId', ...monitorGuard, wrap((req) => getCollegeRequest(req.auth, Number(req.params.requestId))));
  router.get('/overdue', ...monitorGuard, wrap((req) => listOverdueTasks(req.auth, req.query)));
  router.post(
    '/tasks/:taskId/remind',
    ...remindGuard,
    validateBody(remindOfficeSchema),
    wrap((req) => remindOfficeTask(req.auth, Number(req.params.taskId), req.body))
  );
  router.post(
    '/tasks/:taskId/reassign',
    ...reassignGuard,
    validateBody(reassignTaskSchema),
    wrap((req) => reassignCollegeTask(req.auth, Number(req.params.taskId), req.body))
  );
  router.get('/tasks/unassigned', ...reassignGuard, wrap((req) => listUnassignedTasks(req.auth, req.query)));
  router.post(
    '/tasks/:taskId/assign',
    ...reassignGuard,
    validateBody(reassignTaskSchema),
    wrap((req) => reassignCollegeTask(req.auth, Number(req.params.taskId), req.body))
  );

  router.get('/departments', ...monitorGuard, wrap((req) => listCollegeDepartments(req.auth)));

  // Read-only College Academic Structure (GET only, strictly server-scoped to own college)
  router.get('/academic-structure/overview', ...monitorGuard, wrap((req) => getCollegeAcademicOverview(req.auth)));
  router.get(
    '/academic-structure/departments',
    ...monitorGuard,
    wrap((req) => listCollegeAcademicDepartments(req.auth, req.query))
  );
  router.get(
    '/academic-structure/programs',
    ...monitorGuard,
    wrap((req) => listCollegeAcademicPrograms(req.auth, req.query))
  );
  router.get(
    '/academic-structure/modalities',
    ...monitorGuard,
    wrap((req) => listCollegeAcademicModalities(req.auth))
  );
  router.get(
    '/academic-structure/tree',
    ...monitorGuard,
    wrap((req) => getCollegeAcademicTree(req.auth, req.query))
  );
  router.get('/academic-structure/export', ...monitorGuard, async (req, res, next) => {
    try {
      const { fileName, csv } = await exportCollegeAcademicCsv(req.auth, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });
  router.get(
    '/academic-structure/:entityType/:entityId',
    ...monitorGuard,
    wrap((req) => getCollegeAcademicDetail(req.auth, req.params.entityType, Number(req.params.entityId)))
  );

  router.get('/offices', ...officesGuard, wrap((req) => listCollegeOffices(req.auth, req.query)));
  router.post(
    '/offices',
    ...officesGuard,
    validateBody(createOfficeSchema),
    wrap(async (req) => ({ __status: 201, __data: await createCollegeOffice(req.auth, req.body) }))
  );
  router.patch(
    '/offices/:officeId',
    ...officesGuard,
    validateBody(updateOfficeSchema),
    wrap((req) => updateCollegeOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/deactivate',
    ...officesGuard,
    validateBody(deactivateOfficeSchema),
    wrap((req) => deactivateCollegeOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/reactivate',
    ...officesGuard,
    wrap((req) => reactivateCollegeOffice(req.auth, Number(req.params.officeId)))
  );

  router.get('/people', ...monitorGuard, wrap((req) => getCollegePeople(req.auth, req.query)));
  router.get('/people/export', ...monitorGuard, async (req, res, next) => {
    try {
      const { fileName, csv } = await exportCollegePeopleCsv(req.auth, req.query, {
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || null,
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });
  router.get('/people/:userId', ...monitorGuard, wrap((req) => getCollegePersonDetail(req.auth, Number(req.params.userId))));

  router.get('/staff', ...officesGuard, wrap((req) => listCollegeStaff(req.auth, req.query)));
  router.get('/staff/eligible-officers', ...officesGuard, wrap((req) => listEligibleCollegeOfficers(req.auth)));
  router.post(
    '/staff/assignments',
    ...officesGuard,
    validateBody(assignExistingOfficerSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await assignExistingCollegeOfficer(req.auth, req.body),
    }))
  );
  router.post(
    '/staff/assignments/:assignmentId/remove',
    ...officesGuard,
    validateBody(removeOfficerAssignmentSchema),
    wrap((req) =>
      removeCollegeOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );
  router.post(
    '/staff/assignments/:assignmentId/move',
    ...officesGuard,
    validateBody(moveOfficerAssignmentSchema),
    wrap((req) =>
      moveCollegeOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );
  // Blocked server-side: College Admin can never create or directly deactivate officer accounts
  router.post(
    '/staff',
    ...officesGuard,
    wrap(() => createCollegeOfficer())
  );
  router.post(
    '/staff/:userId/deactivate',
    ...officesGuard,
    wrap(() => deactivateCollegeOfficer())
  );

  // Governance proposals & student reports (own college only)
  router.get('/proposals', ...proposalsGuard, wrap((req) => listCollegeProposals(req.auth, req.query)));
  router.post(
    '/proposals',
    ...proposalsGuard,
    validateBody(createCollegeProposalSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createCollegeProposal(req.auth, req.body),
    }))
  );
  router.post(
    '/proposals/:proposalId/withdraw',
    ...proposalsGuard,
    wrap((req) => withdrawCollegeProposal(req.auth, Number(req.params.proposalId)))
  );

  router.get('/records', ...recordsGuard, wrap((req) => listCollegeRecords(req.auth, req.query)));
  router.get('/records/:recordId', ...recordsGuard, wrap((req) => getCollegeRecord(req.auth, Number(req.params.recordId))));
  router.post('/records/:recordId/file', ...markFiledGuard, wrap((req) => markRecordFiled(req.auth, Number(req.params.recordId))));

  router.get('/settings', ...settingsGuard, wrap((req) => getCollegeSettings(req.auth)));
  router.patch(
    '/settings',
    ...settingsGuard,
    validateBody(updateCollegeSettingsSchema),
    wrap((req) => updateCollegeSettings(req.auth, req.body))
  );
  router.get('/audit', sessionMiddleware, (_req, _res, next) =>
    next(
      Errors.forbidden(
        ERROR_CODES.FORBIDDEN,
        'Access denied. The audit log is restricted to System Administrators. View your own activity under My Activity.'
      )
    )
  );

  return router;
}
