// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminProposalsPage } from '../../src/features/system-admin/AdminProposalsPage.jsx';
import * as adminApi from '../../src/api/endpoints/admin.js';

vi.mock('../../src/api/endpoints/admin.js', () => ({
  listAdminProposals: vi.fn(),
  decideAdminProposal: vi.fn(),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminProposalsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AdminProposalsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminApi.listAdminProposals.mockResolvedValue({
      kpis: { pending: 1, approved: 2, declined: 0, openStudentReports: 1 },
      colleges: [{ collegeId: 1, code: 'CNCS', name: 'College of Natural and Computational Sciences' }],
      total: 1,
      page: 1,
      pageSize: 15,
      items: [
        {
          proposalId: 42,
          proposalType: 'STUDENT_REPORT',
          proposalTypeLabel: 'Student report',
          status: 'PENDING',
          collegeId: 1,
          collegeCode: 'CNCS',
          collegeName: 'College of Natural and Computational Sciences',
          targetUserId: 10,
          targetUserName: 'Emilia Student',
          targetUserEmail: 'Emilia.ugr-0074-16@aau.edu.et',
          targetStudentNumber: 'UGR/0074/16',
          category: 'WRONG_COLLEGE_OR_DEPARTMENT',
          reason: 'Department assignment needs verification.',
          proposedBy: 2,
          proposedByName: 'Robel Admin',
          createdAt: '2026-12-20T12:00:00.000Z',
        },
      ],
    });
    adminApi.decideAdminProposal.mockResolvedValue({ proposalId: 42, status: 'APPROVED' });
  });

  it('renders pending proposals, opens review dialog, and requires note on decline', async () => {
    const user = userEvent.setup();
    renderPage();

    expect((await screen.findAllByText('Emilia Student')).length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: 'Review' })[0]);

    expect(await screen.findByText('Student report #42')).toBeInTheDocument();

    // Clicking Decline without a note shows validation error
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(
      await screen.findByText(/Enter a short note explaining why this item is declined/i)
    ).toBeInTheDocument();
    expect(adminApi.decideAdminProposal).not.toHaveBeenCalled();

    // Clicking Mark resolved submits approval
    await user.click(screen.getByRole('button', { name: 'Mark resolved' }));
    await waitFor(() => {
      expect(adminApi.decideAdminProposal).toHaveBeenCalledWith(42, {
        decision: 'APPROVED',
        note: null,
      });
    });
  });
});
