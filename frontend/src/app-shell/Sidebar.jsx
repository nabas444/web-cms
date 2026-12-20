import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Icons } from '../design-system/icons.js';
import { Avatar } from '../design-system/components/index.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { getAdminProposalsSummary } from '../api/endpoints/admin.js';
import { getNavGroupsForUser } from './navConfig.js';

function RailTooltip({ label }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-border bg-navy-dark px-2.5 py-1.5 text-xs font-semibold text-white opacity-0 shadow-tooltip transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {label}
    </span>
  );
}

function NavContent({ collapsed, onNavigate }) {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const groups = getNavGroupsForUser(user);
  const [expandedKey, setExpandedKey] = useState('nav.request');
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
    <div className="flex h-full flex-col bg-surface text-ink">
      <div className={`flex-1 px-2.5 py-3 ${collapsed ? 'overflow-visible' : 'overflow-y-auto'}`}>
        {groups.map((group) => (
          <div key={group.id} className={collapsed ? 'mb-2 last:mb-0' : 'mb-4 last:mb-0'}>
            {group.labelKey && !collapsed && (
              <p className="mb-1.5 px-2.5 text-[10.5px] font-bold uppercase tracking-wider text-ink-subtle">
                {t(group.labelKey)}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = Icons[item.icon] || Icons.FileText;
                const hasChildren = Array.isArray(item.children) && item.children.length > 0;
                const isOpen = expandedKey === item.labelKey;
                const labelText = t(item.labelKey);
                const badgeCount = item.badgeKey ? badgeCounts[item.badgeKey] || 0 : 0;

                return (
                  <li key={item.to}>
                    {hasChildren && !collapsed ? (
                      <>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setExpandedKey(isOpen ? null : item.labelKey)}
                          className="flex min-h-[42px] w-full items-center justify-between rounded-xl px-2.5 text-sm font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
                            <span className="truncate">{labelText}</span>
                          </span>
                          <Icons.ChevronDown
                            aria-hidden="true"
                            className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {isOpen && (
                          <ul className="mt-1 space-y-0.5 pl-8">
                            {item.children.map((sub) => (
                              <li key={sub.to}>
                                <NavLink
                                  to={sub.to}
                                  onClick={onNavigate}
                                  className={({ isActive }) =>
                                    `flex min-h-[38px] items-center rounded-xl px-2.5 text-xs font-medium transition ${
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
                        )}
                      </>
                    ) : (
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={onNavigate}
                        title={labelText}
                        aria-label={collapsed ? labelText : undefined}
                        className={({ isActive }) =>
                          `group relative flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium transition-all ${
                            isActive
                              ? 'bg-brand text-white shadow-sm'
                              : 'text-ink-muted hover:bg-surface-subtle hover:text-brand-text'
                          } ${collapsed ? 'justify-center px-0' : ''}`
                        }
                      >
                        <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
                        {!collapsed && <span className="min-w-0 flex-1 truncate">{labelText}</span>}
                        {badgeCount > 0 && !collapsed && (
                          <span
                            aria-label={`${badgeCount} pending`}
                            className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-status-warning-bg px-1.5 py-0.5 text-[11px] font-bold text-status-warning tabular-nums"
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
                        {collapsed && <RailTooltip label={badgeCount > 0 ? `${labelText} (${badgeCount})` : labelText} />}
                      </NavLink>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="space-y-1 border-t border-border p-2.5">
        <Link
          to="/help"
          onClick={onNavigate}
          title={collapsed ? t('shell.helpAndGuide') : undefined}
          aria-label={collapsed ? t('shell.helpAndGuide') : undefined}
          className={`group relative flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text ${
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
          className={`group relative flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-status-danger transition hover:bg-status-danger-bg ${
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
      {/* Desktop collapsible sidebar / icon rail (>= 1024px) */}
      <aside
        aria-label="Primary navigation"
        className={`relative z-20 hidden shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        <div className={`flex-1 ${collapsed ? 'overflow-visible' : 'overflow-hidden'}`}>
          <NavContent collapsed={collapsed} />
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
          title={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
          className="flex min-h-[44px] items-center justify-center border-t border-border text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text"
        >
          {collapsed ? (
            <Icons.ChevronsRight aria-hidden="true" className="h-4 w-4" />
          ) : (
            <Icons.ChevronsLeft aria-hidden="true" className="h-4 w-4" />
          )}
        </button>
      </aside>

      {/* Mobile/tablet slide-in drawer (< 1024px) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-navy-dark/50 backdrop-blur-[1px]" onClick={onCloseDrawer} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3 text-ink">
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
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
              >
                <Icons.X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <NavContent collapsed={false} onNavigate={onCloseDrawer} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
