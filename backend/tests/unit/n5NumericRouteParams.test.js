import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';

function makeAppFor(roleCode, extra = {}) {
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
  const sessionMiddleware = (req, _res, next) => {
    req.auth = {
      userId: 1,
      primaryRoleCode: roleCode,
      actingRoleCode: roleCode,
      roleCodes: [roleCode],
      primaryAssignment: { college_id: 1, office_id: 1, role_code: roleCode },
      assignments: [],
      ...extra,
    };
    next();
  };
  return createApp(env, { sessionMiddleware });
}

describe('N5: non-numeric route ID params are rejected with 404 before reaching MySQL', () => {
  it('returns 404 NOT_FOUND for non-numeric IDs across admin, college, office, student, lookups, and AI routes', async () => {
    const adminApp = makeAppFor(ROLE_CODE.SYSTEM_ADMIN);
    for (const url of [
      '/api/v1/admin/users/not-a-number',
      '/api/v1/admin/colleges/abc',
      '/api/v1/admin/proposals/0',
      '/api/v1/admin/audit/-5',
      '/api/v1/admin/knowledge-documents/xyz',
      '/api/v1/lookups/programs/abc/offerings',
    ]) {
      const res = await request(adminApp).get(url);
      expect(res.status, `Expected 404 for ${url}`).toBe(404);
      expect(res.body?.error?.code).toBe('NOT_FOUND');
    }

    const collegeApp = makeAppFor(ROLE_CODE.COLLEGE_ADMIN);
    for (const url of ['/api/v1/college/requests/abc', '/api/v1/college/records/not-an-id']) {
      const res = await request(collegeApp).get(url);
      expect(res.status, `Expected 404 for ${url}`).toBe(404);
    }

    const officeApp = makeAppFor(ROLE_CODE.DEPARTMENT_OFFICER);
    for (const url of ['/api/v1/office/tasks/abc', '/api/v1/lookups/return-options?taskId=abc']) {
      const res = await request(officeApp).get(url);
      expect(res.status, `Expected 404 for ${url}`).toBe(404);
    }

    const studentApp = makeAppFor(ROLE_CODE.STUDENT, { student: { college_id: 1 } });
    for (const url of [
      '/api/v1/requests/abc',
      '/api/v1/ai/conversations/abc/messages',
      '/api/v1/files/abc',
    ]) {
      const res = await request(studentApp).get(url);
      expect(res.status, `Expected 404 for ${url}`).toBe(404);
    }
  });
});
