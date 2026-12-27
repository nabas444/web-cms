import { Router } from 'express';
import multer from 'multer';
import { getPool } from '../../db/pool.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validateBody } from '../../middleware/validate.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { deleteStoredFile, saveUploadedFile } from '../../services/fileStorage.js';
import { MAX_PHOTO_UPLOAD_BYTES, processProfilePhoto } from '../../services/imageProcessor.js';
import { maskIpAddress, safeWriteAudit } from '../../services/auditService.js';
import {
  listActiveUserSessions,
  revokeOtherUserSessions,
  revokeUserSessionById,
} from '../../services/userSessionService.js';
import { AppError, ERROR_CODES } from '../../utils/errors.js';
import {
  exportMyActivityCsv,
  getMyActivitySummary,
  listMyActivity,
} from '../audit/service.js';
import { profileUpdateSchema } from './schemas.js';
import { getMyProfile, updateMyProfile } from './controller.js';

function createPhotoUploadMiddleware() {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PHOTO_UPLOAD_BYTES, files: 1, fields: 10, fieldSize: 16 * 1024 },
  }).single('file');

  return (req, res, next) => {
    upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            413,
            ERROR_CODES.FILE_TOO_LARGE,
            'Photo exceeds the 2 MB maximum upload size.'
          )
        );
      }
      return next(new AppError(422, ERROR_CODES.VALIDATION_FAILED, err.message));
    });
  };
}

export function buildMeRouter({ sessionMiddleware = requireSession } = {}) {
  const router = Router();
  const photoLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 10,
    namespace: 'me-photo',
    keyFn: (req) => (req.auth?.userId ? `photo:${req.auth.userId}` : null),
  });
  const photoUploadMw = createPhotoUploadMiddleware();

  router.get('/profile', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), getMyProfile);
  router.patch(
    '/profile',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    validateBody(profileUpdateSchema),
    updateMyProfile
  );

  // All authenticated roles (Student, Officer, College Admin, System Admin) may upload/replace their own photo.
  // Target user is always req.auth.userId — never accepted from URL/query/body.
  router.post(
    '/photo',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    photoLimiter,
    photoUploadMw,
    async (req, res, next) => {
      try {
        if (!req.file) {
          throw new AppError(422, ERROR_CODES.VALIDATION_FAILED, 'Profile photo file is required.', [
            { field: 'file', message: 'Required.' },
          ]);
        }

        const processed = await processProfilePhoto(req.file.buffer);
        const db = getPool();

        const [[userRow]] = await db.query(
          'SELECT photo_file_id FROM user_account WHERE user_id = ? LIMIT 1',
          [req.auth.userId]
        );
        const oldFileId = userRow?.photo_file_id ? Number(userRow.photo_file_id) : null;
        let oldFileRow = null;
        if (oldFileId) {
          const [[f]] = await db.query(
            'SELECT file_id, stored_path, storage_driver FROM uploaded_file WHERE file_id = ? LIMIT 1',
            [oldFileId]
          );
          oldFileRow = f || null;
        }

        const saved = await saveUploadedFile(
          {
            purpose: 'USER_PHOTO',
            uploadedBy: req.auth.userId,
            originalName: `avatar-${req.auth.userId}.${processed.extension}`,
            mimeType: processed.mimeType,
            buffer: processed.buffer,
            replacesFileId: oldFileId,
          },
          { db }
        );

        await db.query('UPDATE user_account SET photo_file_id = ? WHERE user_id = ?', [
          saved.fileId,
          req.auth.userId,
        ]);

        if (oldFileRow) {
          await deleteStoredFile(oldFileRow, { db });
        }

        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          collegeId: req.auth.primaryAssignment?.college_id ?? req.auth.student?.college_id ?? null,
          action: 'PROFILE_PHOTO_UPDATED',
          entityType: 'USER_ACCOUNT',
          entityId: req.auth.userId,
          detail: {
            outcome: 'SUCCESS',
            fileId: saved.fileId,
            storageDriver: saved.storageDriver,
            sizeBytes: saved.sizeBytes,
            replacedFileId: oldFileId,
          },
        });

        res.status(200).json({
          photoUrl: saved.url,
          fileId: saved.fileId,
          sizeBytes: saved.sizeBytes,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Remove own profile photo: clears user_account.photo_file_id and deletes the stored object.
  router.delete(
    '/photo',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    async (req, res, next) => {
      try {
        const db = getPool();
        const [[userRow]] = await db.query(
          'SELECT photo_file_id FROM user_account WHERE user_id = ? LIMIT 1',
          [req.auth.userId]
        );
        const oldFileId = userRow?.photo_file_id ? Number(userRow.photo_file_id) : null;
        let oldFileRow = null;
        if (oldFileId) {
          const [[f]] = await db.query(
            'SELECT file_id, stored_path, storage_driver FROM uploaded_file WHERE file_id = ? LIMIT 1',
            [oldFileId]
          );
          oldFileRow = f || null;
        }

        await db.query('UPDATE user_account SET photo_file_id = NULL WHERE user_id = ?', [
          req.auth.userId,
        ]);

        if (oldFileRow) {
          await deleteStoredFile(oldFileRow, { db });
        }

        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          collegeId: req.auth.primaryAssignment?.college_id ?? req.auth.student?.college_id ?? null,
          action: 'PROFILE_PHOTO_REMOVED',
          entityType: 'USER_ACCOUNT',
          entityId: req.auth.userId,
          detail: { outcome: 'SUCCESS', removedFileId: oldFileId },
        });

        res.status(200).json({ photoUrl: null });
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

  // Active sessions & device management (strictly own sessions for req.auth.userId)
  router.get('/sessions', sessionMiddleware, requireRole('ANY_AUTHENTICATED'), async (req, res, next) => {
    try {
      const items = await listActiveUserSessions(req.auth.userId, req.auth.sessionId ?? null);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/sessions/revoke-others',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    async (req, res, next) => {
      try {
        const result = await revokeOtherUserSessions(
          req.auth.userId,
          req.auth.sessionId ?? null,
          'Signed out from all other devices'
        );
        const maskedIp = maskIpAddress(req.ip);
        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          collegeId: req.auth.primaryAssignment?.college_id ?? req.auth.student?.college_id ?? null,
          action: 'AUTH_OTHER_SESSIONS_REVOKED',
          entityType: 'AUTH_SESSION',
          entityId: req.auth.userId,
          detail: {
            revokedCount: result.revokedCount,
            ...(maskedIp ? { maskedIp } : {}),
          },
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/sessions/:sessionId',
    sessionMiddleware,
    requireRole('ANY_AUTHENTICATED'),
    async (req, res, next) => {
      try {
        const sid = Number(req.params.sessionId);
        if (!Number.isInteger(sid) || sid <= 0) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Session not found.');
        }
        const isCurrent =
          req.auth.sessionId !== null &&
          req.auth.sessionId !== undefined &&
          Number(req.auth.sessionId) === sid;
        const result = await revokeUserSessionById(req.auth.userId, sid, 'Ended by user');
        const maskedIp = maskIpAddress(req.ip);
        await safeWriteAudit({
          actorId: req.auth.userId,
          actorRoleCode: req.auth.primaryRoleCode,
          collegeId: req.auth.primaryAssignment?.college_id ?? req.auth.student?.college_id ?? null,
          action: 'AUTH_SESSION_REVOKED',
          entityType: 'AUTH_SESSION',
          entityId: sid,
          detail: {
            endedCurrent: isCurrent,
            ...(maskedIp ? { maskedIp } : {}),
          },
        });
        if (isCurrent) {
          res.clearCookie('aau_session', { path: '/' });
        }
        res.status(200).json({ ...result, endedCurrent: isCurrent });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
