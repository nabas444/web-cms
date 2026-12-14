import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validateBody } from '../../middleware/validate.js';
import { createUploadMiddleware } from '../../middleware/upload.js';
import { saveUploadedFile } from '../../services/fileStorage.js';
import { safeWriteAudit } from '../../services/auditService.js';
import {
  exportMyActivityCsv,
  getMyActivitySummary,
  listMyActivity,
} from '../audit/service.js';
import { profileUpdateSchema } from './schemas.js';
import { getMyProfile, updateMyProfile } from './controller.js';

export function buildMeRouter({ sessionMiddleware = requireSession } = {}) {
  const router = Router();
  router.get('/profile', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), getMyProfile);
  router.patch(
    '/profile',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    validateBody(profileUpdateSchema),
    updateMyProfile
  );
  // Staff-only photo upload (DC-33: ROLE_STUDENT refused with 403 FORBIDDEN)
  router.post(
    '/photo',
    sessionMiddleware,
    requireRole('OFFICE_ROLES', ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN),
    createUploadMiddleware({ fieldName: 'file' }),
    async (req, res, next) => {
      try {
        const saved = await saveUploadedFile({
          purpose: 'USER_PHOTO',
          uploadedBy: req.auth.userId,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          buffer: req.file.buffer,
        });
        await getPool().query('UPDATE user_account SET photo_file_id = ? WHERE user_id = ?', [
          saved.fileId,
          req.auth.userId,
        ]);
        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          collegeId: req.auth.primaryAssignment?.college_id ?? null,
          action: 'PROFILE_PHOTO_UPDATED',
          entityType: 'USER_ACCOUNT',
          entityId: req.auth.userId,
          detail: { outcome: 'SUCCESS' },
        });
        res.status(200).json({ photoUrl: saved.url });
      } catch (err) {
        next(err);
      }
    }
  );

  // Per-user "My activity" (all 4 roles, strictly server-scoped to req.auth.userId)
  router.get('/activity/summary', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), async (req, res, next) => {
    try {
      res.status(200).json(await getMyActivitySummary(req.auth));
    } catch (err) {
      next(err);
    }
  });
  router.get('/activity/export', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), async (req, res, next) => {
    try {
      const { fileName, csv } = await exportMyActivityCsv(req.auth, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });
  router.get('/activity', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), async (req, res, next) => {
    try {
      res.status(200).json(await listMyActivity(req.auth, req.query));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
