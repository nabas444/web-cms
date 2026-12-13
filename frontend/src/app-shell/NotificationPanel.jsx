import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  listNotifications,
  markAllNotificationsRead,
} from '../api/endpoints/notifications.js';
import { Popover } from '../design-system/components/index.js';
import { Icons } from '../design-system/icons.js';
import { useAuth } from '../auth/AuthContext.jsx';

export function NotificationPanel({ items: propItems = null }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data } = useQuery({
    queryKey: ['notifications', 'popover'],
    queryFn: () => listNotifications({ page: 1, pageSize: 5 }),
    enabled: open && propItems === null,
  });

  const items = propItems ?? data?.items ?? [];
  const unread = user?.unreadNotifications ?? 0;

  async function handleReadAll() {
    await markAllNotificationsRead();
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={unread > 0 ? `${t('shell.notifications')} (${unread} unread)` : t('shell.notifications')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus:outline-none focus:ring-2 focus:ring-brand/40"
      >
        <Icons.Bell aria-hidden="true" className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-status-danger px-1 text-[10px] font-bold leading-none text-white ring-2 ring-surface"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="w-80">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h2 className="text-sm font-semibold text-ink">{t('shell.notifications')}</h2>
          {items.length > 0 && propItems === null && (
            <button
              type="button"
              onClick={handleReadAll}
              className="text-xs font-medium text-brand-text hover:underline"
            >
              Mark all read
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">{t('shell.noNotifications')}</p>
        ) : (
          <ul className="divide-y divide-border py-1 text-xs">
            {items.map((n) => (
              <li key={n.notificationId} className="py-2">
                {n.linkPath ? (
                  <Link
                    to={n.linkPath}
                    onClick={() => setOpen(false)}
                    className="block hover:text-brand-text"
                  >
                    <p className="font-medium text-ink">{n.title}</p>
                    {n.body && <p className="text-ink-muted">{n.body}</p>}
                  </Link>
                ) : (
                  <>
                    <p className="font-medium text-ink">{n.title}</p>
                    {n.body && <p className="text-ink-muted">{n.body}</p>}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-border pt-2 text-right">
          <Link
            to="/notifications"
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-brand-text hover:underline"
          >
            {t('shell.viewAllNotifications')}
          </Link>
        </div>
      </Popover>
    </div>
  );
}
