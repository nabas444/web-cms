// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';

const mockAuditApi = vi.hoisted(() => ({
  getMyActivitySummary: vi.fn(),
  listMyActivity: vi.fn(),
  getMyActivityExportUrl: vi.fn(() => '/api/v1/me/activity/export'),
  getGlobalAuditOverview: vi.fn(),
  listGlobalAudit: vi.fn(),
  getGlobalAuditDetail: vi.fn(),
  getGlobalAuditExportUrl: vi.fn(() => '/api/v1/admin/audit/export'),
}));

const mockAdminApi = vi.hoisted(() => ({
  listColleges: vi.fn(),
}));

const mockAuthState = vi.hoisted(() => ({
  user: {
    userId: 10,
    fullName: 'Abebe Bekele',
    primaryRoleCode: 'ROLE_STUDENT',
    homePath: '/student',
  },
}));

vi.mock('../../src/api/endpoints/audit.js', () => mockAuditApi);
vi.mock('../../src/api/endpoints/admin.js', () => mockAdminApi);
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div style={{ width: 320, height: 200 }}>{children}</div>,
  };
});

import { MyActivityPage } from '../../src/features/shared/MyActivityPage.jsx';
import { AdminAuditPage } from '../../src/features/system-admin/AdminAuditPage.jsx';

function renderWithQuery(ui, initialEntry) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Part 2: My Activity & Global Audit Log UI', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders Student My Activity as a lighter Timeline with NO DataTable and NO CSV export', async () => {
    mockAuthState.user = {
      userId: 10,
      fullName: 'አበበ በቀለ ታደሰ (Abebe Bekele)',
      primaryRoleCode: 'ROLE_STUDENT',
      homePath: '/student',
    };
    mockAuditApi.getMyActivitySummary.mockResolvedValue({
      kpis: { signIns30d: 4, lastSignInAt: '2026-12-14T08:00:00Z', actionsThisMonth: 6, totalEvents: 6 },
      chart: [{ date: '2026-12-14', label: '12-14', events: 2, signIns: 1 }],
    });
    mockAuditApi.listMyActivity.mockResolvedValue({
      items: [
        {
          auditId: 1,
          auditRef: 'AUD-2026-000001',
          occurredAt: '2026-12-14T08:00:00Z',
          action: 'AUTH_SIGN_IN',
          label: 'Signed in',
          category: 'AUTH',
          tone: 'success',
          outcome: 'SUCCESS',
          browserSummary: 'Chrome on Windows',
          summary: null,
        },
      ],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });

    renderWithQuery(<MyActivityPage />, '/my-activity');

    await waitFor(() => {
      expect(screen.getByText('Signed in')).toBeTruthy();
      expect(screen.getByText('Chrome on Windows')).toBeTruthy();
    });

    // No table and no Export CSV button for Students
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: /Export CSV/i })).toBeNull();
  });

  it('renders Officer My Activity with Table/Timeline switch and CSV export', async () => {
    mockAuthState.user = {
      userId: 20,
      fullName: 'Caaltuu Gammachuu Bultoo',
      primaryRoleCode: 'ROLE_LIBRARY_OFFICER',
      homePath: '/office',
    };
    mockAuditApi.getMyActivitySummary.mockResolvedValue({
      kpis: { signIns30d: 12, lastSignInAt: '2026-12-14T09:00:00Z', actionsThisMonth: 28, totalEvents: 40 },
      chart: [],
    });
    mockAuditApi.listMyActivity.mockResolvedValue({
      items: [
        {
          auditId: 2,
          auditRef: 'AUD-2026-000002',
          occurredAt: '2026-12-14T09:00:00Z',
          action: 'TASK_APPROVED',
          label: 'Approved clearance step',
          category: 'WORKFLOW',
          tone: 'success',
          outcome: 'SUCCESS',
          browserSummary: null,
          summary: 'Ref 2026-UG-000012',
        },
      ],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });

    renderWithQuery(<MyActivityPage />, '/my-activity');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Export CSV/i })).toBeTruthy();
      expect(screen.getAllByText('Approved clearance step').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders System Admin Global Audit Log with 4 tabs, Permanent ledger banner, long Amharic/Oromo names, and detail drawer', async () => {
    mockAuthState.user = {
      userId: 1,
      fullName: 'Dr. Fikadu Tessema',
      primaryRoleCode: 'ROLE_SYSTEM_ADMIN',
      homePath: '/admin',
    };
    mockAdminApi.listColleges.mockResolvedValue([
      { collegeId: 1, code: 'CNCS', name: 'CNCS' },
    ]);
    mockAuditApi.getGlobalAuditOverview.mockResolvedValue({
      retentionNotice: 'Permanent append-only ledger.',
      kpis: { signInsToday: 5, failedSignInsToday: 2, activeUsersToday: 4, changesToday: 9, totalEvents: 120 },
      charts: { signInsOverTime: [{ date: '2026-12-14', label: '12-14', signIns: 5, failedSignIns: 2 }] },
    });
    mockAuditApi.listGlobalAudit.mockResolvedValue({
      items: [
        {
          auditId: 99,
          auditRef: 'AUD-2026-000099',
          occurredAt: '2026-12-14T10:00:00Z',
          actorName: 'ዶ/ር ፍቃዱ ተሰማ (Dr. Fikadu Tessema Wolde)',
          actorRoleCode: 'ROLE_SYSTEM_ADMIN',
          collegeCode: 'GLOBAL',
          action: 'AUTH_SIGN_IN',
          label: 'Signed in',
          category: 'AUTH',
          tone: 'success',
          outcome: 'SUCCESS',
          entityType: 'AUTH_SESSION',
          browserSummary: 'Chrome on Windows',
          maskedIp: '196.188.45.0',
          summary: null,
        },
      ],
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
    });
    mockAuditApi.getGlobalAuditDetail.mockResolvedValue({
      auditId: 99,
      auditRef: 'AUD-2026-000099',
      occurredAt: '2026-12-14T10:00:00Z',
      actorName: 'ዶ/ር ፍቃዱ ተሰማ (Dr. Fikadu Tessema Wolde)',
      actorEmail: 'fikadu@aau.edu.et',
      actorRoleCode: 'ROLE_SYSTEM_ADMIN',
      collegeCode: 'GLOBAL',
      action: 'AUTH_SIGN_IN',
      label: 'Signed in',
      tone: 'success',
      outcome: 'SUCCESS',
      entityType: 'AUTH_SESSION',
      browserSummary: 'Chrome on Windows',
      maskedIp: '196.188.45.0',
      reason: null,
      before: null,
      after: null,
      detail: { outcome: 'SUCCESS' },
    });

    renderWithQuery(<AdminAuditPage />, '/admin/audit');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /About audit records/i })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Global activity' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Sign-ins' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Changes' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'My activity' })).toBeTruthy();
      expect(screen.getAllByText(/ዶ\/ር ፍቃዱ ተሰማ/).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /About audit records/i }));
    expect(screen.getByText(/Audit records are permanent and cannot be edited or deleted/i)).toBeTruthy();

    // Click row to open detail drawer showing Masked IP & Browser
    fireEvent.click(screen.getAllByText(/ዶ\/ር ፍቃዱ ተሰማ/)[0]);
    await waitFor(() => {
      expect(screen.getByText('Masked IP')).toBeTruthy();
      expect(screen.getByText('196.188.45.0')).toBeTruthy();
    });
  });

  it('renders empty and error states cleanly on Global Audit Log', async () => {
    mockAdminApi.listColleges.mockResolvedValue([]);
    mockAuditApi.getGlobalAuditOverview.mockRejectedValueOnce(new Error('Audit overview unavailable'));
    mockAuditApi.listGlobalAudit.mockResolvedValue({
      items: [],
      pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
    });

    renderWithQuery(<AdminAuditPage />, '/admin/audit');

    await waitFor(() => {
      expect(screen.getByText('Audit overview unavailable')).toBeTruthy();
      expect(screen.getByText('No matching audit events')).toBeTruthy();
    });
  });
});
