// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';

const mockAdminApi = vi.hoisted(() => ({
  listUsers: vi.fn(),
  getUserLookups: vi.fn(),
  getAdminUserDetail: vi.fn(),
  createAdminUser: vi.fn(),
  updateAdminUser: vi.fn(),
  changeAdminUserRole: vi.fn(),
  changeAdminUserStatus: vi.fn(),
  resendAdminUserInvite: vi.fn(),
  resetAdminUserAccess: vi.fn(),
  bulkAdminUserAction: vi.fn(),
  getUserExportUrl: vi.fn(() => '/api/v1/admin/users/export'),
  listImports: vi.fn(),
  inspectUserImport: vi.fn(),
  validateUserImport: vi.fn(),
  commitUserImport: vi.fn(),
  getImportBatchDetail: vi.fn(),
}));

const mockAuth = vi.hoisted(() => ({
  user: {
    userId: 1,
    fullName: 'Dr. Fikadu Tessema',
    email: 'fikadu.tessema@aau.edu.et',
    primaryRoleCode: 'ROLE_SYSTEM_ADMIN',
  },
}));

vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuth,
}));

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div style={{ width: 320, height: 220 }}>{children}</div>,
  };
});

import { AdminUsersPage } from '../../src/features/system-admin/AdminUsersPage.jsx';
import { AdminUserImportPage } from '../../src/features/system-admin/AdminUserImportPage.jsx';
import { AdminUserDetailPage } from '../../src/features/system-admin/AdminUserDetailPage.jsx';

function renderWithQuery(ui, initialEntries = ['/admin/users']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('System Admin User Management (Part A)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders KPIs, disables self-suspend, and requires a reason to suspend another user', async () => {
    mockAdminApi.getUserLookups.mockResolvedValue({
      colleges: [{ collegeId: 1, code: 'CNCS', name: 'CNCS', campus: 'Arat Kilo' }],
      departments: [],
      programs: [],
      offices: [],
      campuses: ['Arat Kilo'],
    });
    mockAdminApi.listUsers.mockResolvedValue({
      items: [
        {
          userId: 1,
          fullName: 'Dr. Fikadu Tessema',
          email: 'fikadu.tessema@aau.edu.et',
          status: 'ACTIVE',
          roleGroup: 'SYSTEM_ADMIN',
          roleLabel: 'System Administrator',
          collegeCode: null,
          officeTitle: null,
          campus: 'University-wide',
          lastSignInAt: '2026-12-13T10:00:00Z',
        },
        {
          userId: 12,
          fullName: 'Abebe Bekele Tadesse',
          email: 'abebe.bekele@aau.edu.et',
          status: 'ACTIVE',
          roleGroup: 'STUDENT',
          roleLabel: 'Student',
          collegeCode: 'CNCS',
          officeTitle: null,
          campus: 'Arat Kilo',
          lastSignInAt: '2026-12-12T10:00:00Z',
        },
      ],
      total: 2,
      page: 1,
      pageSize: 20,
      summary: {
        total: 2,
        active: 2,
        pendingInvite: 0,
        suspended: 0,
        deactivated: 0,
        roleBreakdown: [
          { name: 'Students', value: 1 },
          { name: 'System Admins', value: 1 },
        ],
      },
    });
    mockAdminApi.changeAdminUserStatus.mockResolvedValue({ userId: 12, status: 'SUSPENDED' });

    renderWithQuery(<AdminUsersPage />);

    expect(await screen.findByRole('heading', { name: 'User management', level: 1 })).toBeTruthy();
    expect(await screen.findByText(/Total Users/i)).toBeTruthy();
    expect(screen.getAllByText(/Pending Invite/i).length).toBeGreaterThan(0);

    // Self actions: Suspend, Deactivate & Change role must be disabled
    const selfBtn = screen.getByRole('button', { name: 'Actions for Dr. Fikadu Tessema' });
    fireEvent.click(selfBtn);
    expect(screen.getByRole('menuitem', { name: /Suspend/i }).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: /Deactivate/i }).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: /Change role/i }).disabled).toBe(true);
    fireEvent.click(selfBtn); // close self menu

    // Other user: Suspend opens dialog requiring a reason
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Abebe Bekele Tadesse' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Suspend/i }));

    const confirmBtn = await screen.findByRole('button', { name: /Confirm/i });
    fireEvent.click(confirmBtn);
    expect(await screen.findByText(/at least 3 characters/i)).toBeTruthy();
    expect(mockAdminApi.changeAdminUserStatus).not.toHaveBeenCalled();

    const reasonBox = screen.getByLabelText(/Reason/i);
    fireEvent.change(reasonBox, { target: { value: 'Temporary security review' } });
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(mockAdminApi.changeAdminUserStatus).toHaveBeenCalledWith(12, {
        status: 'SUSPENDED',
        reason: 'Temporary security review',
      })
    );
  });

  it('rejects .xlsm files and enforces System Admin confirmation checkbox in import preview', async () => {
    mockAdminApi.listImports.mockResolvedValue([]);
    mockAdminApi.inspectUserImport.mockResolvedValue({
      fileName: 'sample.csv',
      totalRows: 2,
      headers: ['role', 'full_name', 'email'],
      suggestedMapping: { role: 'role', fullName: 'full_name', email: 'email' },
      sampleRows: [{ role: 'SYSTEM_ADMIN', full_name: 'Admin Two', email: 'admin2@aau.edu.et' }],
      limits: { maxFileMb: 5, maxRows: 1000, allowedExtensions: ['.csv', '.xlsx'] },
    });
    mockAdminApi.validateUserImport.mockResolvedValue({
      batchId: 99,
      fileName: 'sample.csv',
      summary: { totalRows: 2, validCount: 1, warningCount: 0, errorCount: 1, systemAdminRowCount: 1 },
      requiresSystemAdminConfirm: true,
      rows: [
        {
          rowNo: 2,
          state: 'VALID',
          normalized: { roleGroup: 'SYSTEM_ADMIN', fullName: 'Admin Two', email: 'admin2@aau.edu.et' },
          errors: [],
          warnings: ['Creates a System Administrator account (explicit confirmation required).'],
        },
        {
          rowNo: 3,
          state: 'ERROR',
          normalized: { roleGroup: 'STUDENT', fullName: 'Bad User', email: 'bad@gmail.com' },
          errors: ['Email must end with @aau.edu.et'],
          warnings: [],
        },
      ],
    });
    mockAdminApi.commitUserImport.mockResolvedValue({
      batchId: 99,
      status: 'IMPORTED',
      created: 1,
      updated: 0,
      skipped: 0,
      failed: 1,
      errors: [{ rowNo: 3, email: 'bad@gmail.com', message: 'Email must end with @aau.edu.et' }],
    });

    renderWithQuery(<AdminUserImportPage />, ['/admin/users/import']);
    expect(await screen.findByText('Bulk import users')).toBeTruthy();

    // Reject .xlsm client-side
    const fileInput = screen.getByLabelText(/Spreadsheet file/i);
    const badFile = new File(['abc'], 'macro.xlsm', { type: 'application/vnd.ms-excel' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Only .csv and .xlsx files are accepted/i)).toBeTruthy();

    // Accept .csv and proceed through steps
    const goodFile = new File(['role,full_name,email\nSYSTEM_ADMIN,Admin Two,admin2@aau.edu.et'], 'sample.csv', {
      type: 'text/csv',
    });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    fireEvent.click(screen.getByRole('button', { name: /Next: Map columns/i }));

    expect(await screen.findByText(/2\. Map spreadsheet columns/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Run dry-run validation/i }));

    expect(await screen.findByText(/Email must end with @aau.edu.et/i)).toBeTruthy();

    // System Admin confirmation checkbox gates the confirm button
    const confirmImportBtn = screen.getByRole('button', { name: /Confirm & import 1 row/i });
    expect(confirmImportBtn.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/I explicitly confirm creating or updating/i));
    expect(confirmImportBtn.disabled).toBe(false);

    // Errors-only filter hides valid row
    fireEvent.click(screen.getByLabelText(/Errors only/i));
    expect(screen.queryByText('Admin Two')).toBeNull();
    expect(screen.getByText('Bad User')).toBeTruthy();
  });

  it('renders user detail page with Profile, Access, and Activity tabs without student clearance data (FR-017)', async () => {
    mockAdminApi.getAdminUserDetail.mockResolvedValue({
      userId: 12,
      fullName: 'Abebe Bekele Tadesse',
      email: 'abebe.bekele@aau.edu.et',
      phone: '+251911000101',
      status: 'ACTIVE',
      primaryRoleTitle: 'Student',
      studentProfile: {
        studentNumber: 'UGR/0774/14',
        collegeCode: 'CNCS',
        collegeName: 'College of Natural and Computational Sciences',
        campus: 'Arat Kilo',
        programName: 'Information Science',
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
        yearClass: 3,
        sponsorshipStatus: 'GOVERNMENT_SPONSORED',
        academicStatus: 'ACTIVE',
      },
      assignments: [
        {
          assignmentId: 1,
          roleCode: 'ROLE_STUDENT',
          roleTitle: 'Student',
          collegeName: 'CNCS',
          validFrom: '2026-09-01',
          status: 'ACTIVE',
        },
      ],
      activity: [
        {
          auditId: 50,
          action: 'USER_CREATED',
          actorName: 'Dr. Fikadu Tessema',
          createdAt: '2026-12-10T08:00:00Z',
        },
      ],
    });

    renderWithQuery(
      <Routes>
        <Route path="/admin/users/:userId" element={<AdminUserDetailPage />} />
      </Routes>,
      ['/admin/users/12']
    );

    expect(await screen.findByRole('heading', { name: 'Abebe Bekele Tadesse', level: 1 })).toBeTruthy();
    expect(screen.getAllByText('UGR/0774/14').length).toBeGreaterThan(0);
    expect(screen.queryByText(/clearance requests/i)).toBeNull();

    // Switch to Activity tab
    fireEvent.click(screen.getByRole('tab', { name: /Activity/i }));
    expect(await screen.findByText(/USER CREATED/i)).toBeTruthy();
  });
});
