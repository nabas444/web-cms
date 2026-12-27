import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import multer from 'multer';
import { createUploadMiddleware } from '../../src/middleware/upload.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { configService } from '../../src/services/configService.js';
import {
  assertDocumentCountWithinLimit,
  MAX_DOCUMENTS_PER_REQUEST,
} from '../../src/modules/requests/service.js';

describe('U2: Upload size limit in multer, MulterError handling, and document count cap', () => {
  it('refuses oversized uploads early in multer with 413 FILE_TOO_LARGE without buffering req.file', async () => {
    const spy = vi.spyOn(configService, 'get').mockImplementation(async (key) => {
      if (key === 'upload.max_mb') return 1; // 1 MB cap for fast test
      if (key === 'upload.allowed_mime') return ['image/jpeg', 'image/png', 'application/pdf'];
      return null;
    });
    try {
      let handlerCalled = false;
      let capturedReqFile = 'NOT_SET';
      const app = express();
      app.post('/upload', createUploadMiddleware({ fieldName: 'file' }), (req, res) => {
        handlerCalled = true;
        res.status(200).json({ size: req.file?.size });
      });
      app.use((err, req, res, next) => {
        capturedReqFile = req.file;
        errorHandler(err, req, res, next);
      });

      const bigBuf = Buffer.alloc(1.5 * 1024 * 1024, 0x41);
      const res = await request(app)
        .post('/upload')
        .attach('file', bigBuf, { filename: 'huge.pdf', contentType: 'application/pdf' });

      expect(handlerCalled).toBe(false);
      expect(capturedReqFile).toBeUndefined();
      expect(res.status).toBe(413);
      expect(res.body.error.code).toBe('FILE_TOO_LARGE');

      // Multiple files in one request must also be rejected cleanly (not 500)
      const twoFiles = await request(app)
        .post('/upload')
        .attach('file', Buffer.from('%PDF-1.4\n'), { filename: 'a.pdf', contentType: 'application/pdf' })
        .attach('file', Buffer.from('%PDF-1.4\n'), { filename: 'b.pdf', contentType: 'application/pdf' });
      expect([400, 422]).toContain(twoFiles.status);
    } finally {
      spy.mockRestore();
    }
  });

  it('caps supporting documents per request while allowing replacement of an existing requirementKey', () => {
    const currentFiles = Array.from({ length: MAX_DOCUMENTS_PER_REQUEST }, (_, i) => ({
      file_id: i + 1,
      is_current: 1,
      deleted_at: null,
    }));

    expect(() =>
      assertDocumentCountWithinLimit(currentFiles, { replacingExisting: false })
    ).toThrow(/Maximum of 10 supporting documents/);

    // Replacing an existing file for a requirementKey is still allowed at the cap
    expect(() =>
      assertDocumentCountWithinLimit(currentFiles, { replacingExisting: true })
    ).not.toThrow();

    // Non-current or deleted files do not count against the active limit
    const retiredFiles = currentFiles.map((f, idx) =>
      idx === 0 ? { ...f, is_current: 0 } : f
    );
    expect(() =>
      assertDocumentCountWithinLimit(retiredFiles, { replacingExisting: false })
    ).not.toThrow();
  });

  it('maps raw MulterError LIMIT_FILE_SIZE to 413 FILE_TOO_LARGE in errorHandler (for AI & import routes)', async () => {
    const app = express();
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 1024, files: 1 },
    }).single('file');
    app.post('/ai-upload', upload, (_req, res) => res.status(200).json({ ok: true }));
    app.use(errorHandler);

    const res = await request(app)
      .post('/ai-upload')
      .attach('file', Buffer.alloc(2048, 0x20), { filename: 'big.txt', contentType: 'text/plain' });

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });
});
