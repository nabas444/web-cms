import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';

describe('N4: malformed JSON in multipart mapping field on /admin/users/import/validate', () => {
  it('returns 422 VALIDATION_FAILED instead of 500 INTERNAL_ERROR when mapping is invalid JSON', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const sysAdminSession = (req, _res, next) => {
      req.auth = {
        userId: 1,
        primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
        actingRoleCode: ROLE_CODE.SYSTEM_ADMIN,
        roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
        assignments: [],
      };
      next();
    };
    const app = createApp(env, { sessionMiddleware: sysAdminSession });

    const res = await request(app)
      .post('/api/v1/admin/users/import/validate')
      .set('X-Requested-With', 'aau-clearance')
      .field('mapping', '{not-valid-json')
      .attach('file', Buffer.from('email,full_name\nuser@aau.edu.et,User\n'), 'users.csv');

    expect(res.status).toBe(422);
    expect(res.body?.error?.code).toBe('VALIDATION_FAILED');
  });
});
