import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import {
  listOfficeTypes,
  listRoles,
  listCollegeLookup,
  listSchoolLookup,
  listDepartmentLookup,
  listProgramLookup,
  listProgramOfferingLookup,
  getAcademicReference,
} from './controller.js';

export function buildLookupsRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  const adminRoles = [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN];

  router.get('/academic-reference', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), getAcademicReference);
  router.get('/office-types', sessionMiddleware, requireRole(...adminRoles), listOfficeTypes);
  router.get('/roles', sessionMiddleware, requireRole(...adminRoles), listRoles);
  router.get('/colleges', sessionMiddleware, requireRole(...adminRoles), listCollegeLookup);
  router.get('/schools', sessionMiddleware, requireRole(...adminRoles), listSchoolLookup);
  router.get('/departments', sessionMiddleware, requireRole(...adminRoles), listDepartmentLookup);
  router.get('/programs', sessionMiddleware, requireRole(...adminRoles), listProgramLookup);
  router.get('/programs/:programId/offerings', sessionMiddleware, requireRole(...adminRoles), listProgramOfferingLookup);
  router.get(
    '/return-options',
    sessionMiddleware,
    requirePermission(['VIEW_TASK_QUEUE', 'APPROVE_RETURN_TASK'], {
      legacyRoles: ['OFFICE_ROLES'],
      env,
    }),
    async (req, res, next) => {
    try {
      const db = getPool();
      const taskId = Number(req.query.taskId);
      const [[task]] = await db.query(
        `SELECT cr.form_type_id, ws.office_type_id
           FROM clearance_task ct
           JOIN clearance_request cr ON cr.request_id = ct.request_id
           JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
          WHERE ct.task_id = ?
          LIMIT 1`,
        [taskId]
      );
      if (!task) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.', details: [] } });
      }
      const [categories] = await db.query(
        `SELECT category_id AS categoryId, code, label_en AS label
           FROM return_reason_category
          WHERE is_active = 1
            AND (form_type_id IS NULL OR form_type_id = ?)
            AND (office_type_id IS NULL OR office_type_id = ?)`,
        [task.form_type_id, task.office_type_id]
      );
      const [items] = await db.query(
        `SELECT item_id AS itemId, item_key AS itemKey, label_en AS label, target, field_keys
           FROM correctable_item
          WHERE is_active = 1
            AND (form_type_id IS NULL OR form_type_id = ?)
            AND (office_type_id IS NULL OR office_type_id = ?)`,
        [task.form_type_id, task.office_type_id]
      );
      return res.status(200).json({
        reasonCategories: categories.map((c) => ({ ...c, categoryId: Number(c.categoryId) })),
        correctItems: items.map((i) => ({
          itemId: Number(i.itemId),
          itemKey: i.itemKey,
          label: i.label,
          target: i.target,
          fieldKeys: typeof i.field_keys === 'string' ? JSON.parse(i.field_keys) : i.field_keys ?? [],
        })),
      });
    } catch (err) {
      return next(err);
    }
  });
  return router;
}
