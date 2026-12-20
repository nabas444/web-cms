// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ActiveSessionsCard } from '../../src/features/shared/ActiveSessionsCard.jsx';

const listMySessions = vi.fn();
const revokeMySession = vi.fn();
const revokeOtherSessions = vi.fn();

vi.mock('../../src/api/endpoints/me.js', () => ({
  listMySessions: (...args) => listMySessions(...args),
  revokeMySession: (...args) => revokeMySession(...args),
  revokeOtherSessions: (...args) => revokeOtherSessions(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ActiveSessionsCard (Fix 10)', () => {
  it('renders multiple sessions with This device badge and full IP, and confirms before ending another session', async () => {
    listMySessions.mockResolvedValue({
      items: [
        {
          sessionId: 10,
          isCurrent: true,
          browser: 'Chrome',
          os: 'Windows',
          deviceType: 'Desktop',
          ipAddress: '196.188.42.19',
          location: null,
          signedInAt: '2026-12-20T12:00:00.000Z',
          lastActiveAt: '2026-12-20T12:15:00.000Z',
          expiresAt: '2026-12-20T12:45:00.000Z',
        },
        {
          sessionId: 11,
          isCurrent: false,
          browser: 'Safari',
          os: 'iOS',
          deviceType: 'Mobile',
          ipAddress: '196.188.42.88',
          location: null,
          signedInAt: '2026-12-20T11:30:00.000Z',
          lastActiveAt: '2026-12-20T11:50:00.000Z',
          expiresAt: '2026-12-20T12:20:00.000Z',
        },
      ],
    });
    revokeMySession.mockResolvedValue({ revoked: true, sessionId: 11, endedCurrent: false });

    const onToast = vi.fn();
    render(<ActiveSessionsCard onSignedOutCurrent={vi.fn()} onToast={onToast} />);

    expect(await screen.findByText(/Chrome on Windows/i)).toBeInTheDocument();
    expect(screen.getByText('This device')).toBeInTheDocument();
    expect(screen.getByText(/IP: 196\.188\.42\.19/)).toBeInTheDocument();
    expect(screen.getByText(/Safari on iOS/i)).toBeInTheDocument();
    expect(screen.getByText(/IP: 196\.188\.42\.88/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign out all other devices \(1\)/i })).toBeInTheDocument();

    // End the mobile session with confirmation
    fireEvent.click(screen.getByRole('button', { name: /^end session$/i }));
    expect(await screen.findByText(/end this device session\?/i)).toBeInTheDocument();

    const confirmButtons = screen.getAllByRole('button', { name: /^end session$/i });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(revokeMySession).toHaveBeenCalledWith(11);
    });
  });
});
