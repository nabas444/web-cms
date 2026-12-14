// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';

const mockAcademicApi = vi.hoisted(() => ({
  getAcademicOverview: vi.fn(),
  listAcademicColleges: vi.fn(),
  listAcademicDepartments: vi.fn(),
  listAcademicPrograms: vi.fn(),
  listAcademicModalities: vi.fn(),
  getAcademicTree: vi.fn(),
  getAcademicDetail: vi.fn(),
  getAcademicExportUrl: vi.fn(() => '/api/v1/admin/academic-structure/export?tab=colleges'),
  updateCollegeEntity: vi.fn(),
  changeCollegeStatus: vi.fn(),
  createDepartmentEntity: vi.fn(),
  updateDepartmentEntity: vi.fn(),
  changeDepartmentStatus: vi.fn(),
  createProgramEntity: vi.fn(),
  updateProgramEntity: vi.fn(),
  changeProgramStatus: vi.fn(),
  bulkChangeAcademicStatus: vi.fn(),
}));

const mockAdminApi = vi.hoisted(() => ({
  createCollege: vi.fn(),
  listColleges: vi.fn(),
}));

vi.mock('../../src/api/endpoints/academicStructure.js', () => mockAcademicApi);
vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div style={{ width: 320, height: 220 }}>{children}</div>,
  };
});

import { AdminAcademicStructurePage } from '../../src/features/system-admin/AdminAcademicStructurePage.jsx';

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/academic-structure']}>
        <AdminAcademicStructurePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const SAMPLE_OVERVIEW = {
  kpis: {
    collegesTotal: 17,
    collegesActive: 17,
    departmentsTotal: 104,
    departmentsActive: 102,
    programsTotal: 1135,
    programsActive: 1130,
    studentsTotal: 24,
    regularStudents: 20,
    eveningStudents: 4,
  },
  charts: {
    studentsByCollege: [
      { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', students: 12, programs: 45 },
      { collegeId: 2, code: 'CSS', name: 'College of Social Sciences', students: 8, programs: 32 },
    ],
    modalitySplit: [
      { key: 'REGULAR', label: 'Regular', value: 20 },
      { key: 'EVENING', label: 'Evening', value: 4 },
    ],
  },
  dataHealth: {
    collegesWithoutAdmin: 3,
    departmentsWithoutPrograms: 2,
    programsWithoutStudents: 1100,
    inactiveColleges: 0,
    inactiveDepartments: 2,
    inactivePrograms: 5,
    inactiveTotal: 7,
  },
};

function setupDefaultMocks() {
  mockAcademicApi.getAcademicOverview.mockResolvedValue(SAMPLE_OVERVIEW);
  mockAdminApi.listColleges.mockResolvedValue([
    { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo' },
  ]);
  mockAcademicApi.listAcademicColleges.mockResolvedValue({
    items: [
      {
        collegeId: 1,
        code: 'CNCS',
        name: 'College of Natural and Computational Sciences',
        campus: 'Arat Kilo',
        unitType: 'COLLEGE',
        status: 'ACTIVE',
        collegeAdminName: 'Dr. Selamawit Bekele',
        departmentCount: 8,
        programCount: 45,
        studentCount: 12,
        officeCount: 4,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  });
  mockAcademicApi.listAcademicDepartments.mockResolvedValue({
    items: [
      {
        departmentId: 10,
        collegeId: 1,
        collegeCode: 'CNCS',
        collegeName: 'College of Natural and Computational Sciences',
        name: 'Computer Science',
        status: 'ACTIVE',
        departmentOfficer: 'Meron Alemu',
        programCount: 4,
        studentCount: 6,
        officeCount: 1,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  });
  mockAcademicApi.listAcademicPrograms.mockResolvedValue({
    items: [],
    pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
  });
  mockAcademicApi.listAcademicModalities.mockResolvedValue({
    controlledNotice: 'Controlled university reference data.',
    workflowModalities: [
      {
        code: 'REGULAR',
        label: 'Regular',
        programCount: 900,
        studentCount: 20,
        mappedForms: [{ typeCode: 'UNDERGRADUATE', name: 'Undergraduate Clearance' }],
        readOnly: true,
      },
      {
        code: 'EVENING',
        label: 'Evening',
        programCount: 230,
        studentCount: 4,
        mappedForms: [{ typeCode: 'EVENING', name: 'Evening Clearance' }],
        readOnly: true,
      },
    ],
    deliveryModalities: [],
  });
  mockAcademicApi.changeCollegeStatus.mockResolvedValue({
    entityType: 'college',
    id: 1,
    status: 'INACTIVE',
  });
}

describe('System Admin Academic Structure Page (Part 1)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders KPIs, Data Health chips, and applies health filter when clicked', async () => {
    setupDefaultMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('College of Natural and Computational Sciences')).toBeTruthy();
    });

    expect(screen.getByRole('heading', { name: 'Academic structure' })).toBeTruthy();
    const healthBtn = screen.getByRole('button', { name: /Colleges without admin/i });
    fireEvent.click(healthBtn);

    await waitFor(() => {
      expect(mockAcademicApi.listAcademicColleges).toHaveBeenCalledWith(
        expect.objectContaining({ health: 'NO_ADMIN' })
      );
    });
  });

  it('displays Department officer read-only column on Departments tab and read-only Modalities tab', async () => {
    setupDefaultMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Departments/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Departments/i }));
    await waitFor(() => {
      expect(screen.getByText('Department officer')).toBeTruthy();
      expect(screen.getByText('Meron Alemu')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Modalities/i }));
    await waitFor(() => {
      expect(screen.getByText(/Controlled university reference data/i)).toBeTruthy();
      expect(screen.getByText('Undergraduate Clearance')).toBeTruthy();
      expect(screen.getByText('Evening Clearance')).toBeTruthy();
    });
    expect(screen.getAllByText('Read-only').length).toBeGreaterThanOrEqual(2);
  });

  it('requires a reason (>= 3 chars) to deactivate a college and shows historical preservation notice', async () => {
    setupDefaultMocks();
    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText('Actions for College of Natural and Computational Sciences')).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText('Actions for College of Natural and Computational Sciences'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Deactivate/i }));

    await waitFor(() => {
      expect(screen.getByText(/Existing students, open requests, and completed clearance records stay intact/i)).toBeTruthy();
    });

    const confirmBtn = screen.getByRole('button', { name: /Confirm deactivate/i });
    expect(confirmBtn.disabled).toBe(true);

    const textarea = screen.getByLabelText(/Reason for deactivation/i);
    fireEvent.change(textarea, { target: { value: 'Restructured unit' } });
    expect(confirmBtn.disabled).toBe(false);

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(mockAcademicApi.changeCollegeStatus).toHaveBeenCalledWith(1, {
        status: 'INACTIVE',
        reason: 'Restructured unit',
      });
    });
  });

  it('renders empty state on Programs tab and error state when overview fails', async () => {
    setupDefaultMocks();
    mockAcademicApi.getAcademicOverview.mockRejectedValueOnce(new Error('Overview service offline'));
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Overview service offline')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Programs/i }));
    await waitFor(() => {
      expect(screen.getByText('No matching programs')).toBeTruthy();
    });
  });
});
