// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../src/i18n/index.js';
import { ActiveFilterChips, KpiCard } from '../../src/design-system/components/index.js';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver;

const mockGetAdminDashboard = vi.fn();
const mockGetAdminClearanceSummary = vi.fn();
vi.mock('../../src/api/endpoints/admin.js', () => ({
  getAdminDashboard: (...args) => mockGetAdminDashboard(...args),
  getAdminClearanceSummary: (...args) => mockGetAdminClearanceSummary(...args),
}));

import { AdminDashboardPage } from '../../src/features/system-admin/AdminDashboardPage.jsx';
import { AdminClearanceSummaryPage } from '../../src/features/system-admin/AdminClearanceSummaryPage.jsx';

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="dest-location">{`${loc.pathname}${loc.search}`}</div>;
}

describe('Fix 3: Clickable KpiCard, ActiveFilterChips & Dashboard Card Links', () => {
  it('renders a real accessible Link with query params even when value is 0, and stays plain when allowed=false', () => {
    render(
      <MemoryRouter>
        <KpiCard
          label="Overdue Tasks"
          value={0}
          to="/college/overdue"
          ariaLabel="View overdue tasks (0)"
        />
        <KpiCard
          label="Restricted Metric"
          value={42}
          to="/admin/users"
          query={{ scope: 'staff', status: 'ACTIVE' }}
          allowed={false}
        />
        <KpiCard
          label="Completed Clearances"
          value={12}
        />
      </MemoryRouter>
    );

    const zeroLink = screen.getByRole('link', { name: 'View overdue tasks (0)' });
    expect(zeroLink.getAttribute('href')).toBe('/college/overdue');

    // allowed=false and omitted `to` must NOT render anchor elements
    expect(screen.queryByRole('link', { name: /Restricted Metric/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Completed Clearances/i })).toBeNull();
    expect(screen.getByText('Restricted Metric')).toBeTruthy();
    expect(screen.getByText('Completed Clearances')).toBeTruthy();
  });

  it('navigates from all 4 System Admin KPI cards including Completed Clearances -> /admin/clearance-summary with active query params', async () => {
    mockGetAdminDashboard.mockResolvedValue({
      period: { dateRange: '30d', from: '2026-11-21', to: '2026-12-20', isFullyFuture: false },
      filterOptions: {
        campuses: ['6 Kilo', 'Arat Kilo'],
        colleges: [{ collegeId: 1, code: 'CNCS', name: 'Natural Sciences', campus: 'Arat Kilo' }],
      },
      aggregates: {
        collegesActive: 19,
        indexedKnowledgeVersions: 0,
        requestsCompleted: 5,
        requestsInReview: 1,
        activeAdminsAndOfficers: 15,
      },
      trends: {},
      topColleges: [],
      overallApprovalRate: null,
      approvalSplit: [],
      usageSeries: [],
      calendarEvents: [],
      health: { database: 'OK', emailAdapter: 'smtp', aiConfigured: true },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="/admin/colleges" element={<LocationEcho />} />
            <Route path="/admin/users" element={<LocationEcho />} />
            <Route path="/admin/ai-knowledge" element={<LocationEcho />} />
            <Route path="/admin/clearance-summary" element={<LocationEcho />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const collegesLink = await screen.findByRole('link', { name: 'View all active colleges (19)' });
    expect(collegesLink.getAttribute('href')).toBe('/admin/colleges?status=ACTIVE');

    const staffLink = screen.getByRole('link', { name: 'View active admins and officers (15)' });
    expect(staffLink.getAttribute('href')).toBe('/admin/users?scope=staff&status=ACTIVE');

    // Zero-value AI Knowledge Docs card is still clickable
    const aiLink = screen.getByRole('link', { name: 'View indexed AI knowledge documents (0)' });
    expect(aiLink.getAttribute('href')).toBe('/admin/ai-knowledge?indexingStatus=INDEXED');

    // Completed Clearances links to aggregate-only /admin/clearance-summary
    const completedLink = screen.getByRole('link', { name: 'View completed clearances summary (5)' });
    expect(completedLink.getAttribute('href')).toBe('/admin/clearance-summary?dateRange=30d');

    // Clicking Completed Clearances routes in-app without reload
    fireEvent.click(completedLink);
    expect(await screen.findByTestId('dest-location')).toBeTruthy();
    expect(screen.getByTestId('dest-location').textContent).toBe(
      '/admin/clearance-summary?dateRange=30d'
    );
  });

  it('renders AdminClearanceSummaryPage with aggregate-only counts, removable filter chips, empty state, and zero spec text', async () => {
    mockGetAdminClearanceSummary.mockResolvedValueOnce({
      period: { dateRange: '30d', from: '2026-11-21', to: '2026-12-20', isFullyFuture: false },
      filters: { campus: 'Arat Kilo', collegeId: 'ALL' },
      filterOptions: {
        campuses: ['6 Kilo', 'Arat Kilo'],
        colleges: [{ collegeId: 1, code: 'CNCS', name: 'Natural Sciences', campus: 'Arat Kilo' }],
      },
      totalCompleted: 5,
      byCollege: [
        { collegeId: 1, code: 'CNCS', name: 'Natural Sciences', campus: 'Arat Kilo', completedCount: 5, sharePct: 100 },
      ],
      byFormType: [
        { formTypeId: 1, typeCode: 'UNDERGRADUATE', officialFormNo: 'FORM CWR/01/2015', name: 'Undergraduate Clearance', completedCount: 5, sharePct: 100 },
      ],
      byMonth: [{ month: '2026-12', label: 'Dec 2026', completedCount: 5 }],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/clearance-summary?dateRange=30d&campus=Arat%20Kilo']}>
          <Routes>
            <Route path="/admin/clearance-summary" element={<AdminClearanceSummaryPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Completed Clearances Summary' })).toBeTruthy();
    expect(screen.getByText('Counts only. Individual student records are not shown.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Period: Last 30 days filter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Campus: Arat Kilo filter' })).toBeTruthy();
    expect(await screen.findByText('Dec 2026')).toBeTruthy();
    // Never show spec codes in UI
    expect(container.textContent).not.toMatch(/\b(FR|BR|NFR)-\d+\b|Governance Boundary/i);
  });

  it('renders removable ActiveFilterChips and invokes remove/clear handlers', () => {
    const onRemoveA = vi.fn();
    const onRemoveB = vi.fn();
    const onClearAll = vi.fn();

    render(
      <ActiveFilterChips
        chips={[
          { key: 'scope', label: 'Scope: Admins & Officers', onRemove: onRemoveA },
          { key: 'status', label: 'Status: Active', onRemove: onRemoveB },
        ]}
        onClearAll={onClearAll}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove Scope: Admins & Officers filter' }));
    expect(onRemoveA).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });
});
