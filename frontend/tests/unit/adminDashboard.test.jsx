// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

// Polyfill ResizeObserver for Recharts ResponsiveContainer in jsdom
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver;

const mockGetAdminDashboard = vi.fn();
const mockGetAdminWaitingQueues = vi.fn();

vi.mock('../../src/api/endpoints/admin.js', () => ({
  getAdminDashboard: (...args) => mockGetAdminDashboard(...args),
  getAdminWaitingQueues: (...args) => mockGetAdminWaitingQueues(...args),
}));

import { AdminDashboardPage } from '../../src/features/system-admin/AdminDashboardPage.jsx';
import { buildCsv } from '../../src/design-system/components/index.js';
import { useTheme } from '../../src/hooks/useTheme.js';

function ThemeProbe() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme}>
      theme:{theme}
    </button>
  );
}

function renderDashboard(initialUrl = '/admin') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <AdminDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AdminDashboardPage analytics experience (Fix 1 + Fix 2: live DB-driven)', () => {
  beforeEach(() => {
    mockGetAdminDashboard.mockReset();
    mockGetAdminWaitingQueues.mockReset();
    mockGetAdminWaitingQueues.mockResolvedValue({
      scope: 'CURRENT',
      filters: { campus: 'ALL', collegeId: 'ALL' },
      totalPending: 2,
      totalOverdue: 1,
      items: [
        {
          officeTypeId: 3,
          officeTypeCode: 'LIBRARY',
          officeTypeTitle: 'Library',
          pendingCount: 2,
          overdueCount: 1,
          onTimeCount: 1,
          avgWaitingHours: 36.0,
          byCollege: [
            {
              collegeId: 1,
              collegeCode: 'CNCS',
              collegeName: 'Natural Sciences',
              campus: 'Arat Kilo',
              pendingCount: 2,
              overdueCount: 1,
              onTimeCount: 1,
              avgWaitingHours: 36.0,
            },
          ],
        },
      ],
    });
    mockGetAdminDashboard.mockResolvedValue({
      period: {
        dateRange: '30d',
        from: '2026-11-21',
        to: '2026-12-20',
        timezone: 'Africa/Addis_Ababa',
        days: 30,
        isFullyFuture: false,
        trendLabel: 'vs previous 30 days',
      },
      filterOptions: {
        campuses: ['6 Kilo', 'Arat Kilo'],
        colleges: [
          { collegeId: 1, code: 'CNCS', name: 'Natural Sciences', campus: 'Arat Kilo' },
          { collegeId: 2, code: 'CSS', name: 'Social Sciences', campus: '6 Kilo' },
        ],
      },
      aggregates: {
        collegesActive: 16,
        activeUsers: 21,
        activeAdminsAndOfficers: 15,
        requestsCompleted: 3,
        requestsInReview: 2,
        indexedKnowledgeVersions: 1,
      },
      trends: {
        completed: {
          trendPct: null,
          trendDirection: 'up',
          trendState: 'new',
          trendLabel: 'vs previous 30 days',
        },
        usage: {
          trendPct: null,
          trendDirection: 'flat',
          trendState: 'none',
          trendLabel: null,
        },
      },
      topColleges: [],
      overallApprovalRate: null,
      approvalSplit: [],
      usageSeries: [],
      calendarEvents: [{ date: '2026-12-23', title: 'Academic calendar withdrawal deadline' }],
      health: {
        database: 'OK',
        emailAdapter: 'smtp',
        aiConfigured: true,
      },
    });
  });

  it('renders live DB aggregates, live filter options, New trend badge (no Infinity/NaN), and zero phantom names', async () => {
    renderDashboard();

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
    expect(await screen.findByText('Colleges')).toBeTruthy();
    expect(screen.getAllByText('AI Knowledge Docs').length).toBeGreaterThan(0);
    expect(screen.getByText('Completed Clearances')).toBeTruthy();
    expect(screen.getByText('Active Admins & Officers')).toBeTruthy();

    // Real "New" trend badge when previous period was 0 (never Infinity/NaN)
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByText('vs previous 30 days')).toBeTruthy();
    expect(screen.queryByText(/Infinity|\bNaN\b/)).toBeNull();

    // Campus options come live from API filterOptions (searchable combobox)
    const campusSelect = screen.getByLabelText('Filter by Campus');
    fireEvent.click(campusSelect);
    expect(screen.getByRole('option', { name: 'Arat Kilo' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: '5 Kilo (AAiT)' })).toBeNull();

    // Quick actions card is replaced by "Where requests are waiting" chart
    expect(screen.queryByText('Quick actions')).toBeNull();
    expect(await screen.findByText('Where requests are waiting')).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
    expect(screen.getByText('1 overdue')).toBeTruthy();

    // Ensure Pending Admin Approval & all phantom names are gone
    expect(screen.queryByText(/Pending Admin Approval/i)).toBeNull();
    for (const phantom of ['Dawit Bekele', 'Selamawit Girma', 'Tewodros Haile', 'Hanna Tesfaye', 'Mulugeta Assefa', 'AAU-CA-1042', '437']) {
      expect(screen.queryByText(new RegExp(phantom, 'i'))).toBeNull();
    }
  });

  it('validates custom date range inline, disables Apply until valid, and passes custom params on Apply', async () => {
    renderDashboard();
    await screen.findByText('Colleges');

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));

    const startInput = screen.getByLabelText('Custom start date');
    const endInput = screen.getByLabelText('Custom end date');
    const applyBtn = screen.getByRole('button', { name: 'Apply' });

    // Invalid: from > to disables Apply and shows inline alert
    fireEvent.change(startInput, { target: { value: '2026-12-20' } });
    fireEvent.change(endInput, { target: { value: '2026-12-01' } });
    expect(applyBtn.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/on or before/i);

    // Valid custom range enables Apply and triggers server query with ISO params
    fireEvent.change(startInput, { target: { value: '2026-12-01' } });
    fireEvent.change(endInput, { target: { value: '2026-12-15' } });
    expect(applyBtn.disabled).toBe(false);

    fireEvent.click(applyBtn);
    await screen.findByText('Colleges');
    expect(mockGetAdminDashboard).toHaveBeenLastCalledWith(
      { dateRange: 'custom', from: '2026-12-01', to: '2026-12-15' },
      expect.objectContaining({ signal: expect.anything() })
    );
  });

  it('shows ErrorState on API failure and never silently falls back to fake data', async () => {
    mockGetAdminDashboard.mockRejectedValueOnce(new Error('Database unavailable'));
    renderDashboard();

    expect(await screen.findByText(/Database unavailable/i)).toBeTruthy();
    expect(screen.queryByText('Dawit Bekele')).toBeNull();
  });

  it('toggles light and dark theme via useTheme and updates document attributes', () => {
    window.localStorage.removeItem('aau-cms-theme');
    render(<ThemeProbe />);
    const btn = screen.getByRole('button', { name: /theme:/i });
    expect(btn.textContent).toBe('theme:light');
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('serializes RFC-4180 CSV properly with quoting for commas and quotes', () => {
    const csv = buildCsv(
      [
        { key: 'name', label: 'College' },
        { key: 'rate', label: 'Rate (%)' },
      ],
      [{ name: 'AAiT, "5 Kilo"', rate: 93.4 }]
    );
    expect(csv).toBe('College,Rate (%)\r\n"AAiT, ""5 Kilo""",93.4');
  });
});
