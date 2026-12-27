import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { validateUploadedFile } from '../../src/middleware/upload.js';
import { computeSha256, sanitizeFilename } from '../../src/services/fileStorage.js';
import { buildNextStepText } from '../../src/engine/nextStep.js';
import { filterEditableResubmitFields } from '../../src/modules/requests/service.js';
import { submitRequestSchema } from '../../src/modules/requests/schemas.js';
import { createApp } from '../../src/app.js';

describe('Phase 05: file upload validation, nextStep, DC-31 selective unlock, and student RBAC', () => {
  it('validates upload MIME type (415) and size limit (413) from settings (BR-025, FR-099)', () => {
    const allowedMime = ['image/jpeg', 'image/png', 'application/pdf'];
    expect(() =>
      validateUploadedFile(
        { mimetype: 'application/x-msdownload', size: 1024 },
        { allowedMime, maxMb: 5 }
      )
    ).toThrowError(/Unsupported file type/i);

    expect(() =>
      validateUploadedFile(
        { mimetype: 'application/pdf', size: 6 * 1024 * 1024 },
        { allowedMime, maxMb: 5 }
      )
    ).toThrowError(/maximum allowed size/i);

    expect(() =>
      validateUploadedFile(
        {
          mimetype: 'application/pdf',
          size: 1024 * 500,
          buffer: Buffer.from('%PDF-1.4\n%valid-pdf-header\n'),
        },
        { allowedMime, maxMb: 5 }
      )
    ).not.toThrow();

    expect(computeSha256(Buffer.from('aau-test'))).toHaveLength(64);
    expect(sanitizeFilename('../../evil name?.pdf')).toBe('evil_name_.pdf');
  });

  it('builds plain-language nextStep text from stage hint and request status', () => {
    expect(buildNextStepText({ status: 'DRAFT' }, [])).toMatch(/submit/i);
    expect(
      buildNextStepText({ status: 'IN_REVIEW' }, [
        { task_status: 'PENDING', student_hint_en: 'Library is checking borrowed books.' },
      ])
    ).toBe('Library is checking borrowed books.');
    expect(
      buildNextStepText({ status: 'RETURNED' }, [
        { task_status: 'RETURNED', office_title: 'Department Office' },
      ])
    ).toMatch(/Department Office/);
    expect(buildNextStepText({ status: 'COMPLETED' }, [])).toMatch(/Completion Record PDF/);
  });

  it('DC-31: filters resubmit field updates to only flagged correctable_items', () => {
    const filtered = filterEditableResubmitFields(
      { last_class_date: '2026-12-05', withdrawal_reason: 'TAMPERED' },
      [{ field_keys: ['last_class_date'] }]
    );
    expect(filtered).toEqual({ last_class_date: '2026-12-05' });
  });

  it('requires declarationAccepted = true on submit (BR-023)', () => {
    expect(submitRequestSchema.safeParse({ declarationAccepted: false }).success).toBe(false);
    expect(submitRequestSchema.safeParse({ declarationAccepted: true }).success).toBe(true);
  });

  it('blocks non-student roles from /student/dashboard and /requests', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const adminSession = (req, _res, next) => {
      req.auth = { userId: 10, roleCodes: [ROLE_CODE.COLLEGE_ADMIN], assignments: [] };
      next();
    };
    const app = createApp(env, { sessionMiddleware: adminSession });

    const r1 = await request(app).get('/api/v1/student/dashboard');
    expect(r1.status).toBe(403);
    const r2 = await request(app).get('/api/v1/requests');
    expect(r2.status).toBe(403);
  });
});
