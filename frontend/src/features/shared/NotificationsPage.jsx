import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listNotifications } from '../../api/endpoints/notifications.js';
import {
  getNotificationMutationEpoch,
  unreadCountQueryKey,
  useMarkAllNotificationsRead,
  useMarkSingleNotificationRead,
  useUnreadNotificationCount,
} from '../../hooks/useUnreadNotifications.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  InfoBanner,
  PageHeader,
  Pagination,
  Skeleton,
  StatusBadge,
  Tabs,
} from '../../design-system/components/index.js';
import { formatDateTime } from './formatters.js';

const NOTIF_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'UNREAD', label: 'Unread' },
];

export function NotificationsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState('ALL');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);

  const { unreadCount } = useUnreadNotificationCount();
  const markAllRead = useMarkAllNotificationsRead();
  const markOneRead = useMarkSingleNotificationRead();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['notifications', 'list', tab, page],
    queryFn: async ({ signal }) => {
      const startEpoch = getNotificationMutationEpoch();
      const res = await listNotifications(
        {
          unreadOnly: tab === 'UNREAD' ? 'true' : undefined,
          page,
          pageSize: 20,
        },
        { signal }
      );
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
  });

  function handleReadAll() {
    setActionError(null);
    markAllRead.mutate(undefined, {
      onError: () => {
        setActionError('Could not mark all notifications as read. Please try again.');
      },
    });
  }

  function handleReadOne(notification) {
    if (notification.readAt) return;
    setActionError(null);
    markOneRead.mutate(
      { notificationId: notification.notificationId, wasUnread: true },
      {
        onError: () => {
          setActionError('Could not update notification status. Please try again.');
        },
      }
    );
  }

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        breadcrumbs={[{ label: 'Notifications' }]}
        subtitle="Alerts for your clearance requests and office decisions."
        statusPills={
          unreadCount > 0 ? (
            <StatusBadge
              tone="info"
              label={`${unreadCount > 99 ? '99+' : unreadCount} unread`}
            />
          ) : null
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            disabled={unreadCount === 0}
            loading={markAllRead.isPending}
            onClick={handleReadAll}
          >
            Mark all as read
          </Button>
        }
      />

      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      <Card>
        <div className="space-y-4">
          <Tabs
            items={NOTIF_TABS}
            activeKey={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            ariaLabel="Notification filter"
          />

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </div>
          ) : error ? (
            <ErrorState message={error.message} onRetry={refetch} />
          ) : items.length === 0 ? (
            <EmptyState
              icon="Bell"
              title="No notifications"
              description="You are all caught up."
            />
          ) : (
            <ul className="space-y-3">
              {items.map((n) => {
                const isUnread = !n.readAt;
                return (
                  <li
                    key={n.notificationId}
                    className={`rounded-2xl border p-4 transition ${
                      isUnread
                        ? 'border-brand/30 bg-surface shadow-card'
                        : 'border-border bg-surface-subtle'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <span
                        className={`relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isUnread
                            ? 'bg-brand-soft text-brand-text'
                            : 'border border-border bg-surface text-ink-subtle'
                        }`}
                      >
                        <Icons.Bell aria-hidden="true" className="h-4 w-4" />
                        {isUnread && (
                          <span
                            aria-label="Unread"
                            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-surface"
                          />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-ink">{n.title}</p>
                          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-ink-subtle tabular-nums">
                            <Icons.Clock aria-hidden="true" className="h-3 w-3" />
                            {formatDateTime(n.createdAt)}
                          </span>
                        </div>

                        {n.body && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                            {n.body}
                          </p>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                          {n.linkPath && (
                            <Link
                              to={n.linkPath}
                              onClick={() => handleReadOne(n)}
                              className="inline-flex items-center gap-1 font-semibold text-brand-text hover:underline"
                            >
                              <span>Open</span>
                              <Icons.ArrowRight aria-hidden="true" className="h-3 w-3" />
                            </Link>
                          )}
                          {isUnread && (
                            <button
                              type="button"
                              onClick={() => handleReadOne(n)}
                              className="font-semibold text-ink-muted hover:text-ink hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {data && (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
