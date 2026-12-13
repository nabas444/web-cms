import ExcelJS from 'exceljs';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createApp } from '../../src/app.js';
import { createSessionMiddleware } from '../../src/middleware/session.js';
import { signSessionToken } from '../../src/services/sessionService.js';
import {
  assertNotLastActiveSystemAdmin,
  assertNotSelfTarget,
} from '../../src/modules/admin/usersService.js';
import {
  assertValidImportUpload,
  autoMapColumns,
  parseImportRows,
  validateMappedUserRows,
} from '../../src/modules/admin/userImportService.js';

const LOOKUPS = {
  colleges: [
    { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo' },
    { collegeId: 2, code: 'CSS', name: 'College of Social Sciences', campus: '6 Kilo' },
  ],
  programs: [
    { programId: 10, collegeId: 1, departmentId: 100, name: 'Information Science', level: 'UNDERGRADUATE', modality: 'REGULAR' },
    { programId: 20, collegeId: 2, departmentId: 200, name: 'Sociology', level: 'UNDERGRADUATE', modality: 'REGULAR' },
  ],
  offices: [
    { officeId: 50, collegeId: 1, scopeType: 'COLLEGE', title: 'College Library Office', defaultRoleId: 5 },
  ],
};

describe('System Admin User Management & Bulk Import (Part A)', () => {
  it('enforces strict .csv/.xlsx file allowlist and rejects .xlsm and oversized files', () => {
    expect(() =>
      assertValidImportUpload({ originalname: 'macro.xlsm', size: 1024 })
    ).toThrowError(/Only \.csv and \.xlsx/i);

    expect(() =>
      assertValidImportUpload({ originalname: 'users.pdf', size: 1024 })
    ).toThrowError(/Only \.csv and \.xlsx/i);

    expect(() =>
      assertValidImportUpload({ originalname: 'huge.csv', size: 6 * 1024 * 1024 })
    ).toThrowError(/maximum allowed size/i);

    expect(assertValidImportUpload({ originalname: 'users.csv', size: 500 })).toBe('.csv');
    expect(assertValidImportUpload({ originalname: 'users.xlsx', size: 500 })).toBe('.xlsx');
  });

  it('parses real .xlsx spreadsheets using exceljs and auto-maps headers', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Users');
    sheet.addRow(['role', 'full_name', 'email', 'student_id', 'college_code', 'program']);
    sheet.addRow(['STUDENT', 'Eleni Tadesse', 'eleni.tadesse@aau.edu.et', 'UGR/8811/16', 'CNCS', 'Information Science']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await parseImportRows('users.xlsx', buf);
    expect(parsed.fileType).toBe('XLSX');
    expect(parsed.rawRows).toHaveLength(1);
    expect(parsed.rawRows[0].email).toBe('eleni.tadesse@aau.edu.et');

    const map = autoMapColumns(parsed.headers);
    expect(map.fullName).toBe('full_name');
    expect(map.studentNumber).toBe('student_id');
    expect(map.collegeCode).toBe('college_code');
  });

  it('flags missing fields, bad email, unknown college, duplicates in file, existing users, self-protection, and System Admin confirmation', () => {
    const rawRows = [
      // Row 2: valid new student
      { role: 'STUDENT', full_name: 'Valid Student', email: 'valid.one@aau.edu.et', student_id: 'UGR/9901/16', college_code: 'CNCS', program: 'Information Science' },
      // Row 3: bad email domain
      { role: 'STUDENT', full_name: 'Bad Email', email: 'outside@gmail.com', student_id: 'UGR/9902/16', college_code: 'CNCS', program: 'Information Science' },
      // Row 4: missing name
      { role: 'STUDENT', full_name: '', email: 'noname@aau.edu.et', student_id: 'UGR/9903/16', college_code: 'CNCS', program: 'Information Science' },
      // Row 5: unknown college
      { role: 'STUDENT', full_name: 'Unknown Col', email: 'unkcol@aau.edu.et', student_id: 'UGR/9904/16', college_code: 'NOPE', program: 'Information Science' },
      // Row 6: duplicate email in file
      { role: 'STUDENT', full_name: 'Dup Email', email: 'valid.one@aau.edu.et', student_id: 'UGR/9905/16', college_code: 'CNCS', program: 'Information Science' },
      // Row 7: already existing student (WARNING, not blocking)
      { role: 'STUDENT', full_name: 'Existing Student', email: 'abebe.bekele@aau.edu.et', student_id: 'UGR/1234/14', college_code: 'CNCS', program: 'Information Science' },
      // Row 8: self-suspend attempt via import -> ERROR
      { role: 'SYSTEM_ADMIN', full_name: 'Self Admin', email: 'admin@aau.edu.et', status: 'SUSPENDED' },
      // Row 9: new System Admin -> WARNING + requiresSystemAdminConfirm
      { role: 'SYSTEM_ADMIN', full_name: 'New SysAdmin', email: 'new.sysadmin@aau.edu.et' },
    ];

    const mapping = autoMapColumns(['role', 'full_name', 'email', 'student_id', 'college_code', 'program', 'status']);
    const res = validateMappedUserRows({
      rawRows,
      mapping,
      actorId: 1,
      lookups: LOOKUPS,
      existingByEmail: new Map([
        ['abebe.bekele@aau.edu.et', { userId: 10, status: 'ACTIVE', roleGroup: 'STUDENT' }],
        ['admin@aau.edu.et', { userId: 1, status: 'ACTIVE', roleGroup: 'SYSTEM_ADMIN' }],
      ]),
      existingStudentNumbers: new Map([['UGR/1234/14', 'abebe.bekele@aau.edu.et']]),
      activeSystemAdminIds: new Set([1]),
    });

    expect(res.summary.totalRows).toBe(8);
    expect(res.summary.errorCount).toBe(5); // rows 3, 4, 5, 6, 8
    expect(res.summary.validCount).toBe(3); // rows 2, 7, 9
    expect(res.summary.warningCount).toBe(2); // rows 7, 9
    expect(res.requiresSystemAdminConfirm).toBe(true);

    expect(res.rows[0].state).toBe('VALID');
    expect(res.rows[1].errors[0]).toMatch(/@aau\.edu\.et/i);
    expect(res.rows[2].errors[0]).toMatch(/Full name is required/i);
    expect(res.rows[3].errors[0]).toMatch(/Unknown college/i);
    expect(res.rows[4].errors[0]).toMatch(/Duplicate email/i);
    expect(res.rows[5].state).toBe('WARNING');
    expect(res.rows[6].state).toBe('ERROR');
    expect(res.rows[6].errors.join(' ')).toMatch(/Self-protection/i);
    expect(res.rows[7].touchesSystemAdmin).toBe(true);
  });

  it('blocks self-action and last-active-System-Admin removal', async () => {
    expect(() => assertNotSelfTarget(1, 1, 'suspend')).toThrowError(/cannot suspend your own account/i);
    expect(() => assertNotSelfTarget(1, 2, 'suspend')).not.toThrow();

    const mockConnSingleAdmin = {
      query: vi.fn().mockResolvedValue([[{ user_id: 1 }]]),
    };
    await expect(assertNotLastActiveSystemAdmin(mockConnSingleAdmin, [1])).rejects.toThrowError(
      /last active System Administrator/i
    );

    const mockConnTwoAdmins = {
      query: vi.fn().mockResolvedValue([[{ user_id: 1 }, { user_id: 2 }]]),
    };
    await expect(assertNotLastActiveSystemAdmin(mockConnTwoAdmins, [2])).resolves.toBeUndefined();
    await expect(assertNotLastActiveSystemAdmin(mockConnTwoAdmins, [1, 2])).rejects.toThrowError(
      /last active System Administrator/i
    );
  });

  it('rejects existing session immediately when user status is SUSPENDED', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const { token } = signSessionToken({ userId: 9, roleCode: ROLE_CODE.STUDENT }, { env });
    const mw = createSessionMiddleware({
      env,
      loadSessionById: vi.fn().mockResolvedValue({
        user: { user_id: 9, status: 'SUSPENDED', university_email: 'stu@aau.edu.et' },
        assignments: [{ role_code: ROLE_CODE.STUDENT, status: 'ACTIVE' }],
        student: null,
        unreadNotifications: 0,
      }),
    });

    const req = { cookies: { [env.SESSION_COOKIE_NAME]: token } };
    const clearCookie = vi.fn();
    const res = { clearCookie, cookie: vi.fn() };
    const next = vi.fn();

    await mw(req, res, next);
    expect(clearCookie).toHaveBeenCalledWith(env.SESSION_COOKIE_NAME, { path: '/' });
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(403);
    expect(err.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('rejects College Admin calling any /api/v1/admin/users/* endpoint with 403', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const collegeSession = (req, _res, next) => {
      req.auth = {
        userId: 2,
        primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
        roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
        primaryAssignment: { college_id: 1 },
        assignments: [],
      };
      next();
    };
    const app = createApp(env, { sessionMiddleware: collegeSession });

    expect((await request(app).get('/api/v1/admin/users')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/users/lookups')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/users/export')).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/users/5')).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users').send({})).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users/bulk').send({})).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users/5/status').send({})).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/users/import/validate')).status).toBe(403);
  });
});
