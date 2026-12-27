// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChangeRoleDialog } from '../../src/features/system-admin/ChangeRoleDialog.jsx';
import { selectComboboxOption } from '../helpers/selectOption.js';

vi.mock('../../src/api/endpoints/admin.js', () => ({
  getAdminUserDetail: vi.fn().mockResolvedValue({
    userId: 5,
    fullName: 'Emilia Student',
    email: 'emilia.ugr-0074-16@aau.edu.et',
    roleGroup: 'COLLEGE_ADMIN',
    collegeId: 1,
    officeId: null,
    studentProfile: null,
  }),
}));

afterEach(cleanup);

const LOOKUPS = {
  colleges: [
    { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo', unitType: 'COLLEGE' },
  ],
  schools: [],
  departments: [
    { departmentId: 1, collegeId: 1, schoolUnitId: null, name: 'Information Science', unitType: 'DEPARTMENT' },
  ],
  programs: [
    {
      programId: 101,
      collegeId: 1,
      schoolUnitId: null,
      departmentId: 1,
      name: 'BSc in Information Science',
      programCode: 'IS-BSC',
      level: 'UNDERGRADUATE',
      qualificationCode: 'BACHELORS',
      modality: 'REGULAR',
      offerings: [
        {
          deliveryModalityCode: 'REGULAR',
          deliveryModalityLabel: 'Regular',
          legacyModality: 'REGULAR',
          scheduleCode: 'DAYTIME',
          scheduleLabel: 'Daytime',
          termCategoryCode: 'REGULAR_SEMESTER',
          termCategoryLabel: 'Regular Semester',
        },
      ],
    },
  ],
  offices: [
    { officeId: 10, collegeId: 1, collegeCode: 'CNCS', campus: 'Arat Kilo', title: 'Campus Police' },
  ],
  classifications: {
    studyLevels: [{ code: 'UNDERGRADUATE', label: 'Undergraduate' }],
    qualificationTypes: [{ code: 'BACHELORS', label: "Bachelor's Degree", studyLevelCode: 'UNDERGRADUATE' }],
    deliveryModalities: [{ code: 'REGULAR', label: 'Regular', legacyModality: 'REGULAR' }],
    studySchedules: [{ code: 'DAYTIME', label: 'Daytime' }],
    academicTermCategories: [{ code: 'REGULAR_SEMESTER', label: 'Regular Semester' }],
  },
};

describe('ChangeRoleDialog (Fix 7)', () => {
  it('loads full Student fields, validates required fields, shows Review step with session revocation warning, and submits payload', async () => {
    const onConfirm = vi.fn().mockResolvedValue({});
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <ChangeRoleDialog
          open
          userRow={{
            userId: 5,
            fullName: 'Emilia Student',
            email: 'emilia.ugr-0074-16@aau.edu.et',
            roleGroup: 'COLLEGE_ADMIN',
            collegeId: 1,
          }}
          lookups={LOOKUPS}
          onRefreshLookups={vi.fn()}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </MemoryRouter>
    );

    const roleSelect = await screen.findByLabelText(/target role/i);
    selectComboboxOption(roleSelect, 'STUDENT');

    // Try advancing without Student ID & Program -> stays on step 1 and shows validation error
    fireEvent.click(screen.getByRole('button', { name: /next: review/i }));
    expect(screen.getByText(/student id is required/i)).toBeInTheDocument();
    expect(screen.getByText(/academic program is required/i)).toBeInTheDocument();

    // Fill required Student fields
    fireEvent.change(screen.getByLabelText(/student id/i), { target: { value: 'UGR/0074/16' } });
    selectComboboxOption(screen.getByLabelText(/academic program/i), '101');
    fireEvent.change(screen.getByLabelText(/year of study/i), { target: { value: '4' } });

    fireEvent.click(screen.getByRole('button', { name: /next: review/i }));

    // Review step shows session revocation warning & summary
    expect(screen.getByText(/signs out all existing sessions/i)).toBeInTheDocument();
    expect(screen.getByText('UGR/0074/16')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /confirm role change/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith(
        5,
        expect.objectContaining({
          roleGroup: 'STUDENT',
          studentNumber: 'UGR/0074/16',
          collegeId: 1,
          programId: 101,
          yearClass: 4,
        })
      );
    });
  });
});
