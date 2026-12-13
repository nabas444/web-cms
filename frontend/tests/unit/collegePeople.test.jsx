// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';

const mockCollegeApi = vi.hoisted(() => ({
  getCollegePeople: vi.fn(),
  getCollegePersonDetail: vi.fn(),
  getCollegePeopleExportUrl: vi.fn(() => '/api/v1/college/people/export'),
}));

vi.mock('../../src/api/endpoints/college.js', () => mockCollegeApi);

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div style={{ width: 320, height: 220 }}>{children}</div>,
  };
});

import { CollegePeoplePage } from '../../src/features/college-admin/CollegePeoplePage.jsx';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/college/people']}>
        <CollegePeoplePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('College Admin — College People (Part B, BR-007 read-only)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders own-college roster, KPIs, tabs, and exposes zero Approve/Return/Create/Suspend actions', async () => {
    mockCollegeApi.getCollegePeople.mockResolvedValue({
      college: {
        collegeId: 1,
        code: 'CNCS',
        name: 'College of Natural and Computational Sciences',
        campus: 'Arat Kilo',
      },
      kpis: { students: 5, officersAndStaff: 12, active: 17, officesCovered: 7, totalActiveOffices: 8 },
      counts: { students: 5, officers: 12, departments: 3 },
      studentsByDepartment: [
        { departmentId: 1, department: 'Information Science', students: 3 },
        { departmentId: 2, department: 'Mathematics', students: 2 },
      ],
      filters: {
        departments: [{ departmentId: 1, name: 'Information Science' }],
        offices: [{ officeId: 10, title: 'College Library Office' }],
        years: [3, 4],
      },
      tab: 'students',
      items: [
        {
          userId: 12,
          fullName: 'Abebe Bekele Tadesse',
          email: 'abebe.bekele@aau.edu.et',
          photoUrl: null,
          studentNumber: 'UGR/0774/14',
          departmentName: 'Information Science',
          programName: 'Information Science',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
          yearClass: 4,
          academicStatus: 'ACTIVE',
          status: 'ACTIVE',
          clearanceSummary: { state: 'IN_REVIEW', clearedSteps: 3, totalSteps: 5, percent: 60 },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 15,
    });

    mockCollegeApi.getCollegePersonDetail.mockResolvedValue({
      userId: 12,
      personType: 'STUDENT',
      fullName: 'Abebe Bekele Tadesse',
      email: 'abebe.bekele@aau.edu.et',
      officePhone: null,
      photoUrl: null,
      status: 'ACTIVE',
      lastSignInAt: '2026-12-13T08:00:00Z',
      roleLabel: 'Student',
      staffCode: null,
      student: {
        studentNumber: 'UGR/0774/14',
        collegeCode: 'CNCS',
        collegeName: 'College of Natural and Computational Sciences',
        departmentName: 'Information Science',
        programName: 'Information Science',
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
        yearClass: 4,
        academicStatus: 'ACTIVE',
        clearanceSummary: { state: 'IN_REVIEW', clearedSteps: 3, totalSteps: 5, percent: 60 },
      },
      assignments: [],
    });

    renderPage();

    expect(await screen.findByRole('heading', { name: 'College people', level: 1 })).toBeTruthy();
    expect(await screen.findByText(/CNCS · College of Natural and Computational Sciences/i)).toBeTruthy();
    expect(screen.getByText('Officers & Staff')).toBeTruthy();
    expect(screen.getByText('Offices Covered')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Students/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Officers & staff/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Departments/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Manage office assignments/i }).getAttribute('href')).toBe(
      '/college/staff'
    );

    // BR-007 read-only: NO Approve, Return, Add user, Suspend, Deactivate, Change role, or Reset access buttons
    expect(screen.queryByRole('button', { name: /Approve/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Return/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add user/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Suspend/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change role/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Reset access/i })).toBeNull();

    // Clicking a student row opens the read-only Person summary drawer
    const studentNodes = await screen.findAllByText('Abebe Bekele Tadesse');
    fireEvent.click(studentNodes[0]);
    expect(await screen.findByText('Person summary')).toBeTruthy();
    expect(await screen.findByText(/Academic & clearance summary/i)).toBeTruthy();
    expect(mockCollegeApi.getCollegePersonDetail).toHaveBeenCalledWith(12);
  });
});
