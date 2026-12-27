import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Icons } from '../design-system/icons.js';
import { Avatar } from '../design-system/components/index.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { getAdminProposalsSummary } from '../api/endpoints/admin.js';
import {
  findActiveGroupId,
  getNavGroupsForUser,
  isGroupCollapsible,
  isNavItemActive,
} from './navConfig.js';

const STORAGE_PREFIX = 'aau-nav-groups-v1:';
const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 200;

function getStorageKey(user) {
  const idPart = user?.userId ?? user?.email ?? 'guest';
  const rolePart = user?.primaryRoleCode ?? 'unknown';
  return `${STORAGE_PREFIX}${idPart}:${rolePart}`;
}

function readSavedOpenGroups(storageKey) {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedOpenGroups(storageKey, map) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Storage may be unavailable or full; fail safely without crashing UI
  }
}

function buildInitialOpenMap(groups, activeGroupId, savedMap) {
  const next = {};
  for (const group of groups) {
    if (!isGroupCollapsible(group)) continue;
    if (group.id === activeGroupId) {
      // Active page's group always opens on load, regardless of saved state
      next[group.id] = true;
    } else if (savedMap && typeof savedMap[group.id] === 'boolean') {
      next[group.id] = savedMap[group.id];
    } else {
      next[group.id] = false;
    }
  }
  return next;
}

function RailTooltip({ label }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-border bg-navy-dark px-2.5 py-1.5 text-xs font-semibold text-white opacity-0 shadow-tooltip transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
    >
      {label}
    </span>
  );
}

function NavItemRow({
  item,
  collapsed,
  badgeCount,
  indented = false,
  isHidden = false,
  onNavigate,
  pathname,
  t,
}) {
  const Icon = Icons[item.icon] || Icons.FileText;
  const hasChildren = Array.isArray(item.children) && item.children.length > 0;
  const labelText = t(item.labelKey);
  const childActive = hasChildren && isNavItemActive(item, pathname);
  const [subOpen, setSubOpen] = useState(childActive);
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      if (childActive) {
        setSubOpen(true);
      }
    }
  }, [pathname, childActive]);

  if (hasChildren && !collapsed) {
    const subListId = `nav-sub-${item.to.replace(/[^a-z0-9]/gi, '-')}`;
    return (
      <li>
        <button
          type="button"
          aria-expanded={subOpen}
          aria-controls={subListId}
          tabIndex={isHidden ? -1 : undefined}
          onClick={() => setSubOpen((v) => !v)}
          className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[40px] ${
            childActive
              ? 'border-l-2 border-brand bg-brand-soft/60 font-semibold text-brand-text'
              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{labelText}</span>
          </span>
          <Icons.ChevronRight
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-ink-subtle transition-transform duration-200 motion-reduce:transition-none ${
              subOpen ? 'rotate-90' : ''
            }`}
          />
        </button>
        <div
          className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
            subOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div
            className={`overflow-hidden transition-opacity duration-150 motion-reduce:transition-none ${
              subOpen ? 'visible opacity-100' : 'invisible opacity-0'
            }`}
          >
            <ul id={subListId} aria-hidden={!subOpen} className="mt-1 space-y-0.5 pl-7">
              {item.children.map((sub) => (
                <li key={sub.to}>
                  <NavLink
                    to={sub.to}
                    tabIndex={isHidden || !subOpen ? -1 : undefined}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `flex min-h-[44px] items-center rounded-xl px-2.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[36px] ${
                        isActive
                          ? 'bg-brand-soft font-semibold text-brand-text'
                          : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                      }`
                    }
                  >
                    {t(sub.labelKey)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        tabIndex={isHidden ? -1 : undefined}
        onClick={onNavigate}
        title={labelText}
        aria-label={collapsed ? labelText : undefined}
        className={({ isActive }) =>
          `group relative flex min-h-[44px] items-center gap-2.5 rounded-xl text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[38px] ${
            collapsed ? 'justify-center px-0' : indented ? 'px-2.5' : 'px-2.5'
          } ${
            isActive
              ? 'bg-brand text-white shadow-sm'
              : 'text-ink-muted hover:bg-surface-subtle hover:text-brand-text'
          }`
        }
      >
        <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
        {!collapsed && <span className="min-w-0 flex-1 truncate">{labelText}</span>}
        {badgeCount > 0 && !collapsed && (
          <span
            aria-label={`${badgeCount} pending`}
            className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-status-warning-bg px-1.5 py-0.5 text-[11px] font-bold text-status-warning-text tabular-nums"
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
        {badgeCount > 0 && collapsed && (
          <span
            aria-label={`${badgeCount} pending`}
            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-status-warning"
          />
        )}
        {collapsed && (
          <RailTooltip label={badgeCount > 0 ? `${labelText} (${badgeCount})` : labelText} />
        )}
      </NavLink>
    </li>
  );
}

function CollapsibleNavGroup({
  group,
  isOpen,
  hasActiveItem,
  groupBadgeTotal,
  badgeCounts,
  onToggle,
  onNavigate,
  pathname,
  t,
  hoverEnabled = false,
}) {
  const listId = `nav-group-list-${group.id}`;
  const headingText = t(group.labelKey);
  const [hovered, setHovered] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Hover preview: on mouse devices only, a closed group opens while the pointer
  // rests on it and closes again when the pointer leaves. Clicking still pins it.
  const canHover = () => {
    try {
      return window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches === true;
    } catch {
      return false;
    }
  };
  const handleMouseEnter = () => {
    if (!hoverEnabled || !canHover()) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setHovered(true), HOVER_OPEN_DELAY_MS);
  };
  const handleMouseLeave = () => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setHovered(false), HOVER_CLOSE_DELAY_MS);
  };
  const effectiveOpen = isOpen || hovered;

  return (
    <div
      className="mb-1.5 last:mb-0"
      data-hover-open={hovered && !isOpen ? 'true' : 'false'}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        aria-expanded={effectiveOpen}
        aria-controls={listId}
        data-active-section={hasActiveItem ? 'true' : 'false'}
        onClick={() => {
          clearTimeout(timerRef.current);
          // A click on a hover-opened group pins it open; otherwise it toggles.
          setHovered(false);
          onToggle(group.id);
        }}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[38px] ${
          hasActiveItem
            ? 'border-l-2 border-brand bg-brand-soft/60 text-brand-text'
            : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{headingText}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!effectiveOpen && groupBadgeTotal > 0 && (
            <span
              data-testid={`group-badge-dot-${group.id}`}
              aria-label={`${groupBadgeTotal} pending`}
              className="h-2 w-2 rounded-full bg-status-warning"
            />
          )}
          <Icons.ChevronRight
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
              hasActiveItem ? 'text-brand-text' : 'text-ink-subtle'
            } ${effectiveOpen ? 'rotate-90' : ''}`}
          />
        </span>
      </button>

      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
          effectiveOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        }`}
      >
        <div
          className={`overflow-hidden transition-opacity duration-150 motion-reduce:transition-none ${
            effectiveOpen ? 'visible opacity-100' : 'invisible opacity-0'
          }`}
        >
          <ul
            id={listId}
            aria-hidden={!effectiveOpen}
            className="mt-1 space-y-0.5 border-l border-border/70 pl-2.5 ml-2.5"
          >
            {group.items.map((item) => (
              <NavItemRow
                key={item.to}
                item={item}
                collapsed={false}
                indented
                isHidden={!effectiveOpen}
                badgeCount={item.badgeKey ? badgeCounts[item.badgeKey] || 0 : 0}
                onNavigate={onNavigate}
                pathname={pathname}
                t={t}
              />
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function NavContent({ collapsed, onNavigate, hoverEnabled = false }) {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();
  const groups = useMemo(() => getNavGroupsForUser(user), [user]);
  const storageKey = useMemo(() => getStorageKey(user), [user]);
  const activeGroupId = useMemo(
    () => findActiveGroupId(groups, location.pathname),
    [groups, location.pathname]
  );

  const [openGroups, setOpenGroups] = useState(() =>
    buildInitialOpenMap(groups, activeGroupId, readSavedOpenGroups(storageKey))
  );

  const prevStorageKeyRef = useRef(storageKey);
  const prevPathnameRef = useRef(location.pathname);

  // Re-initialize saved state if the signed-in user/role changes
  useEffect(() => {
    if (prevStorageKeyRef.current !== storageKey) {
      prevStorageKeyRef.current = storageKey;
      setOpenGroups(buildInitialOpenMap(groups, activeGroupId, readSavedOpenGroups(storageKey)));
    }
  }, [storageKey, groups, activeGroupId]);

  // Auto-open the active page's group whenever navigation moves to a page in a closed group
  useEffect(() => {
    if (prevPathnameRef.current !== location.pathname) {
      prevPathnameRef.current = location.pathname;
      if (activeGroupId) {
        setOpenGroups((prev) => {
          if (prev[activeGroupId]) return prev;
          const next = { ...prev, [activeGroupId]: true };
          writeSavedOpenGroups(storageKey, next);
          return next;
        });
      }
    }
  }, [location.pathname, activeGroupId, storageKey]);

  const handleToggleGroup = useCallback(
    (groupId) => {
      setOpenGroups((prev) => {
        const next = { ...prev, [groupId]: !prev[groupId] };
        writeSavedOpenGroups(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const isSystemAdmin = user?.primaryRoleCode === 'ROLE_SYSTEM_ADMIN';
  const { data: proposalsSummary } = useQuery({
    queryKey: ['admin-proposals-summary'],
    queryFn: getAdminProposalsSummary,
    enabled: isSystemAdmin,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const badgeCounts = {
    adminProposalsPending: Number(proposalsSummary?.pendingCount || 0),
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface text-ink">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-3">
        {groups.map((group) => {
          // Collapsed desktop icon-rail fallback: flat icon links with tooltips and badge dots
          if (collapsed) {
            return (
              <div key={group.id} className="mb-2 last:mb-0">
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <NavItemRow
                      key={item.to}
                      item={item}
                      collapsed
                      badgeCount={item.badgeKey ? badgeCounts[item.badgeKey] || 0 : 0}
                      onNavigate={onNavigate}
                      pathname={location.pathname}
                      t={t}
                    />
                  ))}
                </ul>
              </div>
            );
          }

          // Multi-page labelled section -> collapsible group
          if (isGroupCollapsible(group)) {
            const hasActiveItem = activeGroupId === group.id;
            const groupBadgeTotal = group.items.reduce(
              (sum, item) => sum + (item.badgeKey ? badgeCounts[item.badgeKey] || 0 : 0),
              0
            );
            return (
              <CollapsibleNavGroup
                key={group.id}
                group={group}
                isOpen={Boolean(openGroups[group.id])}
                hasActiveItem={hasActiveItem}
                groupBadgeTotal={groupBadgeTotal}
                badgeCounts={badgeCounts}
                onToggle={handleToggleGroup}
                onNavigate={onNavigate}
                pathname={location.pathname}
                t={t}
                hoverEnabled={hoverEnabled}
              />
            );
          }

          // Single-page section or flat role section -> plain links with no chevron
          return (
            <div key={group.id} className="mb-1.5 last:mb-0">
              <ul className="space-y-1">
                {group.items.map((item) => (
                  <NavItemRow
                    key={item.to}
                    item={item}
                    collapsed={false}
                    badgeCount={item.badgeKey ? badgeCounts[item.badgeKey] || 0 : 0}
                    onNavigate={onNavigate}
                    pathname={location.pathname}
                    t={t}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="shrink-0 space-y-1 border-t border-border p-2.5">
        <Link
          to="/help"
          onClick={onNavigate}
          title={collapsed ? t('shell.helpAndGuide') : undefined}
          aria-label={collapsed ? t('shell.helpAndGuide') : undefined}
          className={`group relative flex min-h-[44px] items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[40px] ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <Icons.HelpCircle aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          {!collapsed && <span>{t('shell.helpAndGuide')}</span>}
          {collapsed && <RailTooltip label={t('shell.helpAndGuide')} />}
        </Link>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            signOut();
          }}
          title={collapsed ? t('shell.signOut') : undefined}
          aria-label={collapsed ? t('shell.signOut') : undefined}
          className={`group relative flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-status-danger transition hover:bg-status-danger-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:min-h-[40px] ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <Icons.LogOut aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          {!collapsed && <span>{t('shell.signOut')}</span>}
          {collapsed && <RailTooltip label={t('shell.signOut')} />}
        </button>
      </div>
    </div>
  );
}

export function Sidebar({ collapsed, onToggleCollapse, drawerOpen, onCloseDrawer }) {
  const { user } = useAuth();
  const { t } = useTranslation();

  return (
    <>
      {/* Desktop collapsible sidebar / icon rail (>= 1024px)
          Outer <aside> stretches the full height of the page down to the footer so the background
          and right border never leave a gap; inner sticky viewport box keeps the menu, Help & guide,
          Sign out, and Collapse button pinned below the header while only the menu list scrolls. */}
      <aside
        aria-label="Primary navigation"
        className={`z-20 hidden shrink-0 self-stretch border-r border-border bg-surface transition-[width] duration-200 motion-reduce:transition-none lg:flex lg:flex-col ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        <div
          data-testid="sidebar-sticky-viewport"
          className="sticky top-[var(--header-height-desktop)] flex h-[calc(100vh-var(--header-height-desktop))] max-h-full flex-col supports-[height:100dvh]:h-[calc(100dvh-var(--header-height-desktop))]"
        >
          <div className="min-h-0 flex-1 overflow-hidden">
            <NavContent collapsed={collapsed} hoverEnabled />
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
            title={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
            className="flex min-h-[44px] shrink-0 items-center justify-center border-t border-border text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            {collapsed ? (
              <Icons.ChevronsRight aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Icons.ChevronsLeft aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile/tablet slide-in drawer (< 1024px) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-navy-dark/50 backdrop-blur-[1px]" onClick={onCloseDrawer} />
          <aside
            aria-label="Mobile navigation"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border bg-surface shadow-xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3 text-ink">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name={user?.fullName} photoUrl={user?.photoUrl} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{user?.fullName}</p>
                  <p className="truncate text-xs text-ink-muted">{user?.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label={t('shell.closeMenu')}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
              >
                <Icons.X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <NavContent collapsed={false} onNavigate={onCloseDrawer} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
