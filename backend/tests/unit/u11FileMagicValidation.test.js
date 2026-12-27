import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import {
  validateUploadedFile,
  createUploadMiddleware,
} from '../../src/middleware/upload.js';
import { validateKnowledgeFile } from '../../src/modules/ai/adminService.js';
import { sanitizeDownloadFilename } from '../../src/utils/fileMagic.js';
import { configService } from '../../src/services/configService.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

// Valid 1x1 PNG image
const REAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

describe('U11 — Server-side magic-byte file validation (never trust client MIME)', () => {
  it('rejects a plain text / HTML / script file spoofed as application/pdf with 415', () => {
    const spoofedPdf = {
      originalname: 'evil.pdf',
      mimetype: 'application/pdf',
      size: 64,
      buffer: Buffer.from('<html><script>alert(1)</script></html>'),
    };
    expect(() =>
      validateUploadedFile(spoofedPdf, {
        allowedMime: ['image/jpeg', 'image/png', 'application/pdf'],
        maxMb: 5,
      })
    ).toThrowError(/Unsupported file type|does not match/i);
  });

  it('rejects a text file spoofed as image/png with 415', () => {
    const spoofedPng = {
      originalname: 'fake.png',
      mimetype: 'image/png',
      size: 20,
      buffer: Buffer.from('not really a png file'),
    };
    expect(() =>
      validateUploadedFile(spoofedPng, {
        allowedMime: ['image/jpeg', 'image/png', 'application/pdf'],
        maxMb: 5,
      })
    ).toThrowError(/Unsupported file type|does not match/i);
  });

  it('rejects a binary/HTML payload spoofed as PDF or DOCX in validateKnowledgeFile with 415', () => {
    expect(() =>
      validateKnowledgeFile({
        originalname: 'spoof.pdf',
        mimetype: 'application/pdf',
        size: 32,
        buffer: Buffer.from('MZ\x90\x00not-a-pdf-executable'),
      })
    ).toThrowError(/Unsupported|does not match/i);

    expect(() =>
      validateKnowledgeFile({
        originalname: 'spoof.docx',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 32,
        buffer: Buffer.from('plain text masquerading as docx'),
      })
    ).toThrowError(/Unsupported|does not match/i);
  });

  it('rejects a renamed .txt uploaded as .png through createUploadMiddleware with HTTP 415', async () => {
    const spy = vi.spyOn(configService, 'get').mockImplementation(async (key) => {
      if (key === 'upload.max_mb') return 5;
      if (key === 'upload.allowed_mime') return ['image/jpeg', 'image/png', 'application/pdf'];
      return null;
    });

    try {
      const app = express();
      app.post('/upload', createUploadMiddleware(), (req, res) => {
        res.status(200).json({ mime: req.file.mimetype, size: req.file.size });
      });
      app.use(errorHandler);

      const res = await request(app)
        .post('/upload')
        .attach('file', Buffer.from('Hello I am a text file pretending to be a PNG'), {
          filename: 'receipt.png',
          contentType: 'image/png',
        });

      expect(res.status).toBe(415);
      expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

      // Real PNG passes magic-byte check and sharp re-encode cleanly
      const okRes = await request(app)
        .post('/upload')
        .attach('file', REAL_PNG, { filename: 'receipt.png', contentType: 'image/png' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.mime).toBe('image/png');
      expect(okRes.body.size).toBeGreaterThan(0);

      // Corrupted file with fake PNG header only is rejected by sharp re-encode with 415
      const badImg = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('corrupt-trailing-payload'),
      ]);
      const corruptRes = await request(app)
        .post('/upload')
        .attach('file', badImg, { filename: 'corrupt.png', contentType: 'image/png' });
      expect(corruptRes.status).toBe(415);
    } finally {
      spy.mockRestore();
    }
  });

  it('sanitizes download filenames against header injection', () => {
    expect(sanitizeDownloadFilename('evil"\r\nX-Injected: 1.pdf')).toBe('evil___X-Injected: 1.pdf');
    expect(sanitizeDownloadFilename('../../secret/doc.pdf')).toBe('.._.._secret_doc.pdf');
  });
});
