import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Icons } from '../design-system/icons.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useTheme } from '../hooks/useTheme.js';
import { LanguageSwitch } from './LanguageSwitch.jsx';
import { NotificationPanel } from './NotificationPanel.jsx';
import { ProfileMenu } from './ProfileMenu.jsx';
import { getUserRoleScope } from './roleScope.js';

export function Header({ onToggleNav }) {
  const { user, switchAssignment } = useAuth();
  const { t } = useTranslation();
  const { isDark, toggleTheme } = useTheme();
  const scope = getUserRoleScope(user);
  const ScopeIcon = Icons[scope.iconName] || Icons.User;
  const assignments = Array.isArray(user?.assignments) ? user.assignments : [];
  const hasMultipleAssignments = assignments.length > 1;
  const activeAssignmentId =
    user?.actingAssignmentId || assignments[0]?.assignmentId || '';

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="flex h-14 items-center justify-between gap-2 px-3 lg:h-16 lg:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleNav}
            aria-label={t('shell.openMenu')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus:outline-none focus:ring-2 focus:ring-brand/40"
          >
            <Icons.Menu aria-hidden="true" className="h-5 w-5" />
          </button>

          <Link to={user?.homePath || '/'} className="flex min-w-0 items-center gap-2.5">
            <img
              src="/aau-logo.jpg"
              alt={t('brand.university')}
              className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-border lg:h-9 lg:w-9"
            />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-xs font-bold tracking-tight text-brand-text sm:text-sm">
                <span className="sm:hidden">AAU Clearance</span>
                <span className="hidden sm:inline">{t('brand.university')}</span>
              </p>
              <p className="hidden truncate text-[11px] text-ink-muted sm:block lg:text-xs">
                {t('brand.system')}
              </p>
            </div>
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {hasMultipleAssignments ? (
            <label className="inline-flex h-9 max-w-[230px] shrink-0 items-center gap-1.5 rounded-full border border-status-info-border bg-status-info-bg px-2.5 text-xs font-semibold text-status-info-text focus-within:ring-2 focus-within:ring-brand/40">
              <ScopeIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="sr-only">Switch active office</span>
              <select
                aria-label="Switch active office"
                value={String(activeAssignmentId)}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  if (Number.isInteger(nextId) && nextId > 0 && switchAssignment) {
                    switchAssignment(nextId);
                  }
                }}
                className="max-w-[185px] cursor-pointer truncate bg-transparent pr-1 text-xs font-semibold text-status-info-text focus:outline-none"
              >
                {assignments.map((a) => {
                  const baseLabel = a.officeTitle || a.roleTitle || a.roleCode;
                  const label = a.collegeCode ? `${baseLabel} · ${a.collegeCode}` : baseLabel;
                  return (
                    <option
                      key={a.assignmentId}
                      value={String(a.assignmentId)}
                      className="bg-surface text-ink"
                    >
                      {label}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : (
            scope.shortLabel && (
              <span
                tabIndex={0}
                title={scope.fullScope}
                aria-label={`Current role and scope: ${scope.fullScope}`}
                className="hidden h-9 max-w-[220px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-status-info-border bg-status-info-bg px-3 text-xs font-semibold text-status-info-text focus:outline-none focus:ring-2 focus:ring-brand/40 md:inline-flex"
              >
                <ScopeIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{scope.shortLabel}</span>
              </span>
            )
          )}

          <LanguageSwitch />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus:outline-none focus:ring-2 focus:ring-brand/40"
          >
            {isDark ? (
              <Icons.Sun aria-hidden="true" className="h-[18px] w-[18px]" />
            ) : (
              <Icons.Moon aria-hidden="true" className="h-[18px] w-[18px]" />
            )}
          </button>

          <NotificationPanel />
          <ProfileMenu />
        </div>
      </div>
    </header>
  );
}
