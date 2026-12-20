import { describe, expect, it } from 'vitest';
import { validateResolvedRoleIntegrity } from '../../src/services/sessionService.js';
import { ERROR_CODES } from '../../src/utils/errors.js';

describe('Fix 7: validateResolvedRoleIntegrity', () => {
  it('allows valid Student, Officer, College Admin, and System Admin records', () => {
    expect(
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_STUDENT', college_id: 1 }],
        student: { student_number: 'UGR/0074/16', college_id: 1, program_id: 10 },
      }).role_code
    ).toBe('ROLE_STUDENT');

    expect(
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_CAMPUS_POLICE_OFFICER', college_id: 1, office_id: 5, office_status: 'ACTIVE' }],
        student: null,
      }).role_code
    ).toBe('ROLE_CAMPUS_POLICE_OFFICER');

    expect(
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_COLLEGE_ADMIN', college_id: 1 }],
        student: null,
      }).role_code
    ).toBe('ROLE_COLLEGE_ADMIN');

    expect(
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_SYSTEM_ADMIN' }],
        student: null,
      }).role_code
    ).toBe('ROLE_SYSTEM_ADMIN');
  });

  it('denies unrecognised role codes with ROLE_INVALID', () => {
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_UNKNOWN_GHOST' }],
        student: null,
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INVALID }));
  });

  it('denies simultaneous Student and staff roles with ROLE_CONFLICT', () => {
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [
          { role_code: 'ROLE_STUDENT', college_id: 1 },
          { role_code: 'ROLE_DEPARTMENT_OFFICER', college_id: 1, office_id: 3, office_status: 'ACTIVE' },
        ],
        student: { student_number: 'UGR/0074/16', college_id: 1, program_id: 10 },
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_CONFLICT }));
  });

  it('denies incomplete Student, College Admin, and Officer records with ROLE_INCOMPLETE', () => {
    // Student missing student_profile
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_STUDENT', college_id: 1 }],
        student: null,
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INCOMPLETE }));

    // Student missing program_id
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_STUDENT', college_id: 1 }],
        student: { student_number: 'UGR/0074/16', college_id: 1, program_id: null },
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INCOMPLETE }));

    // College Admin missing college_id
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_COLLEGE_ADMIN', college_id: null }],
        student: null,
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INCOMPLETE }));

    // Officer missing office_id or linked to INACTIVE office
    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_DEPARTMENT_OFFICER', college_id: 1, office_id: null }],
        student: null,
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INCOMPLETE }));

    expect(() =>
      validateResolvedRoleIntegrity({
        assignments: [{ role_code: 'ROLE_DEPARTMENT_OFFICER', college_id: 1, office_id: 3, office_status: 'INACTIVE' }],
        student: null,
      })
    ).toThrowError(expect.objectContaining({ status: 403, code: ERROR_CODES.ROLE_INCOMPLETE }));
  });
});
