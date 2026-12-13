// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

vi.mock('../../src/api/endpoints/admin.js', () => ({
  getAdminDashboard: (...args) => mockGetAdminDashboard(...args),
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

function renderDashboard() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AdminDashboardPage analytics experience', () => {
  beforeEach(() => {
    mockGetAdminDashboard.mockReset();
    mockGetAdminDashboard.mockResolvedValue({
      aggregates: {
        collegesActive: 6,
        activeUsers: 24,
        requestsCompleted: 184,
        indexedKnowledgeVersions: 9,
      },
      health: {
        database: 'ok',
        emailAdapter: 'smtp',
        aiConfigured: true,
      },
    });
  });

  it('renders AAU KPI labels, live aggregates, charts, table, calendar, and omits EduSchool labels', async () => {
    renderDashboard();

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
    expect(await screen.findByText('Colleges')).toBeTruthy();
    expect(screen.getAllByText('AI Knowledge Docs').length).toBeGreaterThan(0);
    expect(screen.getByText('Completed Clearances')).toBeTruthy();
    expect(screen.getByText('Active Admins & Officers')).toBeTruthy();

    // Ensure no EduSchool wording leaked in
    expect(screen.queryByText(/EduSchool/i)).toBeNull();
    expect(screen.queryByText(/Total Devices/i)).toBeNull();

    // Live health indicators & FR-017 governance boundary preserved
    expect(screen.getByText('smtp')).toBeTruthy();
    expect(screen.getByText(/System Governance Boundary \(FR-017\)/i)).toBeTruthy();

    // Charts and Calendar titles rendered
    expect(screen.getByText(/Top 5 College Performance/i)).toBeTruthy();
    expect(screen.getByText('Overall Clearance Rate')).toBeTruthy();
    expect(screen.getByText(/Portal & AI Usage/i)).toBeTruthy();
    expect(screen.getByText('Pending Admin Approval')).toBeTruthy();
    expect(screen.getByText('Calendar')).toBeTruthy();
  });

  it('toggles light and dark theme via useTheme and updates document attributes', () => {
    window.localStorage.removeItem('aau-cms-theme');
    render(<ThemeProbe />);
    const btn = screen.getByRole('button', { name: /theme:/i });
    expect(btn.textContent).toBe('theme:light');
    expect(document.documentElement.dataset.theme).toBe('light');

    fireEvent.click(btn);
    expect(btn.textContent).toBe('theme:dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Restore light default for remaining tests
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('shows empty states when custom date range is invalid and recovers on Reset', async () => {
    renderDashboard();
    await screen.findByText('Pending Admin Approval');

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));

    const startInput = screen.getByLabelText('Custom start date');
    const endInput = screen.getByLabelText('Custom end date');
    fireEvent.change(startInput, { target: { value: '2026-12-20' } });
    fireEvent.change(endInput, { target: { value: '2026-12-01' } });

    expect(screen.getByText('No college performance records')).toBeTruthy();
    expect(screen.getByText('No modality data')).toBeTruthy();
    expect(screen.getByText('No usage activity')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(screen.queryByText('No college performance records')).toBeNull();
  });

  it('filters table by campus, searches, updates approval status, and navigates calendar months', async () => {
    renderDashboard();
    await screen.findByText('Dawit Bekele');

    // Filter by campus 5 Kilo (AAiT)
    fireEvent.change(screen.getByLabelText('Filter by Campus'), {
      target: { value: '5 Kilo (AAiT)' },
    });
    expect(screen.getByText('Dawit Bekele')).toBeTruthy();
    expect(screen.queryByText('Tewodros Haile')).toBeNull();

    // Search within table
    const search = screen.getByLabelText('Search pending admin approvals');
    fireEvent.change(search, { target: { value: 'AAU-CA-1042' } });
    expect(screen.getByText('Dawit Bekele')).toBeTruthy();

    // Approve via quick button
    const approveBtn = screen.getByLabelText('Approve Dawit Bekele');
    fireEvent.click(approveBtn);
    const statusSelect = screen.getByLabelText('Change approval status for Dawit Bekele');
    expect(statusSelect.value).toBe('Approved');

    // Calendar month navigation
    const calendar = screen.getByLabelText('Clearance schedule calendar');
    const initialMonth = within(calendar).getByText(/\w+ \d{4}/).textContent;
    fireEvent.click(within(calendar).getByLabelText('Next month'));
    const nextMonth = within(calendar).getByText(/\w+ \d{4}/).textContent;
    expect(nextMonth).not.toBe(initialMonth);
    fireEvent.click(within(calendar).getByRole('button', { name: 'Today' }));
    expect(within(calendar).getByText(/\w+ \d{4}/).textContent).toBe(initialMonth);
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
