// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockReqApi = vi.hoisted(() => ({
  getMyRequest: vi.fn(),
  getMyPayments: vi.fn().mockResolvedValue([]),
  cancelRequest: vi.fn(),
}));

vi.mock('../../src/api/endpoints/requests.js', () => mockReqApi);

import { RequestDetailPage } from '../../src/features/student/RequestDetailPage.jsx';

describe('RequestDetailPage (progress ring + visual office timeline + return callout)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders progress ring, office step timeline, and highlighted return reason callout', async () => {
    mockReqApi.getMyRequest.mockResolvedValue({
      requestId: 55,
      referenceNo: '2026-UG-000055',
      typeCode: 'UNDERGRAD',
      formName: 'Undergraduate Clearance',
      formNoLabel: 'FORM CWR/01/2015',
      status: 'RETURNED',
      nextStep: 'Fix flagged library items and resubmit.',
      updatedAt: '2026-12-12T10:00:00Z',
      returnInfo: {
        officeTitle: 'College Library Office',
        reason: 'Please return one overdue reference textbook before approval.',
      },
      route: [
        { sequenceNo: 1, officeTitle: 'Department Office', roleTitle: 'Department Head', state: 'APPROVED', decidedAt: '2026-12-10T09:00:00Z' },
        { sequenceNo: 2, officeTitle: 'College Library Office', roleTitle: 'Librarian', state: 'RETURNED', decidedAt: '2026-12-11T14:00:00Z' },
        { sequenceNo: 3, officeTitle: 'Registrar Office', roleTitle: 'Registrar', state: 'WAITING', decidedAt: null },
      ],
      fields: [],
      fieldData: {},
      documents: [],
      history: [],
      actions: { canResubmit: true, canCancel: false },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/student/requests/55']}>
          <Routes>
            <Route path="/student/requests/:requestId" element={<RequestDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('33%')).toBeTruthy();
    expect(screen.getByText('1/3 cleared')).toBeTruthy();
    expect(screen.getByText('1. Department Office')).toBeTruthy();
    expect(screen.getByText('2. College Library Office')).toBeTruthy();
    expect(screen.getByText('3. Registrar Office')).toBeTruthy();
    expect(
      screen.getAllByText(/Please return one overdue reference textbook before approval/i).length
    ).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Correct & resubmit/i })).toBeTruthy();
  });
});
