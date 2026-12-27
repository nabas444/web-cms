import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listAnnouncements, markAnnouncementRead } from '../../api/endpoints/notifications.js';
import { Icons } from '../../design-system/icons.js';
import {
  Card,
  EmptyState,
  ErrorState,
  InfoBanner,
  PageHeader,
  Pagination,
  Skeleton,
  StatusBadge,
  Tabs,
  Toggle,
} from '../../design-system/components/index.js';
import { formatDateTime } from './formatters.js';

const ANNOUNCEMENT_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'DEADLINES', label: 'Deadlines' },
  { key: 'UNIVERSITY', label: 'University' },
  { key: 'COLLEGE', label: 'My college' },
];

export function AnnouncementsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState({});
  const [readError, setReadError] = useState(null);
  const pageSize = 20;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['announcements', tab, unreadOnly, page],
    queryFn: () =>
      listAnnouncements({
        tab: tab === 'ALL' ? undefined : tab,
        unreadOnly: unreadOnly ? 'true' : undefined,
        page,
        pageSize,
      }),
  });

  async function handleAcknowledge(id) {
    setReadError(null);
    try {
      await markAnnouncementRead(id);
      await qc.invalidateQueries({ queryKey: ['announcements'] });
      await qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    } catch (err) {
      setReadError(err?.message || 'Unable to mark announcement as read.');
    }
  }

  function toggleExpand(id) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const items = Array.isArray(data) ? data : data?.items || [];
  const total = Array.isArray(data) ? data.length : Number(data?.total ?? items.length);
  const unreadCount = items.filter((a) => !a.isRead).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Announcements"
        breadcrumbs={[{ label: 'Announcements' }]}
        subtitle="University and college clearance deadlines and notices."
        statusPills={
          unreadCount > 0 ? <StatusBadge tone="info" label={`${unreadCount} unread`} /> : null
        }
      />

      {readError && <InfoBanner tone="danger">{readError}</InfoBanner>}

      <Card>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              items={ANNOUNCEMENT_TABS}
              activeKey={tab}
              onChange={(nextTab) => {
                setTab(nextTab);
                setPage(1);
              }}
              ariaLabel="Announcement scope filter"
            />
            <Toggle
              id="announcements-unread-only"
              label="Unread only"
              checked={unreadOnly}
              onChange={(next) => {
                setUnreadOnly(next);
                setPage(1);
              }}
            />
          </div>

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : error ? (
            <ErrorState message={error.message} onRetry={refetch} />
          ) : items.length === 0 ? (
            <EmptyState
              icon="Megaphone"
              title={unreadOnly ? 'All caught up' : 'No announcements'}
              description={
                unreadOnly
                  ? 'You have no unread notices in this category.'
                  : 'There are no published notices in this category.'
              }
            />
          ) : (
            <ul className="space-y-3">
              {items.map((a) => {
                const isDeadline = a.category === 'DEADLINE';
                const expanded = Boolean(expandedIds[a.announcementId]);
                const scopeLabel =
                  a.scope === 'UNIVERSITY'
                    ? 'University'
                    : a.collegeName || a.collegeCode || 'College';
                return (
                  <li
                    key={a.announcementId}
                    className={`rounded-2xl border p-4 transition ${
                      a.isRead
                        ? 'border-border bg-surface-subtle'
                        : 'border-brand/30 bg-surface shadow-card'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <span
                        className={`relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          isDeadline
                            ? 'bg-status-warning-bg text-status-warning-text'
                            : 'bg-brand-soft text-brand-text'
                        }`}
                      >
                        {isDeadline ? (
                          <Icons.Clock aria-hidden="true" className="h-5 w-5" />
                        ) : (
                          <Icons.Megaphone aria-hidden="true" className="h-5 w-5" />
                        )}
                        {!a.isRead && (
                          <span
                            aria-label="Unread announcement"
                            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-surface"
                          />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-sm font-bold text-ink">{a.title}</h2>
                            {a.isPinned && <StatusBadge tone="info" label="Pinned" />}
                            <StatusBadge
                              tone={isDeadline ? 'warning' : 'neutral'}
                              label={scopeLabel}
                            />
                            {a.isEdited && (
                              <StatusBadge
                                tone="neutral"
                                label="Edited"
                                title={
                                  a.editedAt
                                    ? `Edited ${formatDateTime(a.editedAt)}`
                                    : 'Edited after publication'
                                }
                              />
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-ink-subtle tabular-nums">
                            <Icons.Calendar aria-hidden="true" className="h-3 w-3" />
                            {formatDateTime(a.publishedAt)}
                          </span>
                        </div>

                        <p
                          className={`mt-1.5 whitespace-pre-line text-xs leading-relaxed text-ink-muted ${
                            expanded ? '' : 'line-clamp-2'
                          }`}
                        >
                          {a.body}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                          {a.body && a.body.length > 140 && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(a.announcementId)}
                              className="font-semibold text-brand-text hover:underline"
                            >
                              {expanded ? 'Show less' : 'Read more'}
                            </button>
                          )}
                          {!a.isRead && (
                            <button
                              type="button"
                              onClick={() => handleAcknowledge(a.announcementId)}
                              className="font-semibold text-ink-muted hover:text-brand-text hover:underline"
                            >
                              Mark as read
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
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(nextPage) => setPage(nextPage)}
          />
        </div>
      </Card>
    </div>
  );
}
