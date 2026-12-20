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

describe('AdminDashboardPage analytics experience (Fix 1: zero phantom data)', () => {
  beforeEach(() => {
    mockGetAdminDashboard.mockReset();
    mockGetAdminDashboard.mockResolvedValue({
      aggregates: {
        collegesActive: 16,
        activeUsers: 4,
        requestsCompleted: 0,
        requestsInReview: 0,
        indexedKnowledgeVersions: 1,
      },
      health: {
        database: 'OK',
        emailAdapter: 'smtp',
        aiConfigured: true,
      },
    });
  });

  it('renders live DB aggregates, removes Pending Admin Approval and all phantom names, and omits fake trends', async () => {
    renderDashboard();

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeTruthy();
    expect(await screen.findByText('Colleges')).toBeTruthy();
    expect(screen.getAllByText('AI Knowledge Docs').length).toBeGreaterThan(0);
    expect(screen.getByText('Completed Clearances')).toBeTruthy();
    expect(screen.getByText('Active Admins & Officers')).toBeTruthy();

    // Ensure Pending Admin Approval widget and ALL phantom names/IDs are completely gone
    expect(screen.queryByText(/Pending Admin Approval/i)).toBeNull();
    for (const phantom of [
      'Dawit Bekele',
      'Selamawit Girma',
      'Tewodros Haile',
      'Hanna Tesfaye',
      'Mulugeta Assefa',
      'Blen Kebede',
      'Robel Negash',
      'Rahel Solomon',
      'AAU-CA-1042',
      'AAU-OF-2189',
      '437',
      'EduSchool',
      'Total Devices',
      'vs last month',
    ]) {
      expect(screen.queryByText(new RegExp(phantom, 'i'))).toBeNull();
    }

    // Live health indicators & FR-017 governance boundary preserved
    expect(screen.getByText('smtp')).toBeTruthy();
    expect(screen.getByText(/System Governance Boundary \(FR-017\)/i)).toBeTruthy();

    // Charts show honest empty states when API returns no series
    expect(screen.getByText('No college performance records')).toBeTruthy();
    expect(screen.getByText('No modality data')).toBeTruthy();
    expect(screen.getByText('No usage activity')).toBeTruthy();
    expect(screen.getByText('Calendar')).toBeTruthy();
  });

  it('shows ErrorState on API failure and never silently falls back to fake data', async () => {
    mockGetAdminDashboard.mockRejectedValueOnce(new Error('Database unavailable'));
    renderDashboard();

    expect(await screen.findByText(/Database unavailable/i)).toBeTruthy();
    expect(screen.queryByText('Dawit Bekele')).toBeNull();
    expect(screen.queryByText('Pending Admin Approval')).toBeNull();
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

  it('navigates calendar months with no fake scheduled events', async () => {
    renderDashboard();

    const calendar = await screen.findByLabelText('Clearance schedule calendar');
    const initialMonth = within(calendar).getByText(/\w+ \d{4}/).textContent;
    fireEvent.click(within(calendar).getByLabelText('Next month'));
    const nextMonth = within(calendar).getByText(/\w+ \d{4}/).textContent;
    expect(nextMonth).not.toBe(initialMonth);
    fireEvent.click(within(calendar).getByRole('button', { name: 'Today' }));
    expect(within(calendar).getByText(/\w+ \d{4}/).textContent).toBe(initialMonth);
    expect(screen.queryByText(/Weekly Registrar clearance audit/i)).toBeNull();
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
