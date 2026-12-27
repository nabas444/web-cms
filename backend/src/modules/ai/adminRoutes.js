import { Router } from 'express';
import multer from 'multer';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import {
  createKnowledgeDocSchema,
  approveKnowledgeVersionSchema,
} from './schemas.js';
import {
  listKnowledgeDocuments,
  getKnowledgeDocument,
  createKnowledgeDocument,
  uploadKnowledgeVersion,
  approveKnowledgeVersion,
  retryKnowledgeIndexing,
  retireKnowledgeVersion,
  getAiUsageSummary,
  getKnowledgeStoreStatus,
} from './adminService.js';

export function buildAiAdminRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, ['documentId', 'versionId']);
  const sysAdmin = [
    sessionMiddleware,
    requirePermission('MANAGE_KNOWLEDGE_BASE', { legacyRoles: [ROLE_CODE.SYSTEM_ADMIN], env }),
  ];
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 20, fieldSize: 64 * 1024 },
  }).single('file');

  router.get('/knowledge-store', ...sysAdmin, async (_req, res, next) => {
    try {
      res.status(200).json(await getKnowledgeStoreStatus());
    } catch (err) {
      next(err);
    }
  });

  router.get('/knowledge-documents', ...sysAdmin, async (req, res, next) => {
    try {
      res.status(200).json(await listKnowledgeDocuments(req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/knowledge-documents', ...sysAdmin, upload, async (req, res, next) => {
    try {
      const parsed = createKnowledgeDocSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(422).json({
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Some fields need your attention.',
            details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
          },
        });
      }
      const created = await createKnowledgeDocument(req.auth, parsed.data, req.file);
      return res.status(201).json(created);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/knowledge-documents/:documentId', ...sysAdmin, async (req, res, next) => {
    try {
      res.status(200).json(await getKnowledgeDocument(Number(req.params.documentId)));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/knowledge-documents/:documentId/versions',
    ...sysAdmin,
    upload,
    async (req, res, next) => {
      try {
        const created = await uploadKnowledgeVersion(
          req.auth,
          Number(req.params.documentId),
          { changeNote: req.body?.changeNote || null },
          req.file
        );
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/knowledge-documents/:documentId/versions/:versionId/approve',
    ...sysAdmin,
    validateBody(approveKnowledgeVersionSchema),
    async (req, res, next) => {
      try {
        res.status(200).json(
          await approveKnowledgeVersion(
            req.auth,
            Number(req.params.documentId),
            Number(req.params.versionId),
            req.body
          )
        );
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/knowledge-documents/:documentId/versions/:versionId/retry-index',
    ...sysAdmin,
    async (req, res, next) => {
      try {
        res.status(200).json(
          await retryKnowledgeIndexing(
            req.auth,
            Number(req.params.documentId),
            Number(req.params.versionId)
          )
        );
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/knowledge-documents/:documentId/versions/:versionId/retire',
    ...sysAdmin,
    async (req, res, next) => {
      try {
        res.status(200).json(
          await retireKnowledgeVersion(
            req.auth,
            Number(req.params.documentId),
            Number(req.params.versionId)
          )
        );
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/ai-usage', ...sysAdmin, async (_req, res, next) => {
    try {
      res.status(200).json(await getAiUsageSummary());
    } catch (err) {
      next(err);
    }
  });

  return router;
}
