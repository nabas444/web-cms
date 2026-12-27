import { Router } from 'express';
import multer from 'multer';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import {
  createValidatedImportBatch,
  commitImportBatch,
} from '../../services/importService.js';
import {
  cleanupOrphanedBucketObjects,
  getStorageSummaryAndOrphans,
} from '../../services/fileStorage.js';
import { safeWriteAudit } from '../../services/auditService.js';
import { Errors } from '../../utils/errors.js';
import {
  createCollegeSchema,
  updateCollegeSchema,
  createCollegeAdminSchema,
  createDepartmentSchema,
  createDepartmentStandaloneSchema,
  updateDepartmentSchema,
  createProgramSchema,
  createProgramStandaloneSchema,
  updateProgramSchema,
  academicStatusChangeSchema,
  academicBulkStatusSchema,
  setDisplayTitleSchema,
  updateRolePermissionsSchema,
  resetRolePermissionsSchema,
  updatePlatformSettingsSchema,
  createAdminUserSchema,
  updateAdminUserSchema,
  changeUserRoleSchema,
  changeUserStatusSchema,
  removeUserAccountSchema,
  restoreUserAccountSchema,
  resetUserAccessSchema,
  bulkUserActionSchema,
  commitUserImportSchema,
  updateEmailDeliverabilitySchema,
  createAdminOfficeSchema,
  updateAdminOfficeSchema,
  deactivateAdminOfficeSchema,
  assignAdminOfficeOfficerSchema,
  removeAdminOfficeOfficerSchema,
  moveAdminOfficeOfficerSchema,
  crossCollegeRuleSchema,
  crossCollegeRuleStatusSchema,
  setupKennedyRulesSchema,
  previewWorkflowRouteSchema,
  createWorkflowDraftSchema,
  updateWorkflowDraftStagesSchema,
  publishWorkflowDraftSchema,
} from './schemas.js';
import { decideAdminProposalSchema } from '../proposals/schemas.js';
import {
  getAdminProposalsSummary,
  listAdminProposals,
  getAdminProposalDetail,
  decideAdminProposal,
} from '../proposals/service.js';
import {
  listAdminOffices,
  getAdminOfficeLookups,
  createAdminOffice,
  updateAdminOffice,
  deactivateAdminOffice,
  reactivateAdminOffice,
  assignOfficerToAdminOffice,
  removeAdminOfficerAssignment,
  moveAdminOfficerAssignment,
} from './officeService.js';
import {
  getAcademicStructureOverview,
  listAcademicColleges,
  listAcademicDepartments,
  listAcademicPrograms,
  listAcademicModalities,
  getAcademicHierarchyTree,
  getAcademicEntityDetail,
  updateCollegeEntity,
  createDepartmentEntity,
  updateDepartmentEntity,
  createProgramEntity,
  updateProgramEntity,
  changeAcademicEntityStatus,
  bulkChangeAcademicStatus,
  exportAcademicStructureCsv,
} from './academicStructureService.js';
import {
  getRolePermissionMatrixEnriched,
  updateRolePermissions,
  resetRolePermissionsToDefault,
} from './rolePermissionsService.js';
import {
  getAdminDashboard,
  getAdminClearanceSummary,
  getAdminWaitingQueues,
  listColleges,
  createCollege,
  getCollegeDetail,
  createCollegeAdministrator,
  createDepartment,
  createProgram,
  deactivateUser,
  listDisplayTitles,
  setDisplayTitle,
  listWorkflows,
  getWorkflowDetail,
  getPlatformSettings,
  updatePlatformSettings,
  listImports,
} from './service.js';
import {
  getGlobalAuditOverview,
  listGlobalAuditFiltered,
  getGlobalAuditDetail,
  exportGlobalAuditCsv,
} from '../audit/service.js';
import {
  listAllUsers,
  exportUsersCsv,
  getUserLookups,
  getUserDetail,
  createUser,
  updateUser,
  changeUserRole,
  changeUserStatus,
  removeUserAccount,
  restoreUserAccount,
  resendUserInvite,
  resetUserAccess,
  bulkUserAction,
  listUserEmailLogs,
  updateUserEmailDeliverability,
  resendEmailLog,
} from './usersService.js';
import {
  listCrossCollegeScopesEnriched,
  createCrossCollegeRule,
  updateCrossCollegeRule,
  setCrossCollegeRuleStatus,
  getCrossCollegeCoverageGrid,
  setupStandardKennedyRules,
} from './crossCollegeService.js';
import {
  compareWorkflowVersions,
  previewWorkflowRoute,
} from './workflowStudioService.js';
import {
  createWorkflowDraft,
  updateWorkflowDraftStages,
  checkWorkflowDraftDetailed,
  publishWorkflowDraft,
  discardWorkflowDraft,
} from './workflowEditorService.js';
import {
  MAX_IMPORT_FILE_BYTES,
  assertValidImportUpload,
  inspectUserImportFile,
  validateUserImportBatch,
  commitUserImportBatch,
  getImportBatchDetail,
} from './userImportService.js';

export function buildAdminRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, [
    'collegeId',
    'departmentId',
    'programId',
    'entityId',
    'batchId',
    'userId',
    'emailLogId',
    'roleId',
    'workflowId',
    'officeId',
    'assignmentId',
    'proposalId',
    'scopeId',
    'auditId',
  ]);
  const sysLegacy = [ROLE_CODE.SYSTEM_ADMIN];
  const permGuard = (codes) => [
    sessionMiddleware,
    requirePermission(codes, { legacyRoles: sysLegacy, env }),
  ];

  const aggregatesGuard = permGuard('MONITOR_AGGREGATES');
  const settingsGuard = permGuard('MANAGE_PLATFORM_SETTINGS');
  const collegesGuard = permGuard('MANAGE_COLLEGES');
  const academicGuard = permGuard('MANAGE_ACADEMIC_STRUCTURE');
  const usersGuard = permGuard('MANAGE_ROLE_ASSIGNMENTS');
  const importGuard = permGuard('IMPORT_DATA');
  const rolesGuard = permGuard('MANAGE_ROLES_PERMISSIONS');
  const titlesGuard = permGuard('MANAGE_DISPLAY_TITLES');
  const workflowsGuard = permGuard('MANAGE_WORKFLOWS');
  const proposalsGuard = permGuard('MANAGE_PROPOSALS');
  const auditGuard = permGuard('READ_AUDIT_GLOBAL');

  const inviteLimiter = createRateLimiter({ windowMs: 60_000, max: 10, namespace: 'admin-invite' });
  const uploadCsv = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMPORT_FILE_BYTES, files: 1, fields: 20, fieldSize: 64 * 1024 },
  }).single('file');

  const wrap = (fn) => async (req, res, next) => {
    try {
      const out = await fn(req);
      res.status(out?.__status || 200).json(out?.__data ?? out);
    } catch (err) {
      next(err);
    }
  };

  router.get('/dashboard', ...aggregatesGuard, wrap((req) => getAdminDashboard(req.query)));
  router.get('/dashboard/waiting-queues', ...aggregatesGuard, wrap((req) => getAdminWaitingQueues(req.query)));
  router.get('/clearance-summary', ...aggregatesGuard, wrap((req) => getAdminClearanceSummary(req.query)));
  router.get('/storage/summary', ...settingsGuard, wrap(() => getStorageSummaryAndOrphans()));
  router.post(
    '/storage/cleanup-orphans',
    ...settingsGuard,
    wrap(async (req) => {
      const dryRun =
        req.body?.dryRun === true ||
        String(req.query?.dryRun || '').toLowerCase() === 'true';
      const result = await cleanupOrphanedBucketObjects({ dryRun });
      if (!dryRun) {
        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          action: 'STORAGE_ORPHANS_CLEANED',
          entityType: 'SYSTEM_CONFIG',
          entityId: null,
          detail: {
            deletedCount: result.deletedCount,
            skippedRecentCount: result.skippedRecentCount,
          },
        });
      }
      return result;
    })
  );

  router.get('/colleges', ...collegesGuard, wrap((req) => listColleges(req.query)));
  router.post(
    '/colleges',
    ...collegesGuard,
    validateBody(createCollegeSchema),
    wrap(async (req) => ({ __status: 201, __data: await createCollege(req.auth, req.body) }))
  );
  router.get('/colleges/:collegeId', ...collegesGuard, wrap((req) => getCollegeDetail(Number(req.params.collegeId))));
  router.post(
    '/colleges/:collegeId/administrator',
    ...collegesGuard,
    validateBody(createCollegeAdminSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createCollegeAdministrator(req.auth, Number(req.params.collegeId), req.body),
    }))
  );
  router.post(
    '/colleges/:collegeId/departments',
    ...collegesGuard,
    validateBody(createDepartmentSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createDepartment(req.auth, Number(req.params.collegeId), req.body),
    }))
  );
  router.post(
    '/colleges/:collegeId/programs',
    ...collegesGuard,
    validateBody(createProgramSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createProgram(req.auth, Number(req.params.collegeId), req.body),
    }))
  );

  // ---- Academic Structure Module (System Admin) ----
  router.get('/academic-structure/overview', ...academicGuard, wrap(() => getAcademicStructureOverview()));
  router.get('/academic-structure/colleges', ...academicGuard, wrap((req) => listAcademicColleges(req.query)));
  router.get('/academic-structure/departments', ...academicGuard, wrap((req) => listAcademicDepartments(req.query)));
  router.get('/academic-structure/programs', ...academicGuard, wrap((req) => listAcademicPrograms(req.query)));
  router.get('/academic-structure/modalities', ...academicGuard, wrap(() => listAcademicModalities()));
  router.get('/academic-structure/tree', ...academicGuard, wrap((req) => getAcademicHierarchyTree(req.query)));
  router.get('/academic-structure/export', ...academicGuard, async (req, res, next) => {
    try {
      const { fileName, csv } = await exportAcademicStructureCsv(req.auth, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(`\uFEFF${csv}`);
    } catch (err) {
      next(err);
    }
  });
  router.get(
    '/academic-structure/:entityType/:entityId',
    ...academicGuard,
    wrap((req) => getAcademicEntityDetail(req.params.entityType, Number(req.params.entityId)))
  );
  router.post(
    '/academic-structure/bulk-status',
    ...academicGuard,
    validateBody(academicBulkStatusSchema),
    wrap((req) => bulkChangeAcademicStatus(req.auth, req.body))
  );
  router.patch(
    '/colleges/:collegeId',
    ...academicGuard,
    validateBody(updateCollegeSchema),
    wrap((req) => updateCollegeEntity(req.auth, Number(req.params.collegeId), req.body))
  );
  router.post(
    '/colleges/:collegeId/status',
    ...academicGuard,
    validateBody(academicStatusChangeSchema),
    wrap((req) => changeAcademicEntityStatus(req.auth, 'college', Number(req.params.collegeId), req.body))
  );
  router.post(
    '/departments',
    ...academicGuard,
    validateBody(createDepartmentStandaloneSchema),
    wrap(async (req) => ({ __status: 201, __data: await createDepartmentEntity(req.auth, req.body) }))
  );
  router.patch(
    '/departments/:departmentId',
    ...academicGuard,
    validateBody(updateDepartmentSchema),
    wrap((req) => updateDepartmentEntity(req.auth, Number(req.params.departmentId), req.body))
  );
  router.post(
    '/departments/:departmentId/status',
    ...academicGuard,
    validateBody(academicStatusChangeSchema),
    wrap((req) =>
      changeAcademicEntityStatus(req.auth, 'department', Number(req.params.departmentId), req.body)
    )
  );
  router.post(
    '/programs',
    ...academicGuard,
    validateBody(createProgramStandaloneSchema),
    wrap(async (req) => ({ __status: 201, __data: await createProgramEntity(req.auth, req.body) }))
  );
  router.patch(
    '/programs/:programId',
    ...academicGuard,
    validateBody(updateProgramSchema),
    wrap((req) => updateProgramEntity(req.auth, Number(req.params.programId), req.body))
  );
  router.post(
    '/programs/:programId/status',
    ...academicGuard,
    validateBody(academicStatusChangeSchema),
    wrap((req) => changeAcademicEntityStatus(req.auth, 'program', Number(req.params.programId), req.body))
  );

  // ---- User Management (System Admin account-only) ----
  router.get('/users', ...usersGuard, wrap((req) => listAllUsers(req.query)));
  router.get('/users/lookups', ...usersGuard, wrap(() => getUserLookups()));
  router.get('/users/export', ...usersGuard, async (req, res, next) => {
    try {
      const csv = await exportUsersCsv(req.auth, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="aau-users-export.csv"');
      res.status(200).send(`\uFEFF${csv}`);
    } catch (err) {
      next(err);
    }
  });
  router.post(
    '/users',
    ...usersGuard,
    validateBody(createAdminUserSchema),
    wrap(async (req) => ({ __status: 201, __data: await createUser(req.auth, req.body) }))
  );
  router.post(
    '/users/bulk',
    ...usersGuard,
    validateBody(bulkUserActionSchema),
    wrap((req) => bulkUserAction(req.auth, req.body))
  );
  router.post('/users/import/inspect', ...importGuard, uploadCsv, async (req, res, next) => {
    try {
      assertValidImportUpload(req.file);
      const out = await inspectUserImportFile({
        fileName: req.file.originalname,
        buffer: req.file.buffer,
      });
      res.status(200).json(out);
    } catch (err) {
      next(err);
    }
  });
  router.post('/users/import/validate', ...importGuard, uploadCsv, async (req, res, next) => {
    try {
      assertValidImportUpload(req.file);
      let mapping = null;
      if (req.body?.mapping) {
        if (typeof req.body.mapping === 'string') {
          try {
            mapping = JSON.parse(req.body.mapping);
          } catch {
            throw Errors.validation('Column mapping must be valid JSON.', [
              { field: 'mapping', message: 'Invalid JSON syntax.' },
            ]);
          }
        } else {
          mapping = req.body.mapping;
        }
      }
      const lookups = await getUserLookups();
      const out = await validateUserImportBatch({
        fileName: req.file.originalname,
        buffer: req.file.buffer,
        mapping,
        defaultRole: req.body?.defaultRole || null,
        actorId: req.auth.userId,
        lookups,
      });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });
  router.post(
    '/users/import/:batchId/commit',
    ...importGuard,
    validateBody(commitUserImportSchema),
    wrap((req) => commitUserImportBatch(Number(req.params.batchId), req.body, req.auth))
  );
  router.get('/users/:userId', ...usersGuard, wrap((req) => getUserDetail(Number(req.params.userId))));
  router.patch(
    '/users/:userId',
    ...usersGuard,
    validateBody(updateAdminUserSchema),
    wrap((req) => updateUser(req.auth, Number(req.params.userId), req.body))
  );
  router.put(
    '/users/:userId/role',
    ...usersGuard,
    validateBody(changeUserRoleSchema),
    wrap((req) => changeUserRole(req.auth, Number(req.params.userId), req.body))
  );
  router.post(
    '/users/:userId/status',
    ...usersGuard,
    validateBody(changeUserStatusSchema),
    wrap((req) => changeUserStatus(req.auth, Number(req.params.userId), req.body))
  );
  router.post(
    '/users/:userId/remove',
    ...usersGuard,
    validateBody(removeUserAccountSchema),
    wrap((req) => removeUserAccount(req.auth, Number(req.params.userId), req.body))
  );
  router.post(
    '/users/:userId/restore',
    ...usersGuard,
    validateBody(restoreUserAccountSchema),
    wrap((req) => restoreUserAccount(req.auth, Number(req.params.userId), req.body))
  );
  router.post(
    '/users/:userId/deactivate',
    ...usersGuard,
    wrap((req) => deactivateUser(req.auth, Number(req.params.userId)))
  );
  router.post(
    '/users/:userId/resend-invite',
    ...usersGuard,
    inviteLimiter,
    wrap((req) => resendUserInvite(req.auth, Number(req.params.userId)))
  );
  router.post(
    '/users/:userId/reset-access',
    ...usersGuard,
    validateBody(resetUserAccessSchema),
    wrap((req) => resetUserAccess(req.auth, Number(req.params.userId), req.body))
  );
  router.post(
    '/users/:userId/email-deliverability',
    ...usersGuard,
    validateBody(updateEmailDeliverabilitySchema),
    wrap((req) => updateUserEmailDeliverability(req.auth, Number(req.params.userId), req.body))
  );
  router.get(
    '/users/:userId/email-logs',
    ...usersGuard,
    wrap((req) => listUserEmailLogs(Number(req.params.userId)))
  );
  router.post(
    '/email-logs/:emailLogId/resend',
    ...settingsGuard,
    inviteLimiter,
    wrap((req) => resendEmailLog(req.auth, Number(req.params.emailLogId)))
  );

  router.get('/roles', ...rolesGuard, wrap(() => getRolePermissionMatrixEnriched({ env })));
  router.put(
    '/roles/:roleId/permissions',
    ...rolesGuard,
    validateBody(updateRolePermissionsSchema),
    wrap((req) => updateRolePermissions(req.auth, Number(req.params.roleId), req.body))
  );
  router.post(
    '/roles/:roleId/permissions/reset',
    ...rolesGuard,
    validateBody(resetRolePermissionsSchema),
    wrap((req) => resetRolePermissionsToDefault(req.auth, Number(req.params.roleId), req.body))
  );
  router.get('/display-titles', ...titlesGuard, wrap(() => listDisplayTitles()));
  router.put(
    '/display-titles/:roleId',
    ...titlesGuard,
    validateBody(setDisplayTitleSchema),
    wrap((req) => setDisplayTitle(req.auth, Number(req.params.roleId), req.body))
  );

  router.get('/workflows', ...workflowsGuard, wrap(() => listWorkflows()));
  router.get('/workflows/:typeCode', ...workflowsGuard, wrap((req) => getWorkflowDetail(req.params.typeCode)));
  router.get(
    '/workflows/:typeCode/compare',
    ...workflowsGuard,
    wrap((req) => {
      const fromWorkflowId = Number(req.query.from);
      const toWorkflowId = Number(req.query.to);
      if (!Number.isInteger(fromWorkflowId) || fromWorkflowId <= 0 || !Number.isInteger(toWorkflowId) || toWorkflowId <= 0) {
        throw Errors.validation('Provide valid positive integer "from" and "to" workflow version IDs.');
      }
      return compareWorkflowVersions(req.params.typeCode, { fromWorkflowId, toWorkflowId });
    })
  );
  router.post(
    '/workflows/:typeCode/preview',
    ...workflowsGuard,
    validateBody(previewWorkflowRouteSchema),
    wrap((req) => previewWorkflowRoute(req.params.typeCode, req.body))
  );
  router.post(
    '/workflows/:typeCode/drafts',
    ...workflowsGuard,
    validateBody(createWorkflowDraftSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createWorkflowDraft(req.auth, req.params.typeCode, req.body),
    }))
  );
  router.put(
    '/workflows/versions/:workflowId/stages',
    ...workflowsGuard,
    validateBody(updateWorkflowDraftStagesSchema),
    wrap((req) => updateWorkflowDraftStages(req.auth, Number(req.params.workflowId), req.body))
  );
  router.post(
    '/workflows/versions/:workflowId/check',
    ...workflowsGuard,
    wrap((req) => checkWorkflowDraftDetailed(Number(req.params.workflowId)))
  );
  router.post(
    '/workflows/versions/:workflowId/publish',
    ...workflowsGuard,
    validateBody(publishWorkflowDraftSchema),
    wrap((req) => publishWorkflowDraft(req.auth, Number(req.params.workflowId), req.body))
  );
  router.delete(
    '/workflows/versions/:workflowId',
    ...workflowsGuard,
    wrap((req) => discardWorkflowDraft(req.auth, Number(req.params.workflowId)))
  );

  router.get('/cross-college-scopes', ...workflowsGuard, wrap(() => listCrossCollegeScopesEnriched()));
  router.get(
    '/cross-college-scopes/coverage',
    ...workflowsGuard,
    wrap(() => getCrossCollegeCoverageGrid())
  );
  router.post(
    '/cross-college-scopes',
    ...workflowsGuard,
    validateBody(crossCollegeRuleSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await createCrossCollegeRule(req.auth, req.body),
    }))
  );
  router.patch(
    '/cross-college-scopes/:scopeId',
    ...workflowsGuard,
    validateBody(crossCollegeRuleSchema),
    wrap((req) => updateCrossCollegeRule(req.auth, Number(req.params.scopeId), req.body))
  );
  router.patch(
    '/cross-college-scopes/:scopeId/status',
    ...workflowsGuard,
    validateBody(crossCollegeRuleStatusSchema),
    wrap((req) =>
      setCrossCollegeRuleStatus(req.auth, Number(req.params.scopeId), req.body)
    )
  );
  router.post(
    '/cross-college-scopes/kennedy-standard',
    ...workflowsGuard,
    validateBody(setupKennedyRulesSchema),
    wrap((req) => setupStandardKennedyRules(req.auth, req.body))
  );

  // ---- Office Management & Officer Assignment (System Admin — all colleges) ----
  router.get('/offices', ...collegesGuard, wrap((req) => listAdminOffices(req.query)));
  router.get('/offices/lookups', ...collegesGuard, wrap(() => getAdminOfficeLookups()));
  router.post(
    '/offices',
    ...collegesGuard,
    validateBody(createAdminOfficeSchema),
    wrap(async (req) => ({ __status: 201, __data: await createAdminOffice(req.auth, req.body) }))
  );
  router.patch(
    '/offices/:officeId',
    ...collegesGuard,
    validateBody(updateAdminOfficeSchema),
    wrap((req) => updateAdminOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/deactivate',
    ...collegesGuard,
    validateBody(deactivateAdminOfficeSchema),
    wrap((req) => deactivateAdminOffice(req.auth, Number(req.params.officeId), req.body))
  );
  router.post(
    '/offices/:officeId/reactivate',
    ...collegesGuard,
    wrap((req) => reactivateAdminOffice(req.auth, Number(req.params.officeId)))
  );
  router.post(
    '/offices/:officeId/assignments',
    ...collegesGuard,
    validateBody(assignAdminOfficeOfficerSchema),
    wrap(async (req) => ({
      __status: 201,
      __data: await assignOfficerToAdminOffice(req.auth, Number(req.params.officeId), req.body),
    }))
  );
  router.post(
    '/offices/assignments/:assignmentId/remove',
    ...collegesGuard,
    validateBody(removeAdminOfficeOfficerSchema),
    wrap((req) =>
      removeAdminOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );
  router.post(
    '/offices/assignments/:assignmentId/move',
    ...collegesGuard,
    validateBody(moveAdminOfficeOfficerSchema),
    wrap((req) =>
      moveAdminOfficerAssignment(req.auth, Number(req.params.assignmentId), req.body)
    )
  );

  // ---- Proposals & Student Reports Inbox (System Admin only) ----
  router.get('/proposals/summary', ...proposalsGuard, wrap(() => getAdminProposalsSummary()));
  router.get('/proposals', ...proposalsGuard, wrap((req) => listAdminProposals(req.query)));
  router.get(
    '/proposals/:proposalId',
    ...proposalsGuard,
    wrap((req) => getAdminProposalDetail(Number(req.params.proposalId)))
  );
  router.post(
    '/proposals/:proposalId/decide',
    ...proposalsGuard,
    validateBody(decideAdminProposalSchema),
    wrap((req) => decideAdminProposal(req.auth, Number(req.params.proposalId), req.body))
  );

  router.get('/settings', ...settingsGuard, wrap(() => getPlatformSettings()));
  router.patch(
    '/settings',
    ...settingsGuard,
    validateBody(updatePlatformSettingsSchema),
    wrap((req) => updatePlatformSettings(req.auth, req.body))
  );

  router.get('/imports', ...importGuard, wrap(() => listImports()));
  router.get('/imports/:batchId', ...importGuard, wrap((req) => getImportBatchDetail(Number(req.params.batchId))));
  router.post('/imports', ...importGuard, uploadCsv, async (req, res, next) => {
    try {
      const dataset = String(req.body?.dataset || 'STUDENTS').toUpperCase();
      if (!req.file) {
        return res.status(422).json({
          error: { code: 'VALIDATION_FAILED', message: 'CSV file is required.', details: [] },
        });
      }
      const out = await createValidatedImportBatch({
        dataset,
        fileName: req.file.originalname,
        csvText: req.file.originalname.toLowerCase().endsWith('.xlsx')
          ? null
          : req.file.buffer.toString('utf8'),
        buffer: req.file.buffer,
        userId: req.auth.userId,
      });
      return res.status(201).json(out);
    } catch (err) {
      return next(err);
    }
  });
  router.post(
    '/imports/:batchId/commit',
    ...importGuard,
    wrap((req) =>
      commitImportBatch(Number(req.params.batchId), {
        actorId: req.auth.userId,
        actorRoleCode: req.auth.primaryRoleCode,
      })
    )
  );

  // ---- Global Audit Log (System Admin only, append-only) ----
  router.get('/audit/overview', ...auditGuard, wrap((req) => getGlobalAuditOverview(req.auth)));
  router.get('/audit/export', ...auditGuard, async (req, res, next) => {
    try {
      const { fileName, csv } = await exportGlobalAuditCsv(req.auth, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });
  router.get('/audit/:auditId', ...auditGuard, wrap((req) => getGlobalAuditDetail(Number(req.params.auditId))));
  router.get('/audit', ...auditGuard, wrap((req) => listGlobalAuditFiltered(req.auth, req.query)));

  return router;
}
