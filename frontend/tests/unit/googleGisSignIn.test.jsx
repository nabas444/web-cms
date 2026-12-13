// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockAuthApi = vi.hoisted(() => ({
  listDevUsers: vi.fn().mockResolvedValue([]),
  signInWithGoogle: vi.fn(),
}));

const mockAuthCtx = vi.hoisted(() => ({
  signInSuccess: vi.fn(),
}));

vi.mock('../../src/api/endpoints/auth.js', () => mockAuthApi);
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuthCtx,
}));

import { SignInPage } from '../../src/auth/SignInPage.jsx';

describe('Google Identity Services (GIS) SignInPage integration', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    delete window.google;
    vi.unstubAllEnvs();
  });

  it('initializes GIS with VITE_GOOGLE_CLIENT_ID, renders official button, and posts ID token to /auth/google', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '153640968208-test.apps.googleusercontent.com');

    let capturedCallback = null;
    const initSpy = vi.fn((cfg) => {
      capturedCallback = cfg.callback;
    });
    const renderSpy = vi.fn((el) => {
      el.innerHTML = '<button type="button">Google GIS Button</button>';
    });
    window.google = {
      accounts: {
        id: {
          initialize: initSpy,
          renderButton: renderSpy,
        },
      },
    };

    mockAuthApi.signInWithGoogle.mockResolvedValue({
      userId: 5,
      fullName: 'Natnael Girma',
      homePath: '/student',
    });

    render(
      <MemoryRouter initialEntries={['/signin']}>
        <SignInPage />
      </MemoryRouter>
    );

    // Click primary sign-in button to open the Sign-In dialog
    const signInButtons = screen.getAllByRole('button', { name: /Sign in/i });
    fireEvent.click(signInButtons[0]);

    await waitFor(() => expect(initSpy).toHaveBeenCalledTimes(1));
    expect(initSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: '153640968208-test.apps.googleusercontent.com',
        hd: 'aau.edu.et',
        ux_mode: 'popup',
      })
    );
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Simulate GIS returning a signed Google ID token
    await capturedCallback({ credential: 'header.payload.signature' });

    await waitFor(() =>
      expect(mockAuthApi.signInWithGoogle).toHaveBeenCalledWith('header.payload.signature')
    );
    expect(mockAuthCtx.signInSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 5, homePath: '/student' })
    );
  });

  it('clamps GIS button width for 360px mobile viewports and locks/restores page scroll in Sign-In dialog', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '153640968208-test.apps.googleusercontent.com');
    const prevInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 360,
    });

    const initSpy = vi.fn();
    const renderSpy = vi.fn((el) => {
      el.innerHTML = '<button type="button">Google GIS Button</button>';
    });
    window.google = {
      accounts: {
        id: {
          initialize: initSpy,
          renderButton: renderSpy,
        },
      },
    };

    try {
      render(
        <MemoryRouter initialEntries={['/signin']}>
          <SignInPage />
        </MemoryRouter>
      );

      // Open Sign-In dialog
      const signInButtons = screen.getAllByRole('button', { name: /Sign in/i });
      fireEvent.click(signInButtons[0]);

      await waitFor(() => expect(renderSpy).toHaveBeenCalledTimes(1));
      const [, renderOpts] = renderSpy.mock.calls[0];
      expect(renderOpts.width).toBeGreaterThanOrEqual(200);
      expect(renderOpts.width).toBeLessThanOrEqual(296);

      // Background page scroll is locked while modal is open
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.documentElement.style.overflow).toBe('hidden');

      // Tapping/clicking the backdrop closes the modal and restores scroll
      const dialogBackdrop = screen.getByRole('dialog');
      fireEvent.click(dialogBackdrop);

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.body.style.overflow).toBe('');
      expect(document.documentElement.style.overflow).toBe('');
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: prevInnerWidth,
      });
    }
  });
});
