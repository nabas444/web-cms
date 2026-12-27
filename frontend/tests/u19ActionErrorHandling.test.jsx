// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockRemindOffice = vi.fn();
const mockListOverdueTasks = vi.fn();
const mockGetCollegeRecord = vi.fn();
const mockMarkRecordFiled = vi.fn();
const mockGetNextTask = vi.fn();

vi.mock('../src/api/endpoints/college.js', () => ({
  listOverdueTasks: (...a) => mockListOverdueTasks(...a),
  remindOffice: (...a) => mockRemindOffice(...a),
  getCollegeRecord: (...a) => mockGetCollegeRecord(...a),
  markRecordFiled: (...a) => mockMarkRecordFiled(...a),
  getCollegeRequest: vi.fn(),
  listCollegeStaff: vi.fn(),
  reassignTask: vi.fn(),
}));

vi.mock('../src/api/endpoints/office.js', () => ({
  getNextTask: (...a) => mockGetNextTask(...a),
}));

import { CollegeOverduePage } from '../src/features/college-admin/CollegeOverduePage.jsx';
import { CollegeRecordDetailPage } from '../src/features/college-admin/CollegeRecordDetailPage.jsx';
import { DecisionRecordedPage } from '../src/features/office/DecisionRecordedPage.jsx';

function wrapWithProviders(ui, initialRoute = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('U19 — Async UI actions show clear error banners on API failure (never fail silently)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('CollegeOverduePage shows error banner when Remind returns 500', async () => {
    mockListOverdueTasks.mockResolvedValue([
      {
        taskId: 7,
        requestId: 3,
        referenceNo: '2026-UG-000003',
        studentName: 'Test Student',
        officeTitle: 'CNCS Library',
        overdueAt: '2026-12-20T10:00:00.000Z',
        isCrossCollege: false,
        canReassign: false,
      },
    ]);
    mockRemindOffice.mockRejectedValue(new Error('Server error sending reminder'));

    wrapWithProviders(<CollegeOverduePage />);
    const [btn] = await screen.findAllByRole('button', { name: /^Remind$/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByText(/Server error sending reminder/i)).toBeTruthy();
    });
  });

  it('CollegeRecordDetailPage shows error banner when Mark as filed returns 500', async () => {
    mockGetCollegeRecord.mockResolvedValue({
      recordId: 12,
      referenceNo: '2026-UG-000012',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'FORM CWR/01/2015',
      recordState: 'NEW',
      requestStatus: 'COMPLETED',
      studentName: 'Test Student',
      studentNumber: 'UGR/0074/16',
      completedAt: '2026-12-20T10:00:00.000Z',
      pdfUrl: '/api/v1/requests/12/completion/pdf',
    });
    mockMarkRecordFiled.mockRejectedValue(new Error('Filing service failed (500)'));

    wrapWithProviders(
      <Routes>
        <Route path="/college/records/:recordId" element={<CollegeRecordDetailPage />} />
      </Routes>,
      '/college/records/12'
    );

    const btn = await screen.findByRole('button', { name: /Mark as filed/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByText(/Filing service failed \(500\)/i)).toBeTruthy();
    });
  });

  it('DecisionRecordedPage shows error banner when Open next pending task fails', async () => {
    mockGetNextTask.mockRejectedValue(new Error('Queue endpoint unavailable'));

    wrapWithProviders(<DecisionRecordedPage />);
    const btn = screen.getByRole('button', { name: /Open next pending task/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByText(/Queue endpoint unavailable/i)).toBeTruthy();
    });
  });
});
