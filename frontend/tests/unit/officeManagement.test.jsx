// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockCollegeApi = vi.hoisted(() => ({
  listCollegeOffices: vi.fn(),
  createCollegeOffice: vi.fn(),
  updateCollegeOffice: vi.fn(),
  deactivateCollegeOffice: vi.fn(),
  reactivateCollegeOffice: vi.fn(),
  listCollegeDepartments: vi.fn(),
  listOfficeTypesLookup: vi.fn(),
  listCollegeStaff: vi.fn(),
  listEligibleCollegeOfficers: vi.fn(),
  assignExistingCollegeOfficer: vi.fn(),
  removeCollegeOfficerAssignment: vi.fn(),
}));

const mockAdminApi = vi.hoisted(() => ({
  listAdminOffices: vi.fn(),
  getAdminOfficeLookups: vi.fn(),
  createAdminOffice: vi.fn(),
  updateAdminOffice: vi.fn(),
  deactivateAdminOffice: vi.fn(),
  reactivateAdminOffice: vi.fn(),
  assignOfficerToAdminOffice: vi.fn(),
  removeAdminOfficerAssignment: vi.fn(),
}));

vi.mock('../../src/api/endpoints/college.js', () => mockCollegeApi);
vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);

import { CollegeOfficesPage } from '../../src/features/college-admin/CollegeOfficesPage.jsx';
import { CollegeStaffPage } from '../../src/features/college-admin/CollegeStaffPage.jsx';
import { AdminOfficesPage } from '../../src/features/system-admin/AdminOfficesPage.jsx';

function wrap(ui, route = '/college/offices') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Office Management & Officer Assignment UI (fix/office-management)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('CollegeOfficesPage shows Managed by System Admin lock and requires a reason to deactivate unlocked offices', async () => {
    mockCollegeApi.listCollegeOffices.mockResolvedValue([
      {
        officeId: 1,
        officeTypeId: 1,
        officeTypeCode: 'DEPARTMENT',
        title: 'Information Science Office',
        departmentId: 1,
        departmentName: 'Information Science',
        status: 'ACTIVE',
        isLockedByAdmin: false,
        officerCount: 1,
        openTasks: 0,
      },
      {
        officeId: 2,
        officeTypeId: 2,
        officeTypeCode: 'CAMPUS_POLICE',
        title: 'Admin Locked Police Office',
        departmentId: null,
        departmentName: null,
        status: 'ACTIVE',
        isLockedByAdmin: true,
        officerCount: 1,
        openTasks: 0,
      },
    ]);
    mockCollegeApi.listCollegeDepartments.mockResolvedValue([]);
    mockCollegeApi.listOfficeTypesLookup.mockResolvedValue([]);

    wrap(<CollegeOfficesPage />);

    expect((await screen.findAllByText('Information Science Office')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Managed by System Admin').length).toBeGreaterThan(0);

    // Clicking Deactivate opens the reason dialog and blocks short reasons
    fireEvent.click(screen.getAllByRole('button', { name: /^Deactivate$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Confirm deactivate/i }));
    expect(await screen.findByText(/at least 5 characters/i)).toBeTruthy();
    expect(mockCollegeApi.deactivateCollegeOffice).not.toHaveBeenCalled();
  });

  it('CollegeStaffPage removes user creation and only assigns existing college officers', async () => {
    mockCollegeApi.listCollegeStaff.mockResolvedValue([
      {
        assignmentId: 10,
        userId: 3,
        fullName: 'Nolawi Campus Police',
        email: 'nolawi.ugr-2438-16@aau.edu.et',
        officeId: 2,
        officeTitle: 'Campus Police Office',
        roleTitle: 'Campus Police Officer',
        status: 'ACTIVE',
        validUntil: null,
      },
    ]);
    mockCollegeApi.listCollegeOffices.mockResolvedValue([
      { officeId: 1, title: 'Information Science Office', status: 'ACTIVE' },
    ]);
    mockCollegeApi.listEligibleCollegeOfficers.mockResolvedValue([
      {
        userId: 3,
        fullName: 'Nolawi Campus Police',
        email: 'nolawi.ugr-2438-16@aau.edu.et',
      },
    ]);

    wrap(<CollegeStaffPage />, '/college/staff');

    expect((await screen.findAllByText('Nolawi Campus Police')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Assign existing officer/i }));

    // Must NOT have email or full name creation fields
    expect(screen.queryByPlaceholderText(/name@aau\.edu\.et/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/Officer full name/i)).toBeNull();
    expect(await screen.findByLabelText(/Existing officer \(your college\)/i)).toBeTruthy();
  });

  it('AdminOfficesPage renders /offices with cross-college controls and lock toggle', async () => {
    mockAdminApi.listAdminOffices.mockResolvedValue([
      {
        officeId: 1,
        collegeId: 1,
        collegeCode: 'CNCS',
        collegeName: 'College of Natural and Computational Sciences',
        officeTypeId: 1,
        officeTypeCode: 'REGISTRAR',
        departmentId: null,
        departmentName: null,
        scopeType: 'COLLEGE',
        title: 'CNCS Registrar Office',
        status: 'ACTIVE',
        isLockedByAdmin: true,
        officerCount: 1,
        openTasks: 0,
        officers: [
          {
            assignmentId: 5,
            userId: 4,
            fullName: 'Tebibu Registrar',
            email: 'tebibu.ugr-6649-16@aau.edu.et',
          },
        ],
      },
    ]);
    mockAdminApi.getAdminOfficeLookups.mockResolvedValue({
      colleges: [{ collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences' }],
      departments: [],
      officeTypes: [{ officeTypeId: 1, typeCode: 'REGISTRAR', defaultTitle: 'Registrar Office' }],
      eligibleOfficers: [],
    });

    wrap(<AdminOfficesPage />, '/offices');

    expect((await screen.findAllByText('CNCS Registrar Office')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Locked').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Add office/i }));
    expect(await screen.findByLabelText(/Lock against College Admin/i)).toBeTruthy();
  });
});
