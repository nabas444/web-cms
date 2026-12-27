import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockQuery = vi.fn();
const mockVerifyStoredPdfHash = vi.fn();

vi.mock('../../src/db/pool.js', () => ({
  getPool: () => ({ query: mockQuery }),
}));

vi.mock('../../src/services/pdfService.js', () => ({
  verifyStoredPdfHash: (...args) => mockVerifyStoredPdfHash(...args),
}));

import { buildPublicRouter } from '../../src/modules/public/routes.js';

describe('U13 — Public QR verification returns valid:false on hash mismatch', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockVerifyStoredPdfHash.mockReset();
  });

  function makeApp() {
    const app = express();
    app.use('/api/v1/public', buildPublicRouter());
    return app;
  }

  const sampleDoc = {
    pdf_path: 'pdfs/completion-1.pdf',
    pdf_hash: 'a'.repeat(64),
    snapshot: JSON.stringify({
      referenceNo: '2026-UG-000001',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'FORM CWR/01/2015',
      studentName: 'Test Student',
      completedAt: '2026-12-20T10:00:00.000Z',
      approvals: [],
    }),
  };

  it('returns valid:false and integrity:HASH_MISMATCH when stored PDF fails SHA-256 verification', async () => {
    mockQuery.mockResolvedValueOnce([[sampleDoc]]);
    mockVerifyStoredPdfHash.mockResolvedValueOnce({ bytes: null, integrity: 'HASH_MISMATCH' });

    const res = await request(makeApp()).get('/api/v1/public/verify/tok-tampered');
    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(false);
    expect(res.body.integrity).toBe('HASH_MISMATCH');
  });

  it('returns valid:true and integrity:HASH_OK when stored PDF matches SHA-256 hash', async () => {
    mockQuery.mockResolvedValueOnce([[sampleDoc]]);
    mockVerifyStoredPdfHash.mockResolvedValueOnce({
      bytes: Buffer.from('%PDF-1.4'),
      integrity: 'HASH_OK',
    });

    const res = await request(makeApp()).get('/api/v1/public/verify/tok-ok');
    expect(res.status).toBe(200);
    expect(res.body.valid).toBe(true);
    expect(res.body.integrity).toBe('HASH_OK');
    expect(res.body.referenceNo).toBe('2026-UG-000001');
  });
});
