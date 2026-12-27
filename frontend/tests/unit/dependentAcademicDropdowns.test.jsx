// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AddUserDialog } from '../../src/features/system-admin/AddUserDialog.jsx';
import { readComboboxOptions, selectComboboxOption } from '../helpers/selectOption.js';

const MOCK_LOOKUPS = {
  colleges: [
    { collegeId: 1, code: 'CBE', name: 'College of Business and Economics', campus: '6 Kilo', unitType: 'COLLEGE' },
    { collegeId: 2, code: 'CVMA', name: 'College of Veterinary Medicine and Agriculture', campus: 'Bishoftu', unitType: 'COLLEGE' },
  ],
  schools: [
    { schoolUnitId: 10, collegeId: 1, name: 'School of Commerce', campus: 'Commerce' },
    { schoolUnitId: 11, collegeId: 1, name: 'School of Development Studies', campus: '6 Kilo' },
  ],
  departments: [
    { departmentId: 100, collegeId: 1, schoolUnitId: 10, name: 'Department of Marketing Management' },
    { departmentId: 101, collegeId: 1, schoolUnitId: null, name: 'Department of Economics' },
    { departmentId: 200, collegeId: 2, schoolUnitId: null, name: 'Department of Clinical Studies' },
  ],
  programs: [
    {
      programId: 1001,
      collegeId: 1,
      schoolUnitId: 10,
      departmentId: 100,
      name: 'Master of Arts in Marketing Management',
      programCode: 'MKTG',
      level: 'GRADUATE',
      qualificationCode: 'MASTERS',
      modality: 'REGULAR',
      offerings: [
        {
          offeringId: 1,
          deliveryModalityCode: 'REGULAR',
          deliveryModalityLabel: 'Regular',
          legacyModality: 'REGULAR',
          scheduleCode: 'DAYTIME',
          scheduleLabel: 'Daytime (Standard Weekday)',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Academic Year',
        },
        {
          offeringId: 2,
          deliveryModalityCode: 'EXTENSION',
          deliveryModalityLabel: 'Extension',
          legacyModality: 'EVENING',
          scheduleCode: 'EVENING_WEEKEND',
          scheduleLabel: 'Evening / Weekend',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Academic Year',
        },
        {
          offeringId: 3,
          deliveryModalityCode: 'DISTANCE',
          deliveryModalityLabel: 'Distance',
          legacyModality: 'EVENING',
          scheduleCode: 'FLEXIBLE_SELF_PACED',
          scheduleLabel: 'Flexible / Distance / Online Schedule',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Academic Year',
        },
      ],
    },
    {
      programId: 1002,
      collegeId: 1,
      schoolUnitId: null,
      departmentId: 101,
      name: 'Bachelor of Arts in Economics',
      programCode: 'ECON-UG',
      level: 'UNDERGRADUATE',
      qualificationCode: 'BACHELORS',
      modality: 'REGULAR',
      offerings: [
        {
          offeringId: 4,
          deliveryModalityCode: 'REGULAR',
          deliveryModalityLabel: 'Regular',
          legacyModality: 'REGULAR',
          scheduleCode: 'DAYTIME',
          scheduleLabel: 'Daytime (Standard Weekday)',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Academic Year',
        },
      ],
    },
    {
      programId: 2001,
      collegeId: 2,
      schoolUnitId: null,
      departmentId: 200,
      name: 'Doctor of Veterinary Medicine',
      programCode: 'DVM',
      level: 'UNDERGRADUATE',
      qualificationCode: 'MD_DVM_PROFESSIONAL',
      modality: 'REGULAR',
      offerings: [
        {
          offeringId: 5,
          deliveryModalityCode: 'REGULAR',
          deliveryModalityLabel: 'Regular',
          legacyModality: 'REGULAR',
          scheduleCode: 'DAYTIME',
          scheduleLabel: 'Daytime (Standard Weekday)',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Academic Year',
        },
      ],
    },
  ],
  classifications: {
    studyLevels: [
      { code: 'UNDERGRADUATE', label: 'Undergraduate' },
      { code: 'GRADUATE', label: 'Graduate' },
    ],
    qualificationTypes: [
      { code: 'BACHELORS', studyLevelCode: 'UNDERGRADUATE', label: "Bachelor's Degree" },
      { code: 'MD_DVM_PROFESSIONAL', studyLevelCode: 'UNDERGRADUATE', label: 'Professional First Doctorate (MD / DDM / DVM)' },
      { code: 'MASTERS', studyLevelCode: 'GRADUATE', label: "Master's Degree" },
    ],
    deliveryModalities: [
      { code: 'REGULAR', label: 'Regular', isSelectable: true, legacyModality: 'REGULAR' },
      { code: 'EXTENSION', label: 'Extension', isSelectable: true, legacyModality: 'EVENING' },
      { code: 'DISTANCE', label: 'Distance', isSelectable: true, legacyModality: 'EVENING' },
      { code: 'ONLINE_ELEARNING', label: 'Online / e-Learning', isSelectable: true, legacyModality: 'EVENING' },
    ],
    studySchedules: [
      { code: 'DAYTIME', label: 'Daytime (Standard Weekday)' },
      { code: 'EVENING_WEEKEND', label: 'Evening / Weekend' },
      { code: 'FLEXIBLE_SELF_PACED', label: 'Flexible / Distance / Online Schedule' },
    ],
    academicTermCategories: [
      { code: 'REGULAR_SEMESTER', label: 'Regular Academic Year' },
      { code: 'SUMMER_IN_SERVICE', label: 'Summer-In-Service Program Intake' },
    ],
    studentPopulations: [
      { code: 'LOCAL_DOMESTIC', label: 'Local / Domestic Student' },
      { code: 'INTERNATIONAL', label: 'International Student' },
    ],
    admissionPathways: [
      { code: 'STANDARD', label: 'Standard Admission' },
      { code: 'CONCURRENT_HONORS', label: 'Concurrent Honors' },
    ],
    programArrangements: [
      { code: 'SINGLE_MAJOR', label: 'Single Major / Single Degree' },
      { code: 'DOUBLE_DEGREE', label: 'Double Degree' },
    ],
    academicStatuses: [
      { code: 'ACTIVE', label: 'Active' },
      { code: 'GRADUATED', label: 'Graduated / Graduating' },
    ],
  },
  offices: [],
};

describe('AddUserDialog dependent academic reference dropdowns', () => {
  afterEach(() => cleanup());

  it('cascades College -> School -> Department -> Study Level -> Program -> Program-specific Modalities', () => {
    render(<AddUserDialog open onClose={vi.fn()} lookups={MOCK_LOOKUPS} onCreate={vi.fn()} />);

    // Advance from Step 1 (Role: Student) to Step 2 (Details)
    fireEvent.click(screen.getByRole('button', { name: /Next: Details/i }));

    const collegeSelect = document.getElementById('add-user-college');
    const schoolSelect = document.getElementById('add-user-school');
    const deptSelect = document.getElementById('add-user-dept');
    const levelSelect = document.getElementById('add-user-level');
    const qualSelect = document.getElementById('add-user-qualification');
    const programSelect = document.getElementById('add-user-program');
    const modalitySelect = document.getElementById('add-user-modality');

    // 1. Select CVMA (no constituent schools) -> School dropdown disables cleanly
    selectComboboxOption(collegeSelect, '2');
    expect(schoolSelect.disabled).toBe(true);
    expect(schoolSelect.value).toContain('No constituent schools');
    const cvmaPrograms = readComboboxOptions(programSelect).map((o) => o.label).join(' | ');
    expect(cvmaPrograms).toContain('Doctor of Veterinary Medicine');
    expect(cvmaPrograms).not.toContain('Master of Arts in Marketing Management');

    // 2. Switch to CBE -> Schools populated (School of Commerce, School of Development Studies)
    selectComboboxOption(collegeSelect, '1');
    expect(schoolSelect.disabled).toBe(false);
    expect(readComboboxOptions(schoolSelect).map((o) => o.label).join(' | ')).toContain('School of Commerce');

    // 3. Select School of Commerce -> filters Departments to Marketing Management only
    selectComboboxOption(schoolSelect, '10');
    const cbeDepts = readComboboxOptions(deptSelect).map((o) => o.label).join(' | ');
    expect(cbeDepts).toContain('Department of Marketing Management');
    expect(cbeDepts).not.toContain('Department of Economics');

    // 4. Filter by Study Level = GRADUATE -> filters Qualifications & Programs
    selectComboboxOption(levelSelect, 'GRADUATE');
    const gradQuals = readComboboxOptions(qualSelect).map((o) => o.label).join(' | ');
    expect(gradQuals).toContain("Master's Degree");
    expect(gradQuals).not.toContain("Bachelor's Degree");
    const gradProgs = readComboboxOptions(programSelect).map((o) => o.label).join(' | ');
    expect(gradProgs).toContain('Master of Arts in Marketing Management');
    expect(gradProgs).not.toContain('Bachelor of Arts in Economics');

    // 5. Select multi-modality program -> exposes ONLY its 3 verified offerings (no Online/e-Learning)
    selectComboboxOption(programSelect, '1001');
    const modOptionValues = readComboboxOptions(modalitySelect).map((o) => o.value).filter(Boolean);
    expect(modOptionValues).toEqual(['REGULAR', 'EXTENSION', 'DISTANCE']);
    expect(modOptionValues).not.toContain('ONLINE_ELEARNING');

    // 6. Reset to Economics UG (single modality) -> exposes ONLY Regular
    selectComboboxOption(schoolSelect, '');
    selectComboboxOption(levelSelect, 'UNDERGRADUATE');
    selectComboboxOption(programSelect, '1002');
    const ugModValues = readComboboxOptions(modalitySelect).map((o) => o.value).filter(Boolean);
    expect(ugModValues).toEqual(['REGULAR']);
  });
});
