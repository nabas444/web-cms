import { describe, it, expect } from 'vitest';
import { resolveStageOffice } from '../../src/engine/routeResolver.js';

describe('routeResolver — university-wide fallback and missing office detection', () => {
  const stage = {
    stage_id: 3,
    sequence_no: 3,
    office_type_id: 4,
    office_type_code: 'LIBRARY',
    is_department_scoped: 0,
  };
  const student = {
    college: { collegeId: 1, campus: 'Arat Kilo' },
    departmentId: 10,
  };

  it('falls back to an active university-wide (CROSS_COLLEGE) office when no college office exists', () => {
    const offices = [
      {
        office_id: 99,
        college_id: null,
        office_type_id: 4,
        department_id: null,
        scope_type: 'CROSS_COLLEGE',
        status: 'ACTIVE',
        title_en: 'Main Kennedy Library',
      },
    ];
    const resolved = resolveStageOffice({
      stage,
      formTypeId: 1,
      student,
      offices,
      crossCollegeScopes: [],
    });
    expect(resolved.office?.office_id).toBe(99);
    expect(resolved.isCrossCollege).toBe(true);
  });

  it('prefers the student college office over the university-wide fallback', () => {
    const offices = [
      {
        office_id: 99,
        college_id: null,
        office_type_id: 4,
        department_id: null,
        scope_type: 'CROSS_COLLEGE',
        status: 'ACTIVE',
        title_en: 'Main Kennedy Library',
      },
      {
        office_id: 12,
        college_id: 1,
        office_type_id: 4,
        department_id: null,
        scope_type: 'COLLEGE',
        status: 'ACTIVE',
        title_en: 'CNCS Library',
      },
    ];
    const resolved = resolveStageOffice({
      stage,
      formTypeId: 1,
      student,
      offices,
      crossCollegeScopes: [],
    });
    expect(resolved.office?.office_id).toBe(12);
    expect(resolved.isCrossCollege).toBe(false);
  });

  it('returns null when neither college nor university-wide office is active', () => {
    const resolved = resolveStageOffice({
      stage,
      formTypeId: 1,
      student,
      offices: [],
      crossCollegeScopes: [],
    });
    expect(resolved.office).toBeNull();
  });

  it('always routes LOST_ID and GRADUATE LIBRARY stages to the cross-college Library and never falls back to a college-only Library', () => {
    const collegeOnlyLibrary = [
      {
        office_id: 12,
        college_id: 1,
        office_type_id: 4,
        department_id: null,
        scope_type: 'COLLEGE',
        status: 'ACTIVE',
        title_en: 'CNCS College Library',
      },
    ];
    for (const [formTypeId, formTypeCode] of [
      [4, 'LOST_ID'],
      [3, 'GRADUATE'],
    ]) {
      const noCross = resolveStageOffice({
        stage,
        formTypeId,
        formTypeCode,
        student,
        offices: collegeOnlyLibrary,
        crossCollegeScopes: [],
      });
      expect(noCross.office).toBeNull();

      const withCross = resolveStageOffice({
        stage,
        formTypeId,
        formTypeCode,
        student,
        offices: [
          ...collegeOnlyLibrary,
          {
            office_id: 99,
            college_id: null,
            office_type_id: 4,
            department_id: null,
            scope_type: 'CROSS_COLLEGE',
            status: 'ACTIVE',
            title_en: 'Library Chief of Circulation (Kennedy Library)',
          },
        ],
        crossCollegeScopes: [],
      });
      expect(withCross.office?.office_id).toBe(99);
      expect(withCross.isCrossCollege).toBe(true);
    }
  });
});
