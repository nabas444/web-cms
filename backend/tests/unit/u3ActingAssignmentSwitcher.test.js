import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { signSessionToken } from '../../src/services/sessionService.js';
import { createSessionMiddleware } from '../../src/middleware/session.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

vi.mock('../../src/services/userSessionService.js', () => ({
  extractLocationHint: () => null,
  validateAndSlideUserSession: vi.fn().mockResolvedValue({
    sessionId: 99,
    shouldSetCookie: false,
  }),
}));

describe('U3 — X-Acting-Assignment active-office switcher', () => {
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });

  const multiOfficeRecord = {
    user: {
      user_id: 77,
      university_email: 'officer.dual@aau.edu.et',
      full_name: 'Dual Office Officer',
      status: 'ACTIVE',
      language: 'en',
      photo_file_id: null,
      sessions_revoked_before: null,
    },
    assignments: [
      {
        assignment_id: 501,
        role_code: ROLE_CODE.CAMPUS_POLICE_OFFICER,
        default_title: 'Campus Police Officer',
        scope_type: 'OFFICE',
        college_id: 1,
        college_code: 'CNCS',
        college_name: 'College of Natural and Computational Sciences',
        college_campus: '4 Kilo',
        office_id: 10,
        office_title: 'CNCS Campus Police',
        office_type_code: 'CAMPUS_POLICE',
        office_scope_type: 'COLLEGE',
        office_status: 'ACTIVE',
        valid_from: '2026-01-01',
        valid_until: null,
        status: 'ACTIVE',
      },
      {
        assignment_id: 502,
        role_code: ROLE_CODE.LIBRARY_OFFICER,
        default_title: 'Library Officer',
        scope_type: 'OFFICE',
        college_id: 1,
        college_code: 'CNCS',
        college_name: 'College of Natural and Computational Sciences',
        college_campus: '4 Kilo',
        office_id: 11,
        office_title: 'CNCS Library',
        office_type_code: 'LIBRARY',
        office_scope_type: 'COLLEGE',
        office_status: 'ACTIVE',
        valid_from: '2026-01-01',
        valid_until: null,
        status: 'ACTIVE',
      },
    ],
    student: null,
    unreadNotifications: 0,
  };

  function makeTestApp() {
    const app = express();
    app.use(cookieParser());
    const sessionMw = createSessionMiddleware({
      env,
      loadSessionById: async () => multiOfficeRecord,
      resolvePermissions: async (roleCode) =>
        roleCode === ROLE_CODE.LIBRARY_OFFICER
          ? ['VIEW_TASK_QUEUE', 'APPROVE_RETURN_TASK']
          : ['VIEW_TASK_QUEUE', 'APPROVE_RETURN_TASK', 'VERIFY_PAYMENT_1'],
    });
    app.get('/api/v1/office/context', sessionMw, (req, res) => {
      res.json({
        actingAssignmentId: req.auth.actingAssignmentId,
        officeId: req.auth.primaryAssignment?.office_id,
        actingRoleCode: req.auth.actingRoleCode,
        effectivePermissions: req.auth.effectivePermissions,
      });
    });
    app.get('/api/v1/auth/me', sessionMw, (req, res) => {
      res.json({
        actingAssignmentId: req.auth.actingAssignmentId,
        officeId: req.auth.primaryAssignment?.office_id,
        actingRoleCode: req.auth.actingRoleCode,
      });
    });
    app.use(errorHandler);
    return app;
  }

  it('switches acting office, role, and permissions to the second active office via X-Acting-Assignment', async () => {
    const app = makeTestApp();
    const { token } = signSessionToken(
      { userId: 77, roleCode: ROLE_CODE.CAMPUS_POLICE_OFFICER },
      { env }
    );

    const res1 = await request(app)
      .get('/api/v1/office/context')
      .set('Cookie', `${env.SESSION_COOKIE_NAME}=${token}`)
      .set('X-Acting-Assignment', '501');
    expect(res1.status).toBe(200);
    expect(res1.body.officeId).toBe(10);
    expect(res1.body.actingRoleCode).toBe(ROLE_CODE.CAMPUS_POLICE_OFFICER);
    expect(res1.body.effectivePermissions).toContain('VERIFY_PAYMENT_1');

    const res2 = await request(app)
      .get('/api/v1/office/context')
      .set('Cookie', `${env.SESSION_COOKIE_NAME}=${token}`)
      .set('X-Acting-Assignment', '502');
    expect(res2.status).toBe(200);
    expect(res2.body.actingAssignmentId).toBe(502);
    expect(res2.body.officeId).toBe(11);
    expect(res2.body.actingRoleCode).toBe(ROLE_CODE.LIBRARY_OFFICER);
    // Must NOT union permissions from assignment 501
    expect(res2.body.effectivePermissions).not.toContain('VERIFY_PAYMENT_1');
  });

  it('rejects a forged or non-owned X-Acting-Assignment ID with 403 on scoped routes, while recovering on /auth/me', async () => {
    const app = makeTestApp();
    const { token } = signSessionToken(
      { userId: 77, roleCode: ROLE_CODE.CAMPUS_POLICE_OFFICER },
      { env }
    );

    const forged = await request(app)
      .get('/api/v1/office/context')
      .set('Cookie', `${env.SESSION_COOKIE_NAME}=${token}`)
      .set('X-Acting-Assignment', '99999');
    expect(forged.status).toBe(403);

    const meFallback = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${env.SESSION_COOKIE_NAME}=${token}`)
      .set('X-Acting-Assignment', '99999');
    expect(meFallback.status).toBe(200);
    expect(meFallback.body.actingAssignmentId).toBe(502);
    expect(meFallback.body.officeId).toBe(11);
  });
});
