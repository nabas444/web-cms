// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockAuthState = vi.hoisted(() => ({
  user: null,
  signOut: vi.fn(),
}));

const mockNotifApi = vi.hoisted(() => ({
  getUnreadNotificationCount: vi.fn(),
  listNotifications: vi.fn(),
  markNotificationsBatchRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(),
}));

vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../../src/api/endpoints/notifications.js', () => mockNotifApi);

import { NotificationPanel } from '../../src/app-shell/NotificationPanel.jsx';

const activeClients = [];

function renderPanel(userOverrides = {}) {
  mockAuthState.user = {
    userId: 10,
    fullName: 'Emilia Student',
    email: 'Emilia.ugr-0074-16@aau.edu.et',
    primaryRoleCode: 'ROLE_STUDENT',
    unreadNotifications: 3,
    ...userOverrides,
  };
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  activeClients.push(qc);
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/student']}>
          <NotificationPanel />
          <Routes>
            <Route path="/student" element={<div>Student Home</div>} />
            <Route path="/student/requests/99" element={<div>Request 99 Detail</div>} />
            <Route path="/notifications" element={<div>All Notifications Page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

describe('NotificationPanel — instant read-on-open, rollback, stale poll guard & edge cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    while (activeClients.length) {
      activeClients.pop().clear();
    }
  });

  it('drops the badge to 0 immediately when opened, preserves New cue until close, and does not resend on reopen', async () => {
    const user = userEvent.setup();
    const unreadItems = [
      { notificationId: 101, title: 'Step 1 approved', body: 'Department approved', linkPath: '/student/requests/99', readAt: null },
      { notificationId: 102, title: 'Step 2 pending', body: 'Routed to Student Services', linkPath: null, readAt: null },
      { notificationId: 103, title: 'Announcement', body: 'Registrar notice', linkPath: null, readAt: null },
    ];

    mockNotifApi.getUnreadNotificationCount.mockResolvedValue({ unreadCount: 3 });
    mockNotifApi.listNotifications.mockResolvedValueOnce({
      page: 1,
      pageSize: 10,
      total: 3,
      unreadCount: 3,
      items: unreadItems,
    });
    mockNotifApi.markNotificationsBatchRead.mockResolvedValue({ markedCount: 3, unreadCount: 0 });

    renderPanel({ unreadNotifications: 3 });

    const badge = await screen.findByTestId('notification-badge');
    expect(badge).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: '3 unread notifications' })).toBeInTheDocument();

    // Open bell -> marks displayed items read and badge disappears immediately
    await user.click(screen.getByRole('button', { name: '3 unread notifications' }));

    await waitFor(() => {
      expect(mockNotifApi.markNotificationsBatchRead).toHaveBeenCalledTimes(1);
      expect(mockNotifApi.markNotificationsBatchRead).toHaveBeenCalledWith([101, 102, 103]);
    });
    await waitFor(() => {
      expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
    });

    // Visual "New" cues stay visible while panel remains open
    expect(screen.getAllByText('New')).toHaveLength(3);

    // Close and reopen -> server returns read items -> no duplicate batch request, no New cues
    mockNotifApi.listNotifications.mockResolvedValueOnce({
      page: 1,
      pageSize: 10,
      total: 3,
      unreadCount: 0,
      items: unreadItems.map((n) => ({ ...n, readAt: '2026-12-20T18:00:00.000Z' })),
    });
    await user.click(screen.getByRole('button', { name: 'Notifications' })); // close
    await user.click(screen.getByRole('button', { name: 'Notifications' })); // reopen

    await screen.findByText('Step 1 approved');
    expect(mockNotifApi.markNotificationsBatchRead).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('New')).not.toBeInTheDocument();
  });

  it('rolls back badge count and shows an error message if read-batch fails', async () => {
    const user = userEvent.setup();
    mockNotifApi.getUnreadNotificationCount.mockResolvedValue({ unreadCount: 2 });
    mockNotifApi.listNotifications.mockResolvedValue({
      page: 1,
      pageSize: 10,
      total: 2,
      unreadCount: 2,
      items: [
        { notificationId: 201, title: 'N1', body: 'Body 1', linkPath: null, readAt: null },
        { notificationId: 202, title: 'N2', body: 'Body 2', linkPath: null, readAt: null },
      ],
    });
    mockNotifApi.markNotificationsBatchRead.mockRejectedValue(new Error('Network down'));

    renderPanel({ unreadNotifications: 2 });
    expect(await screen.findByTestId('notification-badge')).toHaveTextContent('2');

    await user.click(screen.getByRole('button', { name: '2 unread notifications' }));

    expect(
      await screen.findByText(/Could not mark notifications as read/i)
    ).toBeInTheDocument();
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('2');
  });

  it('does not mark anything read when loading the notification list fails', async () => {
    const user = userEvent.setup();
    mockNotifApi.getUnreadNotificationCount.mockResolvedValue({ unreadCount: 2 });
    mockNotifApi.listNotifications.mockRejectedValue(new Error('Server unavailable'));

    renderPanel({ unreadNotifications: 2 });
    await user.click(screen.getByRole('button', { name: '2 unread notifications' }));

    expect(await screen.findByText(/Server unavailable/i)).toBeInTheDocument();
    expect(mockNotifApi.markNotificationsBatchRead).not.toHaveBeenCalled();
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('2');
  });

  it('caps badge at 99+, marks only shown items when more unread exist, and Mark all as read clears the rest', async () => {
    const user = userEvent.setup();
    mockNotifApi.getUnreadNotificationCount.mockResolvedValue({ unreadCount: 105 });
    mockNotifApi.listNotifications.mockResolvedValue({
      page: 1,
      pageSize: 10,
      total: 105,
      unreadCount: 105,
      items: Array.from({ length: 10 }, (_, idx) => ({
        notificationId: 300 + idx,
        title: `Notice ${idx + 1}`,
        body: 'Detail',
        linkPath: null,
        readAt: null,
      })),
    });
    mockNotifApi.markNotificationsBatchRead.mockResolvedValue({ markedCount: 10, unreadCount: 95 });
    mockNotifApi.markAllNotificationsRead.mockResolvedValue({ markedCount: 95, unreadCount: 0 });

    renderPanel({ unreadNotifications: 105 });

    expect(await screen.findByTestId('notification-badge')).toHaveTextContent('99+');
    expect(screen.getByRole('button', { name: '99+ unread notifications' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '99+ unread notifications' }));

    // After marking 10 shown items, remaining 95 stay on badge
    await waitFor(() => {
      expect(screen.getByTestId('notification-badge')).toHaveTextContent('95');
    });
    expect(screen.getByText('95 more unread')).toBeInTheDocument();

    // Mark all as read clears all remaining 95
    mockNotifApi.listNotifications.mockResolvedValue({
      page: 1,
      pageSize: 10,
      total: 105,
      unreadCount: 0,
      items: Array.from({ length: 10 }, (_, idx) => ({
        notificationId: 300 + idx,
        title: `Notice ${idx + 1}`,
        body: 'Detail',
        linkPath: null,
        readAt: '2026-12-20T18:00:00.000Z',
      })),
    });
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => {
      expect(mockNotifApi.markAllNotificationsRead).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
    });
  });

  it('marks an individual notification read and navigates when clicked', async () => {
    const user = userEvent.setup();
    mockNotifApi.getUnreadNotificationCount.mockResolvedValue({ unreadCount: 1 });
    mockNotifApi.listNotifications.mockResolvedValue({
      page: 1,
      pageSize: 10,
      total: 1,
      unreadCount: 1,
      items: [
        {
          notificationId: 401,
          title: 'Open request 99',
          body: 'Decision recorded',
          linkPath: '/student/requests/99',
          readAt: null,
        },
      ],
    });
    // Batch fails so item remains unread; user still clicks item directly
    mockNotifApi.markNotificationsBatchRead.mockRejectedValue(new Error('Temporary failure'));
    mockNotifApi.markNotificationRead.mockResolvedValue({ markedCount: 1, unreadCount: 0 });

    renderPanel({ unreadNotifications: 1 });
    await user.click(screen.getByRole('button', { name: '1 unread notification' }));
    const link = await screen.findByText('Open request 99');
    await user.click(link);

    await waitFor(() => {
      expect(mockNotifApi.markNotificationRead).toHaveBeenCalledWith(401);
      expect(screen.getByText('Request 99 Detail')).toBeInTheDocument();
    });
  });

  it('discards a stale in-flight poll response that resolves after the panel opened', async () => {
    const user = userEvent.setup();
    let resolveStalePoll;
    mockNotifApi.getUnreadNotificationCount.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStalePoll = resolve;
        })
    );
    mockNotifApi.listNotifications.mockResolvedValue({
      page: 1,
      pageSize: 10,
      total: 2,
      unreadCount: 2,
      items: [
        { notificationId: 501, title: 'Alert A', body: 'Body A', linkPath: null, readAt: null },
        { notificationId: 502, title: 'Alert B', body: 'Body B', linkPath: null, readAt: null },
      ],
    });
    mockNotifApi.markNotificationsBatchRead.mockResolvedValue({ markedCount: 2, unreadCount: 0 });

    renderPanel({ unreadNotifications: 2 });
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('2');

    // Open bell while initial poll is STILL IN FLIGHT
    await user.click(screen.getByRole('button', { name: '2 unread notifications' }));
    await waitFor(() => {
      expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
    });

    // Now the stale poll resolves with the OLD count (2) — badge MUST stay hidden!
    resolveStalePoll({ unreadCount: 2 });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
  });
});
