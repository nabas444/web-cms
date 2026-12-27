import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import {
  assertAauStaffEmail,
  assertNoAdminRegistrarConflict,
} from '../../src/modules/college/service.js';
import { createApp } from '../../src/app.js';

describe('Phase 09: College Admin email rules, FR-042 separation, and RBAC isolation', () => {
  it('enforces @aau.edu.et email domain and refuses combining College Admin + Registrar (FR-042)', () => {
    expect(assertAauStaffEmail('Officer.Test@aau.edu.et')).toBe('officer.test@aau.edu.et');
    expect(() => assertAauStaffEmail('outsider@gmail.com')).toThrowError(/aau\.edu\.et/i);

    expect(() =>
      assertNoAdminRegistrarConflict([ROLE_CODE.COLLEGE_ADMIN], ROLE_CODE.REGISTRAR_OFFICER)
    ).toThrowError(/cannot be combined/i);
    expect(() =>
      assertNoAdminRegistrarConflict([ROLE_CODE.REGISTRAR_OFFICER], ROLE_CODE.COLLEGE_ADMIN)
    ).toThrowError(/cannot be combined/i);
    expect(() =>
      assertNoAdminRegistrarConflict([ROLE_CODE.DEPARTMENT_OFFICER], ROLE_CODE.LIBRARY_OFFICER)
    ).not.toThrow();
  });

  it('blocks non-College-Admin roles from /college/* and keeps College Admin blocked from /office/tasks/*/approve', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });

    const officerSession = (req, _res, next) => {
      req.auth = { userId: 21, roleCodes: [ROLE_CODE.REGISTRAR_OFFICER], assignments: [] };
      next();
    };
    const officerApp = createApp(env, { sessionMiddleware: officerSession });
    expect((await request(officerApp).get('/api/v1/college/dashboard')).status).toBe(403);
    expect((await request(officerApp).get('/api/v1/manage/announcements')).status).toBe(403);

    const collegeAdminSession = (req, _res, next) => {
      req.auth = { userId: 22, roleCodes: [ROLE_CODE.COLLEGE_ADMIN], assignments: [] };
      next();
    };
    const adminApp = createApp(env, { sessionMiddleware: collegeAdminSession });
    const approveRes = await request(adminApp)
      .post('/api/v1/office/tasks/1/approve')
      .set('X-Requested-With', 'aau-clearance')
      .send({});
    expect(approveRes.status).toBe(403);
  });
});
