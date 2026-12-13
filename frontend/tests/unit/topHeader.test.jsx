// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '../../src/i18n/index.js';

const mockAuthState = vi.hoisted(() => ({
  user: null,
  signOut: vi.fn(),
}));

vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../../src/hooks/useTheme.js', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));

import { Header } from '../../src/app-shell/Header.jsx';
import { LanguageSwitch } from '../../src/app-shell/LanguageSwitch.jsx';

function renderHeader(user) {
  mockAuthState.user = user;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Header onToggleNav={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Top Header & LanguageSwitch (Part B)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows short never-truncated role/scope pill with full college name in tooltip and user menu', () => {
    renderHeader({
      userId: 2,
      fullName: 'Ato Samuel Mekonnen Woldegebriel',
      email: 'samuel.admin@aau.edu.et',
      primaryRoleCode: 'ROLE_COLLEGE_ADMIN',
      homePath: '/college',
      headerChip: 'College of Natural and Computational Sciences · College Administrator',
      college: {
        collegeId: 1,
        code: 'CNCS',
        name: 'College of Natural and Computational Sciences',
      },
      assignments: [{ roleCode: 'ROLE_COLLEGE_ADMIN', roleTitle: 'College Administrator' }],
      unreadNotifications: 2,
    });

    const pill = screen.getByText('College Admin · CNCS');
    expect(pill).toBeTruthy();
    const pillContainer = pill.closest('span[title]');
    expect(pillContainer.getAttribute('title')).toContain(
      'College of Natural and Computational Sciences'
    );

    // Open user menu and confirm full college name & full user name live there
    fireEvent.click(screen.getByRole('button', { name: /Account menu for Ato Samuel/i }));
    expect(screen.getByText('College of Natural and Computational Sciences')).toBeTruthy();
    expect(screen.getAllByText('Ato Samuel Mekonnen Woldegebriel').length).toBeGreaterThan(0);
  });

  it('opens language dropdown, selects EN, keeps AM and OM disabled, and supports keyboard navigation', () => {
    render(
      <MemoryRouter>
        <LanguageSwitch />
      </MemoryRouter>
    );

    const trigger = screen.getByRole('button', { name: /Language: English/i });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Open with Enter key
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const enItem = screen.getByRole('menuitemradio', { name: /English/i });
    const amItem = screen.getByRole('menuitemradio', { name: /Amharic/i });
    const omItem = screen.getByRole('menuitemradio', { name: /Afaan Oromoo/i });

    expect(enItem.getAttribute('aria-checked')).toBe('true');
    expect(amItem.getAttribute('aria-disabled')).toBe('true');
    expect(omItem.getAttribute('aria-disabled')).toBe('true');

    // ArrowDown moves focus within menu, Escape closes it
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(amItem);

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
