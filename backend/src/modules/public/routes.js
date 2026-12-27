import { Router } from 'express';
import { getPool } from '../../db/pool.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { verifyStoredPdfHash } from '../../services/pdfService.js';

/**
 * Public QR Verification endpoint (UI-09, UC-25, FR-105, BR-060).
 * No login required. Rate-limited to 30 req/min/IP. Never reveals student number, phone, photo, or notes.
 */
export function buildPublicRouter() {
  const router = Router();
  const verifyLimiter = createRateLimiter({ windowMs: 60_000, max: 30, namespace: 'public-verify' });

  router.get('/verify/:qrToken', verifyLimiter, async (req, res, next) => {
    try {
      const [[doc]] = await getPool().query(
        'SELECT pdf_path, storage_driver, pdf_hash, snapshot FROM completion_document WHERE qr_token = ? LIMIT 1',
        [req.params.qrToken]
      );
      if (!doc) {
        return res.status(404).json({ valid: false });
      }

      const { integrity } = await verifyStoredPdfHash(doc.pdf_path, doc.pdf_hash, {
        storageDriver: doc.storage_driver || 'local',
      });
      const isValid = integrity === 'HASH_OK';
      const snap = typeof doc.snapshot === 'string' ? JSON.parse(doc.snapshot) : doc.snapshot;

      return res.status(200).json({
        valid: isValid,
        integrity,
        status: isValid ? 'VERIFIED' : integrity,
        ...(!isValid
          ? {
              message:
                'Document integrity verification failed. Contact the AAU Registrar Office before accepting this document.',
            }
          : {}),
        referenceNo: snap.referenceNo,
        formName: snap.formName,
        formNoLabel: snap.formNoLabel,
        studentName: snap.studentName,
        completedAt: snap.completedAt,
        approvals: snap.approvals || [],
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
