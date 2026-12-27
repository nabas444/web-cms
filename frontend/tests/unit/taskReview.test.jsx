// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockOfficeApi = vi.hoisted(() => ({
  getTaskReview: vi.fn(),
  getReturnOptions: vi.fn(),
  approveTask: vi.fn(),
  returnTask: vi.fn(),
  verifyPaymentAndApprove: vi.fn(),
  returnPaymentEvidence: vi.fn(),
}));

vi.mock('../../src/api/endpoints/office.js', () => mockOfficeApi);

import { TaskReviewPage } from '../../src/features/office/TaskReviewPage.jsx';
import { selectComboboxOption } from '../helpers/selectOption.js';

function renderReview(initialPath = '/office/tasks/42') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/office/tasks/:taskId" element={<TaskReviewPage />} />
          <Route
            path="/office/tasks/:taskId/decided"
            element={<div data-testid="decided-screen">Decision recorded</div>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('TaskReviewPage (BR-028 gating, BR-029 return flow, approve flow)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('keeps Approve disabled when gated by earlier offices while allowing Return', async () => {
    mockOfficeApi.getTaskReview.mockResolvedValue({
      taskId: 42,
      requestId: 10,
      referenceNo: '2026-UG-000042',
      typeCode: 'UNDERGRAD',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'CWR/01/2015',
      taskStatus: 'WAITING',
      displayState: 'WAITING',
      roundNo: 1,
      officeTitle: 'Registrar Office',
      officeTypeCode: 'REGISTRAR',
      visibleFields: { full_name: 'Natnael Tesfaye' },
      precedingRoute: [
        { sequenceNo: 1, officeTitle: 'Department Office', state: 'APPROVED' },
        { sequenceNo: 3, officeTitle: 'College Library', state: 'PENDING' },
      ],
      checklist: [],
      documents: [],
      actions: {
        canApprove: false,
        canReturn: true,
        blockedReason:
          'Approval is disabled until all mandatory preceding offices approve (BR-028, BR-050).',
      },
    });
    mockOfficeApi.getReturnOptions.mockResolvedValue({ reasonCategories: [], correctItems: [] });

    renderReview();

    const approveBtn = await screen.findByRole('button', {
      name: /Approve & Complete Clearance/i,
    });
    const returnBtn = screen.getByRole('button', { name: /Return for correction/i });

    expect(approveBtn.disabled).toBe(true);
    expect(returnBtn.disabled).toBe(false);
    expect(
      screen.getByText(/Approval is disabled until all mandatory preceding offices approve/i)
    ).toBeTruthy();
  });

  it('validates BR-029 return reason and submits returnTask with selected correctable items', async () => {
    mockOfficeApi.getTaskReview.mockResolvedValue({
      taskId: 77,
      requestId: 22,
      referenceNo: '2026-UG-000077',
      typeCode: 'UNDERGRAD',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'CWR/01/2015',
      taskStatus: 'PENDING',
      displayState: 'PENDING',
      roundNo: 1,
      officeTitle: 'College Library Office',
      officeTypeCode: 'LIBRARY',
      visibleFields: { full_name: 'Mekdes Hailu' },
      precedingRoute: [],
      checklist: [{ checklistItemId: 1, label: 'Confirm no unreturned books', isOptional: false }],
      documents: [],
      actions: {
        canApprove: true,
        canReturn: true,
        blockedReason: null,
      },
    });
    mockOfficeApi.getReturnOptions.mockResolvedValue({
      reasonCategories: [{ categoryId: 3, label: 'Unreturned library item' }],
      correctItems: [
        { itemId: 101, label: 'Return overdue library books' },
        { itemId: 102, label: 'Upload updated library slip' },
      ],
    });
    mockOfficeApi.returnTask.mockResolvedValue({ requestStatus: 'RETURNED' });

    renderReview('/office/tasks/77');

    const returnBtn = await screen.findByRole('button', { name: /Return for correction/i });
    fireEvent.click(returnBtn);

    // Wait for correctable items to load inside the dialog
    const itemCheckbox = await screen.findByLabelText(/Upload updated library slip/i);

    // Attempting to submit without a written reason must trigger BR-029 validation
    fireEvent.click(screen.getByRole('button', { name: /Confirm return/i }));
    const errNotices = await screen.findAllByText(/written return reason is required/i);
    expect(errNotices.length).toBeGreaterThan(0);
    expect(mockOfficeApi.returnTask).not.toHaveBeenCalled();

    // Fill category, reason, internal note, and select DC-31 correctable item
    selectComboboxOption(screen.getByLabelText(/Return category/i), '3');
    fireEvent.change(screen.getByLabelText(/Reason shown to student/i), {
      target: { value: 'Two borrowed reference books are still overdue.' },
    });
    fireEvent.click(itemCheckbox);
    fireEvent.change(screen.getByLabelText(/Internal office note/i), {
      target: { value: 'Checked shelf ledger #14' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm return/i }));

    await waitFor(() => {
      expect(mockOfficeApi.returnTask).toHaveBeenCalledWith('77', {
        reasonCategoryId: 3,
        reason: 'Two borrowed reference books are still overdue.',
        internalNote: 'Checked shelf ledger #14',
        correctItemIds: [102],
      });
    });
    expect(await screen.findByTestId('decided-screen')).toBeTruthy();
  });

  it('approves an unblocked task and navigates to the decision confirmation screen', async () => {
    mockOfficeApi.getTaskReview.mockResolvedValue({
      taskId: 88,
      requestId: 30,
      referenceNo: '2026-UG-000088',
      typeCode: 'UNDERGRAD',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'CWR/01/2015',
      taskStatus: 'PENDING',
      displayState: 'PENDING',
      roundNo: 1,
      officeTitle: 'Department Office',
      officeTypeCode: 'DEPARTMENT',
      visibleFields: { full_name: 'Dawit Kebede' },
      precedingRoute: [],
      checklist: [],
      documents: [],
      actions: { canApprove: true, canReturn: true, blockedReason: null },
    });
    mockOfficeApi.approveTask.mockResolvedValue({
      requestStatus: 'IN_REVIEW',
      completed: false,
      requestId: 30,
    });

    renderReview('/office/tasks/88');

    const approveBtn = await screen.findByRole('button', { name: /^Approve$/i });
    expect(approveBtn.disabled).toBe(false);
    fireEvent.click(approveBtn);

    fireEvent.change(await screen.findByLabelText(/Internal office note/i), {
      target: { value: 'Lab key returned' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm approval/i }));

    await waitFor(() => {
      expect(mockOfficeApi.approveTask).toHaveBeenCalledWith('88', {
        internalNote: 'Lab key returned',
      });
    });
    expect(await screen.findByTestId('decided-screen')).toBeTruthy();
  });
});
