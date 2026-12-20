// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockMeApi = vi.hoisted(() => ({
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
  uploadMyPhoto: vi.fn(),
  deleteMyPhoto: vi.fn(),
  listMySessions: vi.fn().mockResolvedValue({ items: [] }),
  revokeMySession: vi.fn().mockResolvedValue({ revoked: true }),
  revokeOtherSessions: vi.fn().mockResolvedValue({ revokedCount: 0 }),
}));

const mockAuth = vi.hoisted(() => ({
  user: null,
  signOut: vi.fn(),
  refreshSession: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../src/api/endpoints/me.js', () => mockMeApi);
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuth,
}));

import { ProfilePage } from '../../src/features/shared/ProfilePage.jsx';
import { validatePhotoFile } from '../../src/features/shared/PhotoEditDialog.jsx';

describe('ProfilePage & PhotoEditDialog (Part A)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('validates phone field, tracks dirty state, and supports Discard', async () => {
    mockAuth.user = {
      userId: 5,
      fullName: 'Natnael Girma Dessie',
      email: 'natnael.girma@aau.edu.et',
      primaryRoleCode: 'ROLE_STUDENT',
      homePath: '/student',
      college: { code: 'CNCS', name: 'College of Natural and Computational Sciences' },
      student: { studentNumber: 'UGR/0774/14', academicStatus: 'ACTIVE', sponsorshipStatus: 'GOVERNMENT' },
      assignments: [{ roleCode: 'ROLE_STUDENT', roleTitle: 'Student' }],
      sessionExpiresAt: '2026-12-13T14:00:00Z',
    };
    mockMeApi.getMyProfile.mockResolvedValue({
      userId: 5,
      fullName: 'Natnael Girma Dessie',
      email: 'natnael.girma@aau.edu.et',
      photoUrl: null,
      canUploadPhoto: true,
      lockedFields: [
        { key: 'student_number', label: 'I.D. No.', value: 'UGR/0774/14' },
        { key: 'college', label: 'College', value: 'College of Natural and Computational Sciences' },
        { key: 'program', label: 'Program', value: 'Information Science' },
        { key: 'level', label: 'Level', value: 'UNDERGRADUATE' },
        { key: 'modality', label: 'Modality', value: 'REGULAR' },
      ],
      settings: {
        phone: '+251911000000',
        language: 'en',
        notifyInApp: true,
        notifyEmail: true,
        digestMode: 'NONE',
        digestTime: null,
      },
      lastSignInAt: '2026-12-13T09:00:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <ProfilePage />
      </MemoryRouter>
    );

    const phoneInput = await screen.findByLabelText(/Phone number/i);
    expect(phoneInput.value).toBe('+251911000000');

    // Invalid phone triggers inline error and blocks save
    fireEvent.change(phoneInput, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));
    expect(await screen.findByText(/Enter a valid phone number/i)).toBeTruthy();
    expect(mockMeApi.updateMyProfile).not.toHaveBeenCalled();

    // Discard reverts to original phone
    fireEvent.click(screen.getByRole('button', { name: /Discard/i }));
    expect(phoneInput.value).toBe('+251911000000');
  });

  it('enforces role-based sections: Student can edit photo, has no staff audit/events', async () => {
    mockAuth.user = {
      userId: 5,
      fullName: 'Natnael Girma Dessie',
      email: 'natnael.girma@aau.edu.et',
      primaryRoleCode: 'ROLE_STUDENT',
      homePath: '/student',
      college: { code: 'CNCS', name: 'College of Natural and Computational Sciences' },
      student: { studentNumber: 'UGR/0774/14' },
      assignments: [{ roleCode: 'ROLE_STUDENT', roleTitle: 'Student' }],
    };
    mockMeApi.getMyProfile.mockResolvedValue({
      userId: 5,
      fullName: 'Natnael Girma Dessie',
      email: 'natnael.girma@aau.edu.et',
      photoUrl: '/api/v1/files/42',
      canUploadPhoto: true,
      lockedFields: [],
      settings: { phone: null, notifyInApp: true, notifyEmail: true, digestMode: 'NONE', digestTime: null },
      lastSignInAt: '2026-12-13T09:00:00Z',
    });
    mockMeApi.deleteMyPhoto.mockResolvedValue({ photoUrl: null, removed: true });

    render(
      <MemoryRouter initialEntries={['/profile#security']}>
        <ProfilePage />
      </MemoryRouter>
    );

    expect((await screen.findAllByText(/Managed by AAU Google/i)).length).toBeGreaterThan(0);
    const editBtn = screen.getByRole('button', { name: /Edit profile photo/i });
    expect(editBtn).toBeTruthy();
    expect(screen.getByText(/Public QR verification/i)).toBeTruthy();
    expect(screen.queryByText(/Activity logging active/i)).toBeNull();

    // Open photo dialog and verify Remove photo action
    fireEvent.click(editBtn);
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    const removeBtn = screen.getByRole('button', { name: /Remove photo/i });
    fireEvent.click(removeBtn);
    await waitFor(() => expect(mockMeApi.deleteMyPhoto).toHaveBeenCalledTimes(1));

    // Switch to Notifications tab
    fireEvent.click(screen.getAllByRole('button', { name: /Notifications/i })[0]);
    expect(await screen.findAllByText(/Step approved/i)).toBeTruthy();
    expect(screen.queryByText(/New request in queue/i)).toBeNull();
  });

  it('enforces role-based sections: System Admin sees photo edit, staff audit, and no student-only items', async () => {
    mockAuth.user = {
      userId: 1,
      fullName: 'Dr. Dawit Bekele',
      email: 'admin@aau.edu.et',
      primaryRoleCode: 'ROLE_SYSTEM_ADMIN',
      homePath: '/admin',
      assignments: [{ roleCode: 'ROLE_SYSTEM_ADMIN', roleTitle: 'System Administrator' }],
    };
    mockMeApi.getMyProfile.mockResolvedValue({
      userId: 1,
      fullName: 'Dr. Dawit Bekele',
      email: 'admin@aau.edu.et',
      photoUrl: null,
      canUploadPhoto: true,
      lockedFields: [],
      settings: { phone: null, notifyInApp: true, notifyEmail: true, digestMode: 'NONE', digestTime: null },
      lastSignInAt: '2026-12-13T09:00:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/profile#security']}>
        <ProfilePage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('button', { name: /Edit profile photo/i })).toBeTruthy();
    expect(screen.getByText(/Activity logging active/i)).toBeTruthy();
    expect(screen.queryByText(/Public QR verification/i)).toBeNull();

    // Photo dialog opens on camera button click
    fireEvent.click(screen.getByRole('button', { name: /Edit profile photo/i }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
  });

  it('validates photo file type and 2 MB size limit in PhotoEditDialog', () => {
    const badType = new File(['abc'], 'doc.pdf', { type: 'application/pdf' });
    expect(validatePhotoFile(badType)).toMatch(/Unsupported format/i);

    const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 10)], 'huge.png', {
      type: 'image/png',
    });
    expect(validatePhotoFile(oversized)).toMatch(/larger than 2 MB/i);

    const validJpg = new File(['img'], 'avatar.jpg', { type: 'image/jpeg' });
    expect(validatePhotoFile(validJpg)).toBeNull();

    const validWebp = new File(['img'], 'avatar.webp', { type: 'image/webp' });
    expect(validatePhotoFile(validWebp)).toBeNull();
  });
});
