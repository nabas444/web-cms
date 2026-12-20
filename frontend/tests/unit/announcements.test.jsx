// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockManageApi = vi.hoisted(() => ({
  listManagedAnnouncements: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  deleteAnnouncementDraft: vi.fn(),
  publishAnnouncement: vi.fn(),
  unpublishAnnouncement: vi.fn(),
}));

const mockNotifApi = vi.hoisted(() => ({
  listAnnouncements: vi.fn(),
  markAnnouncementRead: vi.fn(),
}));

vi.mock('../../src/api/endpoints/manageAnnouncements.js', () => mockManageApi);
vi.mock('../../src/api/endpoints/notifications.js', () => mockNotifApi);

import { ManagedAnnouncementsPage } from '../../src/features/college-admin/ManagedAnnouncementsPage.jsx';
import { AnnouncementsPage } from '../../src/features/shared/AnnouncementsPage.jsx';

function wrap(ui, initialRoute = '/college/announcements') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Announcements UI (fix/announcements)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('ManagedAnnouncementsPage enforces at least one audience and allows in-place edit of published announcements', async () => {
    mockManageApi.listManagedAnnouncements.mockResolvedValue([
      {
        announcementId: 11,
        scope: 'COLLEGE',
        collegeId: 1,
        category: 'DEADLINE',
        audienceStudents: true,
        audienceStaff: false,
        status: 'PUBLISHED',
        isPinned: true,
        title: 'Semester Clearance Cutoff',
        body: 'Submit forms before Friday.',
        publishedAt: '2026-12-18T09:00:00.000Z',
        editedAt: null,
        isEdited: false,
        readCount: 14,
        publisherName: 'Ato Samuel Mekonnen',
      },
    ]);
    mockManageApi.updateAnnouncement.mockResolvedValue({
      announcementId: 11,
      updated: true,
      isEdited: true,
      editedAt: '2026-12-20T12:00:00.000Z',
    });

    wrap(<ManagedAnnouncementsPage scopeTitle="College Announcements" />);

    expect((await screen.findAllByText('Semester Clearance Cutoff')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Students').length).toBeGreaterThan(0);
    expect(screen.getAllByText('14').length).toBeGreaterThan(0);

    // Compose dialog blocks zero audiences
    fireEvent.click(screen.getByRole('button', { name: /Compose announcement/i }));
    fireEvent.change(screen.getByLabelText(/Title/i), { target: { value: 'New Notice' } });
    fireEvent.change(screen.getByLabelText(/Message body/i), {
      target: { value: 'Official clearance notice details.' },
    });
    fireEvent.click(screen.getByLabelText(/^Students$/i));
    fireEvent.click(screen.getByLabelText(/^Staff$/i));
    fireEvent.click(screen.getByRole('button', { name: /Publish now/i }));

    expect(await screen.findByText(/Select at least one audience/i)).toBeTruthy();
    expect(mockManageApi.createAnnouncement).not.toHaveBeenCalled();

    // Close and open Edit on the published announcement
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit$/i })[0]);

    expect(
      await screen.findByText(/Editing a published announcement marks it as Edited for readers/i)
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Title/i), {
      target: { value: 'Semester Clearance Cutoff (Updated)' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));

    await waitFor(() =>
      expect(mockManageApi.updateAnnouncement).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          title: 'Semester Clearance Cutoff (Updated)',
          audienceStudents: true,
          audienceStaff: false,
        })
      )
    );
  });

  it('AnnouncementsPage renders Edited badge, college name chip, Unread only toggle, and Mark as read', async () => {
    mockNotifApi.listAnnouncements.mockResolvedValue([
      {
        announcementId: 21,
        scope: 'COLLEGE',
        collegeId: 1,
        collegeName: 'College of Natural and Computational Sciences',
        collegeCode: 'CNCS',
        category: 'DEADLINE',
        isPinned: true,
        title: 'CNCS Clearance Cutoff (Updated)',
        body: 'Extended to Monday 5:00 PM.',
        publishedAt: '2026-12-18T09:00:00.000Z',
        editedAt: '2026-12-20T12:00:00.000Z',
        isEdited: true,
        isRead: false,
      },
    ]);
    mockNotifApi.markAnnouncementRead.mockResolvedValue(null);

    wrap(<AnnouncementsPage />, '/announcements');

    expect(await screen.findByText('CNCS Clearance Cutoff (Updated)')).toBeTruthy();
    expect(screen.getByText('Edited')).toBeTruthy();
    expect(screen.getByText('College of Natural and Computational Sciences')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Mark as read/i }));
    await waitFor(() => expect(mockNotifApi.markAnnouncementRead).toHaveBeenCalledWith(21));

    // Toggle Unread only -> refetches with unreadOnly='true'
    fireEvent.click(screen.getByRole('switch', { name: /Unread only/i }));
    await waitFor(() =>
      expect(mockNotifApi.listAnnouncements).toHaveBeenCalledWith(
        expect.objectContaining({ unreadOnly: 'true' })
      )
    );
  });
});
