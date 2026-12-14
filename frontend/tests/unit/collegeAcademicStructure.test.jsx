// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';

const mockApi = vi.hoisted(() => ({
  getCollegeAcademicOverview: vi.fn(),
  listCollegeAcademicDepartments: vi.fn(),
  listCollegeAcademicPrograms: vi.fn(),
  listCollegeAcademicModalities: vi.fn(),
  getCollegeAcademicTree: vi.fn(),
  getCollegeAcademicDetail: vi.fn(),
  getCollegeAcademicExportUrl: vi.fn(() => '/api/v1/college/academic-structure/export?tab=departments'),
}));

vi.mock('../../src/api/endpoints/academicStructure.js', () => mockApi);

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div style={{ width: 320, height: 220 }}>{children}</div>,
  };
});

import { CollegeAcademicStructurePage } from '../../src/features/college-admin/CollegeAcademicStructurePage.jsx';

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/college/academic-structure']}>
        <CollegeAcademicStructurePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('College Admin Read-Only Academic Structure Page (Part 2)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders college-scoped KPIs, Managed-by-System-Admin banner with /help popover, and zero write controls', async () => {
    mockApi.getCollegeAcademicOverview.mockResolvedValue({
      college: { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo' },
      kpis: {
        departmentsTotal: 16,
        departmentsActive: 16,
        programsTotal: 259,
        programsActive: 259,
        studentsTotal: 6,
        regularStudents: 5,
        eveningStudents: 1,
        activeOffices: 4,
      },
      charts: {
        studentsByDepartment: [
          { departmentId: 10, shortName: 'Computer Sci', name: 'Computer Science', students: 4, programs: 4 },
        ],
        modalitySplit: [
          { key: 'REGULAR', label: 'Regular', value: 5 },
          { key: 'EVENING', label: 'Evening', value: 1 },
        ],
      },
    });
    mockApi.listCollegeAcademicDepartments.mockResolvedValue({
      items: [
        {
          departmentId: 10,
          collegeId: 1,
          name: 'Department of Computer Science',
          status: 'ACTIVE',
          departmentOfficer: 'Meron Alemu',
          programCount: 4,
          studentCount: 4,
        },
      ],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
    mockApi.listCollegeAcademicPrograms.mockResolvedValue({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
    });
    mockApi.listCollegeAcademicModalities.mockResolvedValue({
      workflowModalities: [
        {
          code: 'REGULAR',
          label: 'Regular',
          programCount: 200,
          studentCount: 5,
          mappedForms: [{ typeCode: 'UNDERGRADUATE', name: 'Undergraduate Clearance' }],
          readOnly: true,
        },
      ],
      deliveryModalities: [],
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Managed by the System Administrator')).toBeTruthy();
      expect(screen.getByText('Department of Computer Science')).toBeTruthy();
      expect(screen.getByText('Meron Alemu')).toBeTruthy();
    });

    // Zero write buttons (Add, Edit, Deactivate, Import)
    expect(screen.queryByRole('button', { name: /^Add$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Deactivate/i })).toBeNull();
    expect(screen.queryByText(/Import/i)).toBeNull();

    // Learn more popover links to /help
    fireEvent.click(screen.getByRole('button', { name: /Learn more/i }));
    await waitFor(() => {
      const helpLink = screen.getByRole('link', { name: /Contact ICT & Help/i });
      expect(helpLink.getAttribute('href')).toBe('/help');
    });
  });
});
