import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('U21 — Malformed JSON returns 400 and oversized JSON body returns 413 (not 500)', () => {
  function makeApp() {
    const app = express();
    app.use(express.json({ limit: '1kb' }));
    app.post('/echo', (req, res) => res.json(req.body));
    app.use(errorHandler);
    return app;
  }

  it('returns 400 BAD_REQUEST for malformed JSON body instead of 500', async () => {
    const res = await request(makeApp())
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.message).toMatch(/Malformed JSON/i);
  });

  it('returns 413 for oversized JSON body instead of 500', async () => {
    const res = await request(makeApp())
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ pad: 'x'.repeat(2048) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });
});
