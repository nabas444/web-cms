import { Router } from 'express';
import { z } from 'zod';
import { ROLE_CODE } from '../../config/constants.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { registerPositiveIntParams } from '../../middleware/validateParams.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import {
  archiveChatConversation,
  createChatConversation,
  listChatConversations,
  listChatMessages,
  sendStudentChatMessage,
} from './studentService.js';

const createConvSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
});

const sendMsgSchema = z.object({
  content: z.string().trim().min(1).max(1000),
});

export function buildAiStudentRouter({ sessionMiddleware = requireSession, env = null } = {}) {
  const router = Router();
  registerPositiveIntParams(router, ['conversationId']);
  const studentOnly = [
    sessionMiddleware,
    requirePermission('USE_AI_ASSISTANT', { legacyRoles: [ROLE_CODE.STUDENT], env }),
  ];
  const chatRateLimiter = createRateLimiter({ windowMs: 60_000, max: 15, namespace: 'ai-chat' });

  router.get('/conversations', ...studentOnly, async (req, res, next) => {
    try {
      res.status(200).json(await listChatConversations(req.auth.userId, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/conversations',
    ...studentOnly,
    validateBody(createConvSchema),
    async (req, res, next) => {
      try {
        const conv = await createChatConversation(req.auth.userId, req.body?.title);
        res.status(201).json(conv);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/conversations/:conversationId/messages', ...studentOnly, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await listChatMessages(req.auth.userId, Number(req.params.conversationId), req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/conversations/:conversationId/messages',
    ...studentOnly,
    chatRateLimiter,
    validateBody(sendMsgSchema),
    async (req, res, next) => {
      try {
        res
          .status(200)
          .json(
            await sendStudentChatMessage(
              req.auth.userId,
              Number(req.params.conversationId),
              req.body.content
            )
          );
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/conversations/:conversationId/archive', ...studentOnly, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await archiveChatConversation(req.auth.userId, Number(req.params.conversationId)));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
