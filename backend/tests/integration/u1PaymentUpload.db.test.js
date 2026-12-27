import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildRequestsRouter } from '../../src/modules/requests/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';

const dbReady = await isDatabaseAvailable();

// Minimal valid 1x1 PNG bytes
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe.skipIf(!dbReady)('U1: Lost-ID payment receipt upload & seed student avatar (DB)', () => {
  const pool = getPool();
  let studentId;
  let lostIdRequestId;

  function makeApp(userId) {
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/requests',
      buildRequestsRouter({
        sessionMiddleware: (req, _res, next) => {
          req.auth = {
            userId,
            primaryRoleCode: ROLE_CODE.STUDENT,
            actingRoleCode: ROLE_CODE.STUDENT,
            roleCodes: [ROLE_CODE.STUDENT],
            effectivePermissions: ['SUBMIT_REQUEST', 'VIEW_OWN_REQUESTS'],
          };
          next();
        },
      })
    );
    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed();

    const [[stu]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'abebe.bekele@aau.edu.et' LIMIT 1"
    );
    studentId = Number(stu.user_id);

    // Create a fresh DRAFT Lost ID request for this student
    const app = makeApp(studentId);
    const created = await request(app).post('/api/v1/requests').send({ typeCode: 'LOST_ID' });
    expect(created.status).toBe(201);
    lostIdRequestId = created.body.requestId;
  });

  it('uploads and re-uploads a Lost-ID Woreda Police receipt via HTTP without crashing, producing version 2 and exactly one current file', async () => {
    const app = makeApp(studentId);

    const first = await request(app)
      .put(`/api/v1/requests/${lostIdRequestId}/payments/WOREDA_POLICE/evidence`)
      .field('receiptNo', 'WP-2026-001')
      .field('receiptDate', '2026-12-20')
      .field('station', 'Arada Sub-city Police')
      .field('amountEntered', '300')
      .attach('file', VALID_PNG, { filename: 'police-receipt-v1.png', contentType: 'image/png' });

    expect(first.status).toBe(200);
    expect(first.body.paymentCode).toBe('WOREDA_POLICE');
    expect(first.body.files).toHaveLength(1);
    expect(first.body.files[0].versionNo).toBe(1);
    expect(first.body.files[0].isCurrent).toBe(true);
    const firstFileId = first.body.files[0].fileId;

    // Re-upload (while still DRAFT) -> version 2, previous retired
    const second = await request(app)
      .put(`/api/v1/requests/${lostIdRequestId}/payments/WOREDA_POLICE/evidence`)
      .field('receiptNo', 'WP-2026-002')
      .field('receiptDate', '2026-12-21')
      .field('station', 'Arada Sub-city Police')
      .field('amountEntered', '300')
      .attach('file', VALID_PNG, { filename: 'police-receipt-v2.png', contentType: 'image/png' });

    expect(second.status).toBe(200);
    expect(second.body.files).toHaveLength(2);
    const currentFiles = second.body.files.filter((f) => f.isCurrent);
    expect(currentFiles).toHaveLength(1);
    expect(currentFiles[0].versionNo).toBe(2);
    expect(currentFiles[0].fileId).not.toBe(firstFileId);

    const [rows] = await pool.query(
      `SELECT file_id, version_no, is_current, replaces_file_id
         FROM uploaded_file
        WHERE request_id = ? AND purpose = 'PAYMENT_EVIDENCE'
        ORDER BY version_no ASC`,
      [lostIdRequestId]
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].is_current).toBe(0);
    expect(rows[1].is_current).toBe(1);
    expect(Number(rows[1].version_no)).toBe(2);
    expect(Number(rows[1].replaces_file_id)).toBe(Number(rows[0].file_id));
  });

  it('seeds the demo Lost-ID student avatar properly without silently failing on saveUploadedFile', async () => {
    const [[row]] = await pool.query(
      "SELECT photo_file_id FROM user_account WHERE university_email = 'natnael.girma@aau.edu.et' LIMIT 1"
    );
    expect(row?.photo_file_id).toBeTruthy();
  });
});
