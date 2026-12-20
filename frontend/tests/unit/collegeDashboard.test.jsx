// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver;

const mockGetCollegeDashboard = vi.fn();

vi.mock('../../src/api/endpoints/college.js', () => ({
  getCollegeDashboard: (...args) => mockGetCollegeDashboard(...args),
}));

import { CollegeDashboardPage } from '../../src/features/college-admin/CollegeDashboardPage.jsx';

function renderCollegeDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CollegeDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('CollegeDashboardPage (BR-007, FR-017, own-college scope)', () => {
  beforeEach(() => {
    mockGetCollegeDashboard.mockReset();
    mockGetCollegeDashboard.mockResolvedValue({
      college: { collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences', campus: 'Arat Kilo' },
      counts: {
        inReview: 5,
        overdueTasks: 2,
        returned: 1,
        completed: 12,
        newRecords: 1,
      },
      officePerformance: [
        { officeId: 11, title: 'Department Office', pending: 2, overdue: 1, approved: 8 },
        { officeId: 12, title: 'Library Office', pending: 3, overdue: 1, approved: 6 },
      ],
      recentRecords: [
        {
          recordId: 77,
          referenceNo: '2026-UG-000077',
          studentName: 'Sara Hassan',
          formName: 'Undergraduate Clearance',
          recordState: 'NEW',
          createdAt: '2026-12-12T10:00:00.000Z',
        },
      ],
    });
  });

  it('shows own-college KPIs, charts, supervision tabs, calendar, and enforces BR-007 (no Approve/Return or platform health)', async () => {
    renderCollegeDashboard();

    expect(
      await screen.findByRole('heading', {
        name: /College of Natural and Computational Sciences \(CNCS\)/i,
      })
    ).toBeTruthy();

    // Scoped KPIs (real counts only — zero fabricated avgHours)
    expect(screen.getByText('Students in Clearance')).toBeTruthy();
    expect(screen.getByText('Overdue Tasks')).toBeTruthy();
    expect(screen.getByText('Completed Clearances')).toBeTruthy();
    expect(screen.getByText('Returned Requests')).toBeTruthy();
    expect(screen.queryByText('Avg. Clearance Time')).toBeNull();
    expect(screen.queryByText(/Estimated office turnaround/i)).toBeNull();
    expect(screen.queryByText(/Registrar completed record filing batch/i)).toBeNull();

    // Distinct charts & calendar
    expect(screen.getByText(/Clearance Progress by Office/i)).toBeTruthy();
    expect(screen.getByText('College Requests Over Time')).toBeTruthy();
    expect(screen.getByText('College Deadlines')).toBeTruthy();

    // BR-007: zero Approve/Return action buttons, zero System Admin platform health panels
    expect(screen.queryByRole('button', { name: /^Approve$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Return$/i })).toBeNull();
    expect(screen.queryByLabelText('Platform service health')).toBeNull();
    expect(screen.queryByText(/AI Knowledge Docs/i)).toBeNull();

    // Tab switching between Office Queues and New Records to File
    expect(screen.getAllByText('Department Office').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: /New Records to File/i }));
    expect(screen.getAllByText('2026-UG-000077').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sara Hassan').length).toBeGreaterThan(0);
  });
});
