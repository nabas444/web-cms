import express, { Router } from 'express';
import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  handleResendWebhookEvent,
  verifyResendWebhookSignature,
} from '../../services/emailDeliveryService.js';

/**
 * Resend Webhook endpoint (`POST /api/v1/webhooks/resend`).
 * Mounted BEFORE express.json() so HMAC-SHA256 verification runs on the exact raw body.
 * Requires RESEND_WEBHOOK_SECRET in production (and rejects any missing/invalid signature).
 */
export function buildResendWebhookRouter({ env = getEnv(), handleEvent = handleResendWebhookEvent } = {}) {
  const router = Router();

  router.post(
    '/resend',
    express.raw({ type: ['application/json', 'application/*+json'], limit: '256kb' }),
    async (req, res, next) => {
      try {
        const secret = String(env.RESEND_WEBHOOK_SECRET || '').trim();
        if (!secret) {
          logger.warn('Resend webhook rejected: RESEND_WEBHOOK_SECRET is not configured');
          return res.status(env.NODE_ENV === 'production' ? 503 : 401).json({
            error: {
              code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
              message: 'Webhook signing secret is not configured.',
            },
          });
        }

        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');
        const check = verifyResendWebhookSignature({
          rawBody,
          headers: req.headers,
          secret,
        });
        if (!check.valid) {
          logger.warn('Resend webhook rejected: invalid signature', { reason: check.reason });
          return res.status(401).json({
            error: {
              code: 'INVALID_WEBHOOK_SIGNATURE',
              message: 'Invalid webhook signature.',
            },
          });
        }

        let parsed;
        try {
          parsed = JSON.parse(rawBody.toString('utf8'));
        } catch {
          return res.status(400).json({
            error: {
              code: 'INVALID_WEBHOOK_PAYLOAD',
              message: 'Malformed JSON payload.',
            },
          });
        }

        const svixId =
          String(req.headers['svix-id'] || req.headers['webhook-id'] || '').trim() || null;
        const result = await handleEvent(parsed, { svixId });
        return res.status(200).json({ received: true, ...result });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
