// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WaitingRequestsCard } from '../../src/features/system-admin/WaitingRequestsCard.jsx';
import * as csvUtils from '../../src/design-system/utils/csvExport.js';

const SAMPLE_DATA = {
  scope: 'CURRENT',
  filters: { campus: 'ALL', collegeId: 'ALL' },
  totalPending: 5,
  totalOverdue: 2,
  items: [
    {
      officeTypeId: 3,
      officeTypeCode: 'LIBRARY',
      officeTypeTitle: 'Library',
      pendingCount: 3,
      overdueCount: 2,
      onTimeCount: 1,
      avgWaitingHours: 48.0,
      byCollege: [
        {
          collegeId: 1,
          collegeCode: 'CNCS',
          collegeName: 'College of Natural and Computational Sciences',
          campus: 'Arat Kilo',
          pendingCount: 2,
          overdueCount: 1,
          onTimeCount: 1,
          avgWaitingHours: 52.0,
        },
        {
          collegeId: 2,
          collegeCode: 'CSS',
          collegeName: 'College of Social Sciences',
          campus: '6 Kilo',
          pendingCount: 1,
          overdueCount: 1,
          onTimeCount: 0,
          avgWaitingHours: 40.0,
        },
      ],
    },
    {
      officeTypeId: 1,
      officeTypeCode: 'DEPARTMENT',
      officeTypeTitle: 'Department Office',
      pendingCount: 2,
      overdueCount: 0,
      onTimeCount: 2,
      avgWaitingHours: 6.5,
      byCollege: [
        {
          collegeId: 1,
          collegeCode: 'CNCS',
          collegeName: 'College of Natural and Computational Sciences',
          campus: 'Arat Kilo',
          pendingCount: 2,
          overdueCount: 0,
          onTimeCount: 2,
          avgWaitingHours: 6.5,
        },
      ],
    },
  ],
};

describe('WaitingRequestsCard ("Where requests are waiting")', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Current badge, horizontal bars with pending count, avg wait, overdue text label, college breakdown on click, and CSV export', () => {
    const csvSpy = vi.spyOn(csvUtils, 'downloadCsv').mockImplementation(() => {});

    render(<WaitingRequestsCard data={SAMPLE_DATA} />);

    expect(screen.getByText('Where requests are waiting')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByText('Library')).toBeInTheDocument();
    expect(screen.getByText('3 pending')).toBeInTheDocument();
    expect(screen.getByText('2.0d avg')).toBeInTheDocument();
    expect(screen.getByText('2 overdue')).toBeInTheDocument();
    expect(screen.getByText('Department Office')).toBeInTheDocument();
    expect(screen.getByText('2 pending')).toBeInTheDocument();
    expect(screen.getByText('6.5h avg')).toBeInTheDocument();

    // College breakdown hidden before click
    expect(screen.queryByText('CNCS')).not.toBeInTheDocument();

    // Click Library bar to expand college breakdown
    const libBtn = screen.getByRole('button', { name: /Library/i });
    expect(libBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(libBtn);
    expect(libBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('CNCS')).toBeInTheDocument();
    expect(screen.getByText('CSS')).toBeInTheDocument();
    expect(screen.getAllByText('1 overdue').length).toBe(2);

    // Export CSV uses safe downloadCsv
    const csvBtn = screen.getByRole('button', { name: /Export Where requests are waiting CSV/i });
    fireEvent.click(csvBtn);
    expect(csvSpy).toHaveBeenCalledTimes(1);
    expect(csvSpy.mock.calls[0][0]).toBe('aau-waiting-requests-by-office.csv');
    expect(csvSpy.mock.calls[0][2]).toHaveLength(2);
  });

  it('shows "No requests are waiting" when there are zero pending tasks', () => {
    render(
      <WaitingRequestsCard
        data={{ scope: 'CURRENT', filters: { campus: 'ALL', collegeId: 'ALL' }, totalPending: 0, totalOverdue: 0, items: [] }}
      />
    );

    expect(screen.getByText('Where requests are waiting')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByText('No requests are waiting')).toBeInTheDocument();
  });
});
