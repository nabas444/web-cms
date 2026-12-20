import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validateBody } from '../../middleware/validate.js';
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

export function buildCollegeRouter({ sessionMiddleware = requireSession } = {}) {
  const router = Router();
  const guard = [sessionMiddleware, requireRole(ROLE_CODE.COLLEGE_ADMIN)];
  const wrap = (fn) => async (req, res, next) => {
    try {
      const out = await fn(req);
      res.status(out?.__status || 200).json(out?.__data ?? out);
    } catch (err) {
      next(err);
    }
  };

  router.get('/dashboard', ...guard, wrap((req) => getCollegeDashboard(req.auth, req.query)));
  router.get('/requests', ...guard, wrap((req) => listCollegeRequests(req.auth, req.query)));
  router.get('/requests/:requestId', ...guard, wrap((req) => getCollegeRequest(req.auth, Number(req.params.requestId))));
  router.get('/overdue', ...guard, wrap((req) => listOverdueTasks(req.auth)));
  router.post(
    '/tasks/:taskId/remind',
    ...guard,
    validateBody(remindOfficeSchema),
    wrap((req) => remindOfficeTask(req.auth, Number(req.params.taskId), req.body))
  );
  router.post(
    '/tasks/:taskId/reassign',
    ...guard,
    validateBody(reassignTaskSchema),
    wrap((req) => reassignCollegeTask(req.auth, Number(req.params.taskId), req.body))
  );
  router.get('/tasks/unassigned', ...guard, wrap((req) => listUnassignedTasks(req.auth)));
  router.post(
    '/tasks/:taskId/assign',
    ...guard,
    validateBody(reassignTaskSchema),
    wrap((req) => reassignCollegeTask(req.auth, Number(req.params.taskId), req.body))
  );

  router.get('/departments', ...guard, wrap((req) => listCollegeDepartments(req.auth)));

  // Read-only College Academic Structure (GET only, strictly server-scoped to own college)
  router.get('/academic-structure/overview', ...guard, wrap((req) => getCollegeAcademicOverview(req.auth)));
  router.get(
    '/academic-structure/departments',
    ...guard,
    wrap((req) => listCollegeAcademicDepartments(req.auth, req.query))
  );
  router.get(
    '/academic-structure/programs',
    ...guard,
    wrap((req) => listCollegeAcademicPrograms(req.auth, req.query))
  );
  router.get(
    '/academic-structure/modalities',
    ...guard,
    wrap((req) => listCollegeAcademicModalities(req.auth))
  );
  router.get(
    '/academic-structure/tree',
    ...guard,
    wrap((req) => getCollegeAcademicTree(req.auth, req.query))
  );
  router.get('/academic-structure/export', ...guard, async (req, res, next) => {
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
    ...guard,
    wrap((req) => getCollegeAcademicDetail(req.auth, req.params.entityType, Number(req.params.entityId)))
  );

  router.get('/offices', ...guard, wrap((req) => listCollegeOffices(req.auth)));
  router.post(
    '/offices',
    ...guard,
    validateBody(createOfficeSchema),
    wrap(async (req) => ({ __status: 201, __data: await createCollegeOffice(req.auth, req.body) }))
  );
  router.patch(
    '/offices/:officeId',
    ...guard,
    validateBody(updateOfficeSchema),
    wrap((req) => updateCollegeOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/deactivate',
    ...guard,
    validateBody(deactivateOfficeSchema),
    wrap((req) => deactivateCollegeOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/reactivate',
    ...guard,
    wrap((req) => reactivateCollegeOffice(req.auth, Number(req.params.officeId)))
  );

  router.get('/people', ...guard, wrap((req) => getCollegePeople(req.auth, req.query)));
  router.get('/people/export', ...guard, async (req, res, next) => {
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
  router.get('/people/:userId', ...guard, wrap((req) => getCollegePersonDetail(req.auth, Number(req.params.userId))));

  router.get('/staff', ...guard, wrap((req) => listCollegeStaff(req.auth)));
  router.get('/staff/eligible-officers', ...guard, wrap((req) => listEligibleCollegeOfficers(req.auth)));
  router.post(
    '/staff/assignments',
    ...guard,
    validateBody(assignExistingOfficerSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await assignExistingCollegeOfficer(req.auth, req.body),
    }))
  );
  router.post(
    '/staff/assignments/:assignmentId/remove',
    ...guard,
    validateBody(removeOfficerAssignmentSchema),
    wrap((req) =>
      removeCollegeOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );
  router.post(
    '/staff/assignments/:assignmentId/move',
    ...guard,
    validateBody(moveOfficerAssignmentSchema),
    wrap((req) =>
      moveCollegeOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );
  // Blocked server-side: College Admin can never create or directly deactivate officer accounts
  router.post(
    '/staff',
    ...guard,
    wrap(() => createCollegeOfficer())
  );
  router.post(
    '/staff/:userId/deactivate',
    ...guard,
    wrap(() => deactivateCollegeOfficer())
  );

  // Governance proposals & student reports (own college only)
  router.get('/proposals', ...guard, wrap((req) => listCollegeProposals(req.auth, req.query)));
  router.post(
    '/proposals',
    ...guard,
    validateBody(createCollegeProposalSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createCollegeProposal(req.auth, req.body),
    }))
  );
  router.post(
    '/proposals/:proposalId/withdraw',
    ...guard,
    wrap((req) => withdrawCollegeProposal(req.auth, Number(req.params.proposalId)))
  );

  router.get('/records', ...guard, wrap((req) => listCollegeRecords(req.auth, req.query)));
  router.get('/records/:recordId', ...guard, wrap((req) => getCollegeRecord(req.auth, Number(req.params.recordId))));
  router.post('/records/:recordId/file', ...guard, wrap((req) => markRecordFiled(req.auth, Number(req.params.recordId))));

  router.get('/settings', ...guard, wrap((req) => getCollegeSettings(req.auth)));
  router.patch(
    '/settings',
    ...guard,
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
