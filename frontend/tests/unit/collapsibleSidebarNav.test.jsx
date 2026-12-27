// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/i18n/index.js';
import { Sidebar } from '../../src/app-shell/Sidebar.jsx';

const mockUseAuth = vi.fn();
vi.mock('../../src/auth/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../src/api/endpoints/admin.js', () => ({
  getAdminProposalsSummary: vi.fn(),
}));

import { getAdminProposalsSummary } from '../../src/api/endpoints/admin.js';

function RouteTrigger({ to, label }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)}>
      {label}
    </button>
  );
}

function renderSidebar({
  user,
  initialPath = '/admin',
  collapsed = false,
  drawerOpen = false,
  onCloseDrawer = vi.fn(),
  extraNode = null,
}) {
  mockUseAuth.mockReturnValue({ user, signOut: vi.fn() });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Sidebar
          collapsed={collapsed}
          onToggleCollapse={vi.fn()}
          drawerOpen={drawerOpen}
          onCloseDrawer={onCloseDrawer}
        />
        {extraNode}
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const SYS_ADMIN = {
  userId: 1,
  fullName: 'Natnael Abebe',
  email: 'natnael.ugr-8142-16@aau.edu.et',
  primaryRoleCode: 'ROLE_SYSTEM_ADMIN',
};

const COLLEGE_ADMIN = {
  userId: 2,
  fullName: 'Robel Fekadu',
  email: 'robel.ugr-4552-16@aau.edu.et',
  primaryRoleCode: 'ROLE_COLLEGE_ADMIN',
};

describe('Collapsible side navigation groups', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    getAdminProposalsSummary.mockResolvedValue({ pendingCount: 0 });
  });

  it('renders System Admin groups in exact order, Dashboard as a plain link, and opens only active group by default', async () => {
    const user = userEvent.setup();
    renderSidebar({ user: SYS_ADMIN, initialPath: '/admin/roles' });

    const nav = screen.getByLabelText('Primary navigation');
    // Dashboard is a plain link (no chevron/button)
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toBeTruthy();

    const orgBtn = within(nav).getByRole('button', { name: /Organisation/i });
    const wfBtn = within(nav).getByRole('button', { name: /Workflows/i });
    const cfgBtn = within(nav).getByRole('button', { name: /Configuration/i });
    const ovBtn = within(nav).getByRole('button', { name: /Oversight/i });

    // Active group (Organisation for /admin/roles) is open; others closed
    expect(orgBtn.getAttribute('aria-expanded')).toBe('true');
    expect(orgBtn.getAttribute('data-active-section')).toBe('true');
    expect(wfBtn.getAttribute('aria-expanded')).toBe('false');
    expect(cfgBtn.getAttribute('aria-expanded')).toBe('false');
    expect(ovBtn.getAttribute('aria-expanded')).toBe('false');

    // aria-controls points to matching <ul id="...">
    const orgListId = orgBtn.getAttribute('aria-controls');
    expect(orgListId).toBeTruthy();
    const orgList = document.getElementById(orgListId);
    expect(orgList?.tagName).toBe('UL');

    // Multiple groups can be open simultaneously (not an accordion)
    await user.click(wfBtn);
    expect(orgBtn.getAttribute('aria-expanded')).toBe('true');
    expect(wfBtn.getAttribute('aria-expanded')).toBe('true');

    // Closing the active group keeps the subtle current-section marker
    await user.click(orgBtn);
    expect(orgBtn.getAttribute('aria-expanded')).toBe('false');
    expect(orgBtn.getAttribute('data-active-section')).toBe('true');

    // Keyboard toggle works with Enter/Space
    orgBtn.focus();
    await user.keyboard('{Enter}');
    expect(orgBtn.getAttribute('aria-expanded')).toBe('true');

    // Help & guide and Sign out remain outside the groups
    expect(within(nav).getByRole('link', { name: 'Help & guide' })).toBeTruthy();
    expect(within(nav).getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('auto-opens a closed group when navigating to a page inside it', async () => {
    const user = userEvent.setup();
    renderSidebar({
      user: SYS_ADMIN,
      initialPath: '/admin',
      extraNode: <RouteTrigger to="/admin/workflows" label="Go to workflows" />,
    });

    const nav = screen.getByLabelText('Primary navigation');
    const wfBtn = within(nav).getByRole('button', { name: /Workflows/i });
    expect(wfBtn.getAttribute('aria-expanded')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Go to workflows' }));
    await waitFor(() => {
      expect(wfBtn.getAttribute('aria-expanded')).toBe('true');
      expect(wfBtn.getAttribute('data-active-section')).toBe('true');
    });
  });

  it('restores saved localStorage state per user while always opening the active page group on load', () => {
    const key = 'aau-nav-groups-v1:1:ROLE_SYSTEM_ADMIN';
    window.localStorage.setItem(
      key,
      JSON.stringify({ 'sa-org': false, 'sa-config': true, 'sa-workflows': false, 'sa-oversight': false })
    );

    // Load on /admin/roles (inside sa-org, which was saved false)
    renderSidebar({ user: SYS_ADMIN, initialPath: '/admin/roles' });
    const nav = screen.getByLabelText('Primary navigation');

    // Active group sa-org MUST open on load despite saved false
    expect(within(nav).getByRole('button', { name: /Organisation/i }).getAttribute('aria-expanded')).toBe('true');
    // Saved-open group sa-config is restored open
    expect(within(nav).getByRole('button', { name: /Configuration/i }).getAttribute('aria-expanded')).toBe('true');
    // Saved-closed groups remain closed
    expect(within(nav).getByRole('button', { name: /Workflows/i }).getAttribute('aria-expanded')).toBe('false');
  });

  it('survives localStorage errors without crashing', async () => {
    const user = userEvent.setup();
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    try {
      renderSidebar({ user: SYS_ADMIN, initialPath: '/admin' });
      const nav = screen.getByLabelText('Primary navigation');
      const cfgBtn = within(nav).getByRole('button', { name: /Configuration/i });
      expect(cfgBtn.getAttribute('aria-expanded')).toBe('false');
      await user.click(cfgBtn);
      expect(cfgBtn.getAttribute('aria-expanded')).toBe('true');
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it('shows a badge dot on a closed group that contains a pending badge and hides it when opened', async () => {
    const user = userEvent.setup();
    getAdminProposalsSummary.mockResolvedValue({ pendingCount: 4 });

    renderSidebar({ user: SYS_ADMIN, initialPath: '/admin' });
    const nav = screen.getByLabelText('Primary navigation');
    const ovBtn = within(nav).getByRole('button', { name: /Oversight/i });
    expect(ovBtn.getAttribute('aria-expanded')).toBe('false');

    // Badge dot appears on closed Oversight heading
    expect(await screen.findByTestId('group-badge-dot-sa-oversight')).toBeTruthy();

    // Opening Oversight hides the heading dot and shows the numeric badge on Proposals & Reports
    await user.click(ovBtn);
    expect(screen.queryByTestId('group-badge-dot-sa-oversight')).toBeNull();
    expect(within(nav).getByText('4')).toBeTruthy();
  });

  it('applies collapsible groups to College Admin (single-page Completed Records stays plain) and keeps mobile drawer open on group toggle', async () => {
    const user = userEvent.setup();
    const onCloseDrawer = vi.fn();
    renderSidebar({
      user: COLLEGE_ADMIN,
      initialPath: '/college/offices',
      drawerOpen: true,
      onCloseDrawer,
    });

    const mobileNav = screen.getByLabelText('Mobile navigation');
    // Completed Records is a single-page section -> plain link with no collapsible heading
    expect(within(mobileNav).getByRole('link', { name: 'Completed Records' })).toBeTruthy();
    expect(within(mobileNav).queryByRole('button', { name: /^Records$/i })).toBeNull();

    // Offices & People is open because /college/offices is active; College is closed
    const officesBtn = within(mobileNav).getByRole('button', { name: /Offices & People/i });
    const collegeBtn = within(mobileNav).getByRole('button', { name: /^College$/i });
    expect(officesBtn.getAttribute('aria-expanded')).toBe('true');
    expect(collegeBtn.getAttribute('aria-expanded')).toBe('false');

    // Toggling a group in mobile drawer does NOT close the drawer
    await user.click(collegeBtn);
    expect(collegeBtn.getAttribute('aria-expanded')).toBe('true');
    expect(onCloseDrawer).not.toHaveBeenCalled();

    // Clicking a page link DOES close the drawer
    await user.click(within(mobileNav).getByRole('link', { name: 'College Settings' }));
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });

  it('opens a closed group on hover (mouse devices), closes it on leave, and a click pins it open', async () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    try {
      renderSidebar({ user: SYS_ADMIN, initialPath: '/admin' });
      const nav = screen.getByLabelText('Primary navigation');
      const wfBtn = within(nav).getByRole('button', { name: /Workflows/i });
      const wfWrap = wfBtn.parentElement;
      expect(wfBtn.getAttribute('aria-expanded')).toBe('false');

      fireEvent.mouseEnter(wfWrap);
      await waitFor(() => expect(wfBtn.getAttribute('aria-expanded')).toBe('true'));
      expect(within(nav).getByRole('link', { name: 'Form Workflows' })).toBeTruthy();

      fireEvent.mouseLeave(wfWrap);
      await waitFor(() => expect(wfBtn.getAttribute('aria-expanded')).toBe('false'));

      // Hover then click pins it open even after the pointer leaves
      fireEvent.mouseEnter(wfWrap);
      await waitFor(() => expect(wfBtn.getAttribute('aria-expanded')).toBe('true'));
      fireEvent.click(wfBtn);
      fireEvent.mouseLeave(wfWrap);
      await new Promise((r) => setTimeout(r, 300));
      expect(wfBtn.getAttribute('aria-expanded')).toBe('true');
    } finally {
      window.matchMedia = original;
    }
  });

  it('does not open groups on hover for touch devices', async () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    try {
      renderSidebar({ user: SYS_ADMIN, initialPath: '/admin' });
      const nav = screen.getByLabelText('Primary navigation');
      const cfgBtn = within(nav).getByRole('button', { name: /Configuration/i });
      fireEvent.mouseEnter(cfgBtn.parentElement);
      await new Promise((r) => setTimeout(r, 250));
      expect(cfgBtn.getAttribute('aria-expanded')).toBe('false');
    } finally {
      window.matchMedia = original;
    }
  });

  it('stretches full-height border/background with a sticky inner viewport in both expanded and collapsed modes', () => {
    const { rerender } = renderSidebar({ user: SYS_ADMIN, initialPath: '/admin', collapsed: false });
    const nav = screen.getByLabelText('Primary navigation');
    expect(nav.className).toContain('self-stretch');
    expect(nav.className).toContain('border-r');
    expect(nav.className).toContain('bg-surface');

    const stickyBox = within(nav).getByTestId('sidebar-sticky-viewport');
    expect(stickyBox.className).toContain('sticky');
    expect(stickyBox.className).toContain('top-[var(--header-height-desktop)]');
    expect(stickyBox.className).toContain('max-h-full');
    expect(within(stickyBox).getByRole('link', { name: /Help/i })).toBeTruthy();
    expect(within(stickyBox).getByRole('button', { name: /Sign out/i })).toBeTruthy();
    expect(within(stickyBox).getByRole('button', { name: /Collapse/i })).toBeTruthy();

    // Collapsed mode must keep the exact same full-height outer aside and sticky inner viewport
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/admin']}>
          <Sidebar collapsed onToggleCollapse={vi.fn()} drawerOpen={false} onCloseDrawer={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const collapsedNav = screen.getByLabelText('Primary navigation');
    expect(collapsedNav.className).toContain('self-stretch');
    expect(collapsedNav.className).toContain('w-[68px]');
    const collapsedSticky = within(collapsedNav).getByTestId('sidebar-sticky-viewport');
    expect(collapsedSticky.className).toContain('sticky');
    expect(within(collapsedSticky).getByRole('button', { name: /Expand/i })).toBeTruthy();
  });
});
