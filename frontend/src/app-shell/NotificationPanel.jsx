import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { listNotifications } from '../api/endpoints/notifications.js';
import {
  getNotificationMutationEpoch,
  unreadCountQueryKey,
  useMarkAllNotificationsRead,
  useMarkBatchNotificationsRead,
  useMarkSingleNotificationRead,
  useUnreadNotificationCount,
} from '../hooks/useUnreadNotifications.js';
import { InfoBanner, Popover, Skeleton } from '../design-system/components/index.js';
import { Icons } from '../design-system/icons.js';
import { useAuth } from '../auth/AuthContext.jsx';

const PANEL_PAGE_SIZE = 10;

function formatBellAriaLabel(unread, fallbackLabel) {
  if (unread <= 0) return fallbackLabel;
  if (unread === 1) return '1 unread notification';
  return `${unread > 99 ? '99+' : unread} unread notifications`;
}

export function NotificationPanel({ items: propItems = null }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [highlightedIds, setHighlightedIds] = useState(() => new Set());
  const [actionError, setActionError] = useState(null);
  const [failedBatchIds, setFailedBatchIds] = useState([]);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Tracks IDs already sent to read-batch during the current open panel session
  // so repeated renders or open/close cycles never trigger duplicate requests.
  const seenInSessionRef = useRef(new Set());
  const prevUnreadRef = useRef(null);

  const { unreadCount } = useUnreadNotificationCount();
  const markBatchRead = useMarkBatchNotificationsRead();
  const markAllRead = useMarkAllNotificationsRead();
  const markOneRead = useMarkSingleNotificationRead();

  const {
    data,
    isLoading,
    isError,
    isSuccess,
    error,
    refetch,
  } = useQuery({
    queryKey: ['notifications', 'popover', user?.userId ?? 'anon'],
    queryFn: async ({ signal }) => {
      const startEpoch = getNotificationMutationEpoch();
      const res = await listNotifications({ page: 1, pageSize: PANEL_PAGE_SIZE }, { signal });
      // Sync authoritative unread count from list fetch only if no mark-read mutation ran mid-flight
      if (
        typeof res?.unreadCount === 'number' &&
        startEpoch === getNotificationMutationEpoch() &&
        user?.userId
      ) {
        qc.setQueryData(unreadCountQueryKey(user.userId), {
          unreadCount: Math.max(0, Number(res.unreadCount)),
        });
      }
      return res;
    },
    enabled: open && propItems === null && Boolean(user?.userId),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: open ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

  const items = propItems ?? data?.items ?? [];

  // Politely announce unread count changes to screen readers
  useEffect(() => {
    if (prevUnreadRef.current === null) {
      prevUnreadRef.current = unreadCount;
      return;
    }
    if (prevUnreadRef.current !== unreadCount) {
      prevUnreadRef.current = unreadCount;
      setLiveAnnouncement(
        unreadCount === 0
          ? 'All notifications read'
          : unreadCount === 1
            ? '1 unread notification'
            : `${unreadCount > 99 ? '99+' : unreadCount} unread notifications`
      );
    }
  }, [unreadCount]);

  // Clear per-open visual "New" highlight snapshot and seen tracking when panel closes
  useEffect(() => {
    if (!open) {
      seenInSessionRef.current = new Set();
      setHighlightedIds(new Set());
      setActionError(null);
      setFailedBatchIds([]);
    }
  }, [open]);

  // Mark ONLY the notifications that actually loaded and rendered in the open panel.
  // Also handles newly arriving unread items while the panel stays open.
  useEffect(() => {
    if (!open || propItems !== null || !isSuccess || isError) return;
    const loadedItems = data?.items || [];
    const unreadToMark = loadedItems
      .filter((n) => !n.readAt && !seenInSessionRef.current.has(Number(n.notificationId)))
      .map((n) => Number(n.notificationId));

    if (unreadToMark.length === 0) return;

    for (const id of unreadToMark) {
      seenInSessionRef.current.add(id);
    }
    setHighlightedIds((prev) => {
      const next = new Set(prev);
      for (const id of unreadToMark) next.add(id);
      return next;
    });
    setActionError(null);

    markBatchRead.mutate(
      { notificationIds: unreadToMark },
      {
        onSuccess: () => {
          setFailedBatchIds([]);
        },
        onError: () => {
          // Keep IDs in seenInSessionRef to prevent an auto-retry loop; user can click Retry
          setFailedBatchIds(unreadToMark);
          setActionError('Could not mark notifications as read. Please try again.');
        },
      }
    );
    // Intentionally exclude markBatchRead object identity so this runs only when open/data changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, propItems, isSuccess, isError, data]);

  function handleRetryBatch() {
    if (failedBatchIds.length === 0) return;
    setActionError(null);
    const ids = [...failedBatchIds];
    markBatchRead.mutate(
      { notificationIds: ids },
      {
        onSuccess: () => {
          setFailedBatchIds([]);
        },
        onError: () => {
          setActionError('Could not mark notifications as read. Please try again.');
        },
      }
    );
  }

  function handleMarkAll() {
    setActionError(null);
    markAllRead.mutate(undefined, {
      onError: () => {
        setActionError('Could not mark all notifications as read. Please try again.');
      },
    });
  }

  function handleItemClick(notification) {
    if (propItems === null && !notification.readAt) {
      markOneRead.mutate({
        notificationId: notification.notificationId,
        wasUnread: true,
      });
    }
    setOpen(false);
  }

  const remainingUnreadAfterShown = unreadCount;

  return (
    <div className="relative">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      <button
        type="button"
        aria-label={formatBellAriaLabel(unreadCount, t('shell.notifications'))}
        aria-expanded={open}
        aria-haspopup="dialog"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-brand-text focus:outline-none focus:ring-2 focus:ring-brand/40"
      >
        <Icons.Bell aria-hidden="true" className="h-[18px] w-[18px]" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-badge"
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-status-danger px-1 text-[10px] font-bold leading-none text-white ring-2 ring-surface tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="w-80 sm:w-96">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-ink">{t('shell.notifications')}</h2>
            {remainingUnreadAfterShown > 0 && (
              <span className="rounded-full bg-status-info-bg px-2 py-0.5 text-[11px] font-semibold text-status-info-text tabular-nums">
                {remainingUnreadAfterShown > 99 ? '99+' : remainingUnreadAfterShown} more unread
              </span>
            )}
          </div>
          {propItems === null && (unreadCount > 0 || items.some((n) => !n.readAt)) && (
            <button
              type="button"
              disabled={markAllRead.isPending}
              onClick={handleMarkAll}
              className="text-xs font-medium text-brand-text hover:underline disabled:opacity-50"
            >
              Mark all as read
            </button>
          )}
        </div>

        {actionError && (
          <div className="space-y-1.5 pt-2">
            <InfoBanner tone="danger">{actionError}</InfoBanner>
            {failedBatchIds.length > 0 && (
              <div className="text-right">
                <button
                  type="button"
                  onClick={handleRetryBatch}
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  Retry marking as read
                </button>
              </div>
            )}
          </div>
        )}

        {propItems === null && isLoading ? (
          <div className="space-y-2 py-3">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : propItems === null && isError ? (
          <div className="space-y-2 py-4 text-center">
            <p className="text-xs text-status-danger">
              {error?.message || 'Could not load notifications.'}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="text-xs font-semibold text-brand-text hover:underline"
            >
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">{t('shell.noNotifications')}</p>
        ) : (
          <ul className="max-h-80 divide-y divide-border overflow-y-auto py-1 text-xs">
            {items.map((n) => {
              const isNewCue = highlightedIds.has(Number(n.notificationId)) || !n.readAt;
              const content = (
                <div className="flex items-start gap-2">
                  {isNewCue && (
                    <span
                      aria-label="New"
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-semibold text-ink">{n.title}</p>
                      {isNewCue && (
                        <span className="shrink-0 rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                          New
                        </span>
                      )}
                    </div>
                    {n.body && (
                      <p className="mt-0.5 line-clamp-2 text-ink-muted">{n.body}</p>
                    )}
                  </div>
                </div>
              );

              return (
                <li
                  key={n.notificationId}
                  className={`rounded-lg px-2 py-2 transition ${
                    isNewCue ? 'bg-brand-soft/40' : ''
                  }`}
                >
                  {n.linkPath ? (
                    <Link
                      to={n.linkPath}
                      onClick={() => handleItemClick(n)}
                      className="block rounded-md focus:outline-none focus:ring-2 focus:ring-brand/40"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div onClick={() => handleItemClick(n)}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
          <span className="text-[11px] text-ink-subtle">
            {remainingUnreadAfterShown > 0
              ? `${remainingUnreadAfterShown} remaining unread`
              : items.length > 0
                ? 'Up to date'
                : ''}
          </span>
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
