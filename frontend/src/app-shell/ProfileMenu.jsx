import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Avatar, Popover, StatusBadge } from '../design-system/components/index.js';
import { Icons } from '../design-system/icons.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { getUserRoleScope } from './roleScope.js';

export function ProfileMenu() {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  if (!user) return null;

  const scope = getUserRoleScope(user);

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.fullName}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 items-center gap-2 rounded-xl px-1.5 transition hover:bg-surface-subtle focus:outline-none focus:ring-2 focus:ring-brand/40 md:px-2"
      >
        <Avatar name={user.fullName} photoUrl={user.photoUrl} size="sm" />
        <span className="hidden max-w-[140px] truncate text-sm font-medium text-ink md:inline">
          {user.fullName}
        </span>
        <Icons.ChevronDown aria-hidden="true" className="hidden h-4 w-4 text-ink-subtle md:inline" />
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="w-72 p-2">
        <div className="border-b border-border px-2.5 pb-3 pt-1">
          <div className="flex items-start gap-2.5">
            <Avatar name={user.fullName} photoUrl={user.photoUrl} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-bold leading-snug text-ink">{user.fullName}</p>
              <p className="truncate text-xs text-ink-muted">{user.email}</p>
            </div>
          </div>
          <div className="mt-2.5 space-y-1">
            <StatusBadge tone={scope.roleTone} label={scope.roleLabel} />
            {scope.scopeName && (
              <p className="text-xs leading-snug text-ink-muted">{scope.scopeName}</p>
            )}
          </div>
        </div>

        <nav className="mt-1.5 space-y-0.5 text-sm" role="menu">
          <Link
            to="/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-[38px] items-center gap-2.5 rounded-xl px-2.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.User aria-hidden="true" className="h-4 w-4" />
            {t('shell.myProfile')}
          </Link>
          <Link
            to="/my-activity"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-[38px] items-center gap-2.5 rounded-xl px-2.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.Clock aria-hidden="true" className="h-4 w-4" />
            {t('shell.myActivity')}
          </Link>
          <Link
            to="/profile#notifications"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-[38px] items-center gap-2.5 rounded-xl px-2.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.Bell aria-hidden="true" className="h-4 w-4" />
            {t('shell.notificationSettings')}
          </Link>
          <Link
            to="/help"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-[38px] items-center gap-2.5 rounded-xl px-2.5 text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.HelpCircle aria-hidden="true" className="h-4 w-4" />
            {t('shell.helpAndGuide')}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              signOut();
            }}
            className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left font-medium text-status-danger-text transition hover:bg-status-danger-bg"
          >
            <Icons.LogOut aria-hidden="true" className="h-4 w-4" />
            {t('shell.signOut')}
          </button>
        </nav>
      </Popover>
    </div>
  );
}
