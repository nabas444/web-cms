// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver;

const mockGetOfficeDashboard = vi.fn();

vi.mock('../../src/api/endpoints/office.js', () => ({
  getOfficeDashboard: (...args) => mockGetOfficeDashboard(...args),
}));

import { OfficeDashboardPage } from '../../src/features/office/OfficeDashboardPage.jsx';

function renderOfficeDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <OfficeDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('OfficeDashboardPage (work-queue-first, office-tailored, BR-028/BR-050)', () => {
  beforeEach(() => {
    mockGetOfficeDashboard.mockReset();
  });

  it('tailors Registrar labels, enforces BR-028/BR-050 gating on WAITING tasks, and places work queue first', async () => {
    mockGetOfficeDashboard.mockResolvedValue({
      office: { title: 'CNCS Registrar Office', officeTypeCode: 'REGISTRAR', scopeType: 'COLLEGE' },
      counts: { pending: 1, overdue: 0, resubmitted: 0, waiting: 2, decided: 5 },
      previewTasks: [
        {
          taskId: 501,
          referenceNo: '2026-UG-000501',
          studentName: 'Blen Kebede',
          studentNumber: 'UGR/1111/15',
          formName: 'Undergraduate Clearance',
          displayState: 'WAITING',
          canApprove: false,
          activatedAt: '2026-12-12T08:00:00.000Z',
        },
      ],
    });

    renderOfficeDashboard();

    expect(await screen.findByText('Awaiting Final Sign-Off')).toBeTruthy();
    expect(screen.getByText('Clearance requests awaiting action')).toBeTruthy();
    expect(screen.getByText('Waiting on Earlier Offices')).toBeTruthy();
    expect(screen.getByText('Sequential gating active')).toBeTruthy();
    expect(screen.queryByText(/BR-028|BR-050/i)).toBeNull();
    expect(screen.getByRole('link', { name: 'Completed records' })).toBeTruthy();

    // Waiting task must show Inspect (waiting) and zero Approve actions
    expect(screen.getByRole('link', { name: 'Inspect (waiting)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Approve/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Review & decide/i })).toBeNull();

    // Fix 1 + Fix 2: zero hard-coded relative deadlines or fabricated workload data
    expect(screen.queryByText(/Daily Registrar final sign-off & PDF issuance/i)).toBeNull();
    expect(screen.getByText(/No workload activity/i)).toBeTruthy();
  });

  it('tailors Kennedy Library labels and renders KEN-01 dual-scope queue breakdown', async () => {
    mockGetOfficeDashboard.mockResolvedValue({
      office: { title: 'Kennedy Library', officeTypeCode: 'LIBRARY', scopeType: 'CROSS_COLLEGE' },
      counts: { pending: 3, overdue: 1, resubmitted: 1, waiting: 0, decided: 9 },
      scopeBreakdown: { local: 1, crossCollege: 2 },
      previewTasks: [
        {
          taskId: 601,
          referenceNo: '2026-GR-000601',
          studentName: 'Mekdes Alemu',
          studentNumber: 'GSR/0412/15',
          formName: 'Graduate Clearance',
          displayState: 'PENDING',
          activatedAt: '2026-12-12T09:00:00.000Z',
        },
      ],
    });

    renderOfficeDashboard();

    expect(await screen.findByText('Awaiting Book & Asset Check')).toBeTruthy();
    expect(screen.getByText('Cleared by Library')).toBeTruthy();
    expect(screen.getByText(/Dual-scope queue breakdown \(KEN-01\)/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Review & decide/i })).toBeTruthy();
  });

  it('tailors Campus Police labels and renders My access log CTA', async () => {
    mockGetOfficeDashboard.mockResolvedValue({
      office: { title: 'Campus Police Office', officeTypeCode: 'CAMPUS_POLICE', scopeType: 'COLLEGE' },
      counts: { pending: 1, overdue: 0, resubmitted: 0, waiting: 0, decided: 4 },
      previewTasks: [],
    });

    renderOfficeDashboard();

    expect(await screen.findByText('Awaiting Lost ID Verification')).toBeTruthy();
    expect(screen.getByText('Verified by Campus Police')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'My access log' })).toBeTruthy();
  });
});
