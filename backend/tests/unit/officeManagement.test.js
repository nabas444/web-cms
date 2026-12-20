import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ROLE_CODE } from '../../src/config/constants.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { validateMappedUserRows } from '../../src/modules/admin/userImportService.js';

describe('Office Management & Bulk Officer Import unit guards', () => {
  it('Bulk import rejects unknown or other-college offices and never auto-creates offices', () => {
    const lookups = {
      colleges: [
        { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences' },
        { collegeId: 2, code: 'CSS', name: 'College of Social Sciences' },
      ],
      programs: [],
      offices: [
        {
          officeId: 10,
          collegeId: 1,
          scopeType: 'COLLEGE',
          title: 'Campus Police Office',
          defaultRoleId: 8,
        },
        {
          officeId: 20,
          collegeId: 2,
          scopeType: 'COLLEGE',
          title: 'CSS Registrar Office',
          defaultRoleId: 12,
        },
        {
          officeId: 30,
          collegeId: 1,
          scopeType: 'COLLEGE',
          title: 'Registrar Office',
          defaultRoleId: 12,
        },
        {
          officeId: 31,
          collegeId: 2,
          scopeType: 'COLLEGE',
          title: 'Registrar Office',
          defaultRoleId: 12,
        },
      ],
    };

    const mapping = {
      role: 'role',
      fullName: 'full_name',
      email: 'email',
      collegeCode: 'college_code',
      officeTitle: 'office_title',
    };

    const res = validateMappedUserRows({
      rawRows: [
        // Valid: CNCS officer assigned to CNCS Campus Police Office
        {
          role: 'OFFICER',
          full_name: 'Nolawi Officer',
          email: 'nolawi.ugr-2438-16@aau.edu.et',
          college_code: 'CNCS',
          office_title: 'Campus Police Office',
        },
        // Invalid: CNCS college_code with CSS-only office -> MUST FAIL (no ANY fallback)
        {
          role: 'OFFICER',
          full_name: 'Ruhama Officer',
          email: 'ruhama.ugr-0617-16@aau.edu.et',
          college_code: 'CNCS',
          office_title: 'CSS Registrar Office',
        },
        // Invalid: unknown office title -> MUST FAIL
        {
          role: 'OFFICER',
          full_name: 'Tebibu Officer',
          email: 'tebibu.ugr-6649-16@aau.edu.et',
          college_code: 'CNCS',
          office_title: 'Nonexistent Office',
        },
        // Invalid: ambiguous title with no college_code -> MUST FAIL
        {
          role: 'OFFICER',
          full_name: 'Ambiguous Officer',
          email: 'robel.ugr-4552-16@aau.edu.et',
          college_code: '',
          office_title: 'Registrar Office',
        },
      ],
      mapping,
      lookups,
    });

    expect(res.rows[0].state).toBe('VALID');
    expect(res.rows[0].normalized.officeId).toBe(10);

    expect(res.rows[1].state).toBe('ERROR');
    expect(res.rows[1].errors[0]).toMatch(/does not belong to college CNCS/i);

    expect(res.rows[2].state).toBe('ERROR');
    expect(res.rows[2].errors[0]).toMatch(/Unknown active office/i);

    expect(res.rows[3].state).toBe('ERROR');
    expect(res.rows[3].errors[0]).toMatch(/exists in multiple colleges/i);
  });

  it('Blocks College Admin from creating user accounts, importing users, calling /admin/offices, or deactivating without reason', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false', EMAIL_MODE: 'console' });
    const caSession = (req, _res, next) => {
      req.auth = {
        userId: 2,
        primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
        roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
        primaryAssignment: { college_id: 1 },
        assignments: [{ college_id: 1 }],
      };
      next();
    };
    const app = createApp(env, { sessionMiddleware: caSession });

    // College Admin trying legacy POST /college/staff to create an officer account -> 403
    const createAccount = await request(app)
      .post('/api/v1/college/staff')
      .set('X-Requested-With', 'aau-clearance')
      .send({
        email: 'nolawi.ugr-2438-16@aau.edu.et',
        fullName: 'Nolawi',
        officeId: 10,
      });
    expect(createAccount.status).toBe(403);

    // College Admin trying to deactivate an office without a reason -> 422
    const noReason = await request(app)
      .post('/api/v1/college/offices/10/deactivate')
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: '' });
    expect(noReason.status).toBe(422);

    // College Admin trying /admin/offices or /admin/users/import -> 403
    expect((await request(app).get('/api/v1/admin/offices')).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/users/import/inspect')
          .set('X-Requested-With', 'aau-clearance')
      ).status
    ).toBe(403);
  });
});
