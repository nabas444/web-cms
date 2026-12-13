// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockStudentApi = vi.hoisted(() => ({
  getStudentDashboard: vi.fn(),
}));

vi.mock('../../src/api/endpoints/student.js', () => mockStudentApi);
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: {
      userId: 5,
      fullName: 'Natnael Girma',
      primaryRoleCode: 'ROLE_STUDENT',
    },
  }),
}));

import { StudentDashboardPage } from '../../src/features/student/StudentDashboardPage.jsx';

function renderStudentDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <StudentDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('StudentDashboardPage (Group 4 progress-first redesign)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders progress ring hero, office step timeline, countdown card, and form icon cards without tables or CSV export', async () => {
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 10);
    const isoDate = futureDate.toISOString().slice(0, 10);

    mockStudentApi.getStudentDashboard.mockResolvedValue({
      deadlineReminder: {
        text: `Academic calendar withdrawal deadline: ${isoDate}. Completed forms must be returned within two weeks of your last class attendance.`,
        returnLimitDate: isoDate,
      },
      kpis: {
        activeRequests: { count: 1, label: '2026-UG-000101' },
        pendingAt: { officeTitle: 'College Library Office', since: '2026-12-10T08:00:00Z' },
        approvedOffices: { approved: 2, total: 4, names: ['Department Office', 'Student Services'] },
        unreadNotices: 1,
      },
      currentRequest: {
        requestId: 101,
        referenceNo: '2026-UG-000101',
        typeCode: 'UNDERGRAD',
        status: 'IN_REVIEW',
        route: [
          { sequenceNo: 1, officeTitle: 'Department Office', state: 'APPROVED', decidedAt: '2026-12-09T10:00:00Z' },
          { sequenceNo: 2, officeTitle: 'Student Services', state: 'APPROVED', decidedAt: '2026-12-09T14:00:00Z' },
          { sequenceNo: 3, officeTitle: 'College Library Office', state: 'PENDING', decidedAt: null },
          { sequenceNo: 4, officeTitle: 'Registrar Office', state: 'WAITING', decidedAt: null },
        ],
      },
      announcements: [
        {
          announcementId: 9,
          title: 'Semester clearance window open',
          body: 'Submit Part I online before the end of exams.',
          publishedAt: '2026-12-08T09:00:00Z',
          isRead: false,
        },
      ],
      forms: [
        { typeCode: 'UNDERGRAD', name: 'Undergraduate Clearance', formNoLabel: 'CWR/01/2015', officeCount: 5, suggested: true, openRequestId: 101 },
        { typeCode: 'EVENING', name: 'Evening Clearance', formNoLabel: 'CWR/02/2015', officeCount: 4, suggested: false, openRequestId: null },
        { typeCode: 'GRADUATE', name: 'Graduate Clearance', formNoLabel: 'CWR/03/2015', officeCount: 8, suggested: false, openRequestId: null },
        { typeCode: 'LOST_ID', name: 'Lost Student ID', formNoLabel: 'CWR/04/2015', officeCount: 5, suggested: false, openRequestId: null },
      ],
    });

    const { container } = renderStudentDashboard();

    expect(await screen.findByRole('heading', { name: /Welcome, Natnael/i })).toBeTruthy();
    expect(await screen.findByText('50%')).toBeTruthy();
    expect(screen.getByText('2/4 cleared')).toBeTruthy();
    expect(screen.getByText(/Waiting for College Library Office review/i)).toBeTruthy();
    expect(screen.getByText('10 days left')).toBeTruthy();

    // Expanding Learn more reveals the legally required withdrawal deadline rule
    fireEvent.click(screen.getByRole('button', { name: /Learn more/i }));
    expect(screen.getByText(/within two weeks of your last class attendance/i)).toBeTruthy();

    // Form icon cards are present
    expect(screen.getByText('Undergraduate Clearance')).toBeTruthy();
    expect(screen.getByText('Lost Student ID')).toBeTruthy();

    // Student dashboard must have zero data tables, zero CSV export, zero platform health pills
    expect(container.querySelector('table')).toBeNull();
    expect(screen.queryByRole('button', { name: /Export/i })).toBeNull();
    expect(screen.queryByText(/AI Search:/i)).toBeNull();
  });

  it('highlights Fix & resubmit action when request is RETURNED', async () => {
    mockStudentApi.getStudentDashboard.mockResolvedValue({
      deadlineReminder: null,
      kpis: {
        activeRequests: { count: 1, label: '2026-UG-000102' },
        pendingAt: { officeTitle: 'College Library Office', since: '2026-12-10T08:00:00Z' },
        approvedOffices: { approved: 1, total: 4, names: ['Department Office'] },
        unreadNotices: 0,
      },
      currentRequest: {
        requestId: 102,
        referenceNo: '2026-UG-000102',
        typeCode: 'UNDERGRAD',
        status: 'RETURNED',
        route: [
          { sequenceNo: 1, officeTitle: 'Department Office', state: 'APPROVED', decidedAt: '2026-12-09T10:00:00Z' },
          { sequenceNo: 2, officeTitle: 'College Library Office', state: 'RETURNED', decidedAt: '2026-12-10T08:00:00Z' },
        ],
      },
      announcements: [],
      forms: [],
    });

    renderStudentDashboard();

    expect(await screen.findByText(/Action needed/i)).toBeTruthy();
    const fixLinks = screen.getAllByRole('link', { name: /Fix & resubmit/i });
    expect(fixLinks.length).toBeGreaterThan(0);
    expect(fixLinks[0].getAttribute('href')).toBe('/student/requests/102/correct');
  });
});
