import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';

function makeAuth(roleCode, { userId = 10, collegeId = 1, officeId = null } = {}) {
  return {
    userId,
    primaryRoleCode: roleCode,
    roleCodes: [roleCode],
    primaryAssignment: { role_code: roleCode, college_id: collegeId, office_id: officeId },
    assignments: [{ role_code: roleCode, college_id: collegeId, office_id: officeId }],
    user: { user_id: userId, status: 'ACTIVE', full_name: 'Test User', university_email: 'user@aau.edu.et' },
    student: roleCode === 'ROLE_STUDENT' ? { student_number: 'UGR/0074/16', college_id: collegeId, program_id: 1 } : null,
  };
}

function appForRole(roleCode, opts = {}) {
  const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true', EMAIL_MODE: 'console' });
  const auth = makeAuth(roleCode, opts);
  return createApp(env, {
    sessionMiddleware: (req, _res, next) => {
      req.auth = auth;
      next();
    },
  });
}

describe('Fix 9.1: Global Audit Log restricted to System Admin only across every role & route', () => {
  const nonAdminRoles = [
    ['Student', 'ROLE_STUDENT', { userId: 11, collegeId: 1 }],
    ['Office Officer (Campus Police)', 'ROLE_CAMPUS_POLICE_OFFICER', { userId: 12, collegeId: 1, officeId: 5 }],
    ['Registrar Officer', 'ROLE_REGISTRAR_OFFICER', { userId: 13, collegeId: 1, officeId: 6 }],
    ['College Admin', 'ROLE_COLLEGE_ADMIN', { userId: 14, collegeId: 1 }],
  ];

  for (const [label, roleCode, opts] of nonAdminRoles) {
    it(`${label} is denied (403) on GET /api/v1/admin/audit, /admin/audit/export, and /college/audit`, async () => {
      const app = appForRole(roleCode, opts);

      const globalAudit = await request(app).get('/api/v1/admin/audit');
      expect(globalAudit.status).toBe(403);

      const globalExport = await request(app).get('/api/v1/admin/audit/export');
      expect(globalExport.status).toBe(403);

      const collegeAudit = await request(app).get('/api/v1/college/audit');
      expect(collegeAudit.status).toBe(403);
      expect(collegeAudit.body.error.message).toMatch(/restricted to System Administrators/i);
    });
  }

  it('GET /api/v1/college/audit returns 403 even for System Admin (global audit lives at /api/v1/admin/audit)', async () => {
    const app = appForRole('ROLE_SYSTEM_ADMIN', { userId: 1, collegeId: null });
    const res = await request(app).get('/api/v1/college/audit');
    expect(res.status).toBe(403);
  });
});
