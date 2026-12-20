// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AddUserDialog } from '../../src/features/system-admin/AddUserDialog.jsx';

afterEach(cleanup);

const BASE_LOOKUPS = {
  colleges: [
    { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo', unitType: 'COLLEGE' },
    { collegeId: 2, code: 'EMPTY', name: 'Empty College', campus: '6 Kilo', unitType: 'COLLEGE' },
  ],
  schools: [
    { schoolUnitId: 30, collegeId: 1, name: 'School of Information Science', campus: 'Arat Kilo' },
  ],
  departments: [
    { departmentId: 1, collegeId: 1, schoolUnitId: 30, name: 'Information Science', unitType: 'DEPARTMENT' },
  ],
  programs: [
    {
      programId: 101,
      collegeId: 1,
      schoolUnitId: 30,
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
    {
      programId: 102,
      collegeId: 1,
      schoolUnitId: null,
      departmentId: 1,
      name: 'Legacy Information Science',
      programCode: null,
      level: 'UNDERGRADUATE',
      qualificationCode: null,
      modality: 'REGULAR',
      offerings: [],
    },
  ],
  offices: [
    { officeId: 10, collegeId: 1, collegeCode: 'CNCS', campus: 'Arat Kilo', title: 'CNCS Registrar' },
  ],
  classifications: {
    studyLevels: [
      { code: 'UNDERGRADUATE', label: 'Undergraduate' },
      { code: 'GRADUATE', label: 'Graduate' },
    ],
    qualificationTypes: [
      { code: 'BACHELORS', label: "Bachelor's Degree", studyLevelCode: 'UNDERGRADUATE' },
      { code: 'MASTERS', label: "Master's Degree", studyLevelCode: 'GRADUATE' },
    ],
    deliveryModalities: [{ code: 'REGULAR', label: 'Regular', legacyModality: 'REGULAR' }],
    studySchedules: [{ code: 'DAYTIME', label: 'Daytime' }],
    academicTermCategories: [{ code: 'REGULAR_SEMESTER', label: 'Regular Semester' }],
  },
};

function renderDialog(props = {}) {
  return render(
    <MemoryRouter>
      <AddUserDialog
        open
        onClose={vi.fn()}
        lookups={BASE_LOOKUPS}
        onRefreshLookups={vi.fn()}
        onCreate={vi.fn()}
        {...props}
      />
    </MemoryRouter>
  );
}

describe('AddUserDialog (Fix 6 data integrity)', () => {
  it('refreshes lookups on open, defaults sendInvite to OFF, and contains no spec codes', () => {
    const onRefreshLookups = vi.fn();
    renderDialog({ onRefreshLookups });

    expect(onRefreshLookups).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/FR-010|FR-017|FR-053/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /next: details/i }));

    const inviteToggle = screen.getByRole('switch');
    expect(inviteToggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText(/FR-053/)).not.toBeInTheDocument();
  });

  it('keeps legacy programs with null qualificationCode visible when matching study level, and offers Clear optional filters when narrowed to 0', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /next: details/i }));

    fireEvent.change(screen.getByLabelText(/college \/ institute \/ school/i), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText(/qualification type/i), {
      target: { value: 'BACHELORS' },
    });

    // Both BSc (explicit BACHELORS) and Legacy (null qualificationCode, UNDERGRADUATE) appear
    expect(screen.getByLabelText(/academic program \(2 available\)/i)).toBeInTheDocument();

    // Narrow to GRADUATE -> 0 matches, shows inline explanation + Clear optional filters button
    fireEvent.change(screen.getByLabelText(/study level/i), {
      target: { value: 'GRADUATE' },
    });
    expect(screen.getByLabelText(/academic program \(0 available\)/i)).toBeInTheDocument();
    const clearBtn = screen.getByRole('button', { name: /clear optional filters/i });
    fireEvent.click(clearBtn);
    expect(screen.getByLabelText(/academic program \(2 available\)/i)).toBeInTheDocument();
  });

  it('explains why a college has 0 programs and links to Academic structure', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /next: details/i }));

    fireEvent.change(screen.getByLabelText(/college \/ institute \/ school/i), {
      target: { value: '2' },
    });

    expect(screen.getByText(/no active academic programs yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create one in academic structure/i })).toHaveAttribute(
      'href',
      '/admin/academic-structure'
    );
  });

  it('filters Officer clearing offices by scope, office type, college, and department', () => {
    renderDialog({
      lookups: {
        ...BASE_LOOKUPS,
        officeTypes: [
          { officeTypeId: 1, typeCode: 'DEPARTMENT', defaultTitle: 'Department Office' },
          { officeTypeId: 11, typeCode: 'CAMPUS_POLICE', defaultTitle: 'Campus Police' },
        ],
        offices: [
          {
            officeId: 101,
            collegeId: 1,
            collegeCode: 'CNCS',
            departmentId: 1,
            departmentName: 'Information Science',
            scopeType: 'COLLEGE',
            title: 'Information Science Department Office',
            officeTypeId: 1,
            officeTypeCode: 'DEPARTMENT',
            officeTypeTitle: 'Department Office',
            defaultRoleTitle: 'Department Officer',
          },
          {
            officeId: 102,
            collegeId: 1,
            collegeCode: 'CNCS',
            departmentId: null,
            departmentName: null,
            scopeType: 'COLLEGE',
            title: 'CNCS Campus Police',
            officeTypeId: 11,
            officeTypeCode: 'CAMPUS_POLICE',
            officeTypeTitle: 'Campus Police',
            defaultRoleTitle: 'Campus Police Officer',
          },
          {
            officeId: 103,
            collegeId: null,
            collegeCode: null,
            departmentId: null,
            departmentName: null,
            scopeType: 'CROSS_COLLEGE',
            title: 'Central Campus Police',
            officeTypeId: 11,
            officeTypeCode: 'CAMPUS_POLICE',
            officeTypeTitle: 'Campus Police',
            defaultRoleTitle: 'Campus Police Officer',
          },
        ],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /approving officer/i }));
    fireEvent.click(screen.getByRole('button', { name: /next: details/i }));

    expect(screen.getByLabelText(/clearing office \(3 available\)/i)).toBeInTheDocument();

    // Filter by University-wide scope -> 1 office
    fireEvent.change(screen.getByLabelText(/office scope/i), {
      target: { value: 'CROSS_COLLEGE' },
    });
    expect(screen.getByLabelText(/clearing office \(1 available\)/i)).toBeInTheDocument();

    // Switch back to College office + CNCS + Department -> 1 office
    fireEvent.change(screen.getByLabelText(/office scope/i), {
      target: { value: 'COLLEGE' },
    });
    fireEvent.change(screen.getByLabelText(/college \/ institute \/ school/i), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText(/department \/ center/i), {
      target: { value: '1' },
    });
    expect(screen.getByLabelText(/clearing office \(1 available\)/i)).toBeInTheDocument();

    // Select that office and confirm assigned role preview appears
    fireEvent.change(screen.getByLabelText(/clearing office \(1 available\)/i), {
      target: { value: '101' },
    });
    expect(screen.getByText(/Department Officer/)).toBeInTheDocument();
  });
});
