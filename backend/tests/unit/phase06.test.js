import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import {
  buildCompletionPdfBuffer,
  persistCompletionPdf,
  verifyStoredPdfHash,
} from '../../src/services/pdfService.js';
import { filterVisibleFields } from '../../src/modules/office/service.js';
import { returnTaskSchema } from '../../src/modules/office/schemas.js';
import { createApp } from '../../src/app.js';

describe('Phase 06: PDF/QR integrity, data minimisation, return validation, and RBAC', () => {
  it('generates a valid PDF with QR code and detects disk tampering via SHA-256 (BR-060, BR-063)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aau-pdf-test-'));
    try {
      const { buffer, pdfHash } = await buildCompletionPdfBuffer({
        snapshot: {
          referenceNo: 'AAU-2027-000101',
          formName: 'Undergraduate Clearance',
          formNoLabel: 'CWR/14/07 (to confirm)',
          studentName: 'Abebe Bekele',
          completedAt: '2027-01-07T10:00:00.000Z',
          approvals: [
            {
              sequenceNo: 1,
              officeTitle: 'Department Office',
              approverName: 'Dr. Dawit Tesfaye',
              decidedAt: '2027-01-07T09:00:00.000Z',
            },
            {
              sequenceNo: 4,
              officeTitle: 'Registrar Office',
              approverName: 'W/ro Tigist Alemu',
              decidedAt: '2027-01-07T10:00:00.000Z',
            },
          ],
        },
        verifyUrl: 'http://localhost:5173/verify/test-token-123',
      });

      expect(buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
      expect(pdfHash).toMatch(/^[a-f0-9]{64}$/);

      const relPath = await persistCompletionPdf(
        { requestId: 101, buffer },
        { env: { STORAGE_DIR: tmpDir } }
      );

      const ok = await verifyStoredPdfHash(relPath, pdfHash, { env: { STORAGE_DIR: tmpDir } });
      expect(ok.integrity).toBe('HASH_OK');

      // Tamper 1 byte on disk and verify HASH_MISMATCH
      const absPath = path.resolve(tmpDir, relPath);
      await fs.appendFile(absPath, Buffer.from('\n%tampered'));
      const tampered = await verifyStoredPdfHash(relPath, pdfHash, { env: { STORAGE_DIR: tmpDir } });
      expect(tampered.integrity).toBe('HASH_MISMATCH');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces stage field data minimisation (FR-029, BR-069)', () => {
    const full = {
      student_name: 'Abebe Bekele',
      student_number: 'UGR/1001/15',
      library_card_no: 'LIB-442',
      personal_note: 'Private medical detail',
    };
    expect(filterVisibleFields(full, ['student_name', 'library_card_no'])).toEqual({
      student_name: 'Abebe Bekele',
      library_card_no: 'LIB-442',
    });
    expect(filterVisibleFields(full, 'ALL')).toEqual(full);
  });

  it('requires non-empty reason and at least one correctItemId on return (BR-071, DC-31)', () => {
    expect(returnTaskSchema.safeParse({ reason: '   ', correctItemIds: [1] }).success).toBe(false);
    expect(
      returnTaskSchema.safeParse({ reason: 'Missing receipt upload', correctItemIds: [] }).success
    ).toBe(false);
    expect(
      returnTaskSchema.safeParse({ reason: 'Missing receipt upload', correctItemIds: [3] }).success
    ).toBe(true);
  });

  it('blocks supervisors and students from /office/tasks/:id/approve and /return (BR-007, FR-017)', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });

    for (const roleCode of [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN, ROLE_CODE.STUDENT]) {
      const fakeSession = (req, _res, next) => {
        req.auth = { userId: 99, roleCodes: [roleCode], assignments: [] };
        next();
      };
      const app = createApp(env, { sessionMiddleware: fakeSession });

      const approveRes = await request(app)
        .post('/api/v1/office/tasks/1/approve')
        .set('X-Requested-With', 'aau-clearance')
        .send({});
      expect(approveRes.status).toBe(403);

      const returnRes = await request(app)
        .post('/api/v1/office/tasks/1/return')
        .set('X-Requested-With', 'aau-clearance')
        .send({ reason: 'Not allowed', correctItemIds: [1] });
      expect(returnRes.status).toBe(403);
    }
  });

  it('restricts GET /office/records to ROLE_REGISTRAR_OFFICER and allows authenticated students on POST /me/photo', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });

    const deptSession = (req, _res, next) => {
      req.auth = { userId: 20, roleCodes: [ROLE_CODE.DEPARTMENT_OFFICER], assignments: [] };
      next();
    };
    const deptApp = createApp(env, { sessionMiddleware: deptSession });
    const recRes = await request(deptApp).get('/api/v1/office/records');
    expect(recRes.status).toBe(403);

    const studentSession = (req, _res, next) => {
      req.auth = { userId: 30, roleCodes: [ROLE_CODE.STUDENT], assignments: [] };
      next();
    };
    const studentApp = createApp(env, { sessionMiddleware: studentSession });
    const photoRes = await request(studentApp)
      .post('/api/v1/me/photo')
      .set('X-Requested-With', 'aau-clearance');
    expect(photoRes.status).toBe(422);
  });
});
