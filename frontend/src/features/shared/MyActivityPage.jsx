import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext.jsx';
import {
  getMyActivityExportUrl,
  getMyActivitySummary,
  listMyActivity,
} from '../../api/endpoints/audit.js';
import { Icons } from '../../design-system/icons.js';
import {
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  Pagination,
  Skeleton,
  StatusBadge,
  Toast,
} from '../../design-system/components/index.js';
import { formatDateTime } from './formatters.js';

const CATEGORY_OPTIONS = [
  { value: 'ALL', label: 'All events' },
  { value: 'AUTH', label: 'Sign-ins & security' },
  { value: 'PROFILE', label: 'Profile updates' },
  { value: 'WORKFLOW', label: 'Clearance & actions' },
];

const DATE_PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
];

function ActivityTimelineList({ items }) {
  if (!items || items.length === 0) {
    return (
      <EmptyState
        title="No activity recorded"
        description="Sign-ins, profile updates, and clearance actions will appear here."
      />
    );
  }
  return (
    <ol className="relative space-y-3 border-l-2 border-border pl-4">
      {items.map((item) => (
        <li
          key={item.auditId}
          className="relative rounded-xl border border-border bg-surface-subtle/40 px-4 py-3"
        >
          <span
            aria-hidden="true"
            className="absolute -left-[23px] top-4 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-surface"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <StatusBadge tone={item.tone || 'info'} label={item.label} />
              {item.outcome === 'FAILED' && <StatusBadge tone="danger" label="Failed" />}
              {item.browserSummary && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                  <Icons.Monitor aria-hidden="true" className="h-3 w-3 text-ink-subtle" />
                  {item.browserSummary}
                </span>
              )}
            </div>
            <span className="whitespace-nowrap text-xs text-ink-subtle tabular-nums">
              {formatDateTime(item.occurredAt)}
            </span>
          </div>
          {item.summary && (
            <p className="mt-1.5 text-xs text-ink-muted break-words">{item.summary}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * Self-scoped "My activity" page for ALL 4 roles (/my-activity).
 * - Students receive a lighter Timeline view (no DataTable, no CSV export).
 * - Staff & Admins receive Table/Timeline views + CSV export of their own events.
 * - Shows browser summary only (never IP address or other users' data).
 */
export function MyActivityPage() {
  const { user } = useAuth();
  const isStudent = user?.primaryRoleCode === 'ROLE_STUDENT';

  const [dateRange, setDateRange] = useState('30d');
  const [category, setCategory] = useState('ALL');
  const [viewMode, setViewMode] = useState(isStudent ? 'timeline' : 'table');
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState(null);

  const queryParams = useMemo(
    () => ({
      dateRange: dateRange === 'all' ? undefined : dateRange,
      category,
      page,
      pageSize: 20,
    }),
    [dateRange, category, page]
  );

  const summaryQuery = useQuery({
    queryKey: ['my-activity-summary'],
    queryFn: getMyActivitySummary,
  });

  const listQuery = useQuery({
    queryKey: ['my-activity-list', queryParams],
    queryFn: () => listMyActivity(queryParams),
  });

  const kpis = summaryQuery.data?.kpis;
  const chartData = useMemo(() => summaryQuery.data?.chart || [], [summaryQuery.data?.chart]);
  const chartMax = useMemo(() => {
    const m = chartData.reduce((acc, r) => Math.max(acc, r.events || 0), 0);
    return m <= 4 ? 4 : Math.ceil(m / 2) * 2;
  }, [chartData]);
  const chartTicks = useMemo(() => [0, Math.round(chartMax / 2), chartMax], [chartMax]);

  const items = listQuery.data?.items || [];
  const pagination = listQuery.data?.pagination;

  function handleExport() {
    if (isStudent) return;
    const url = getMyActivityExportUrl({
      dateRange: dateRange === 'all' ? undefined : dateRange,
      category,
    });
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setToast({ tone: 'info', message: 'Your activity export started.' });
  }

  const columns = [
    {
      key: 'occurredAt',
      label: 'Time',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.occurredAt)}
        </span>
      ),
    },
    {
      key: 'label',
      label: 'Event',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={r.tone || 'info'} label={r.label} />
          {r.outcome === 'FAILED' && <StatusBadge tone="danger" label="Failed" />}
        </div>
      ),
    },
    {
      key: 'browserSummary',
      label: 'Browser',
      render: (r) => (
        <span className="text-xs text-ink-muted">{r.browserSummary || '—'}</span>
      ),
    },
    {
      key: 'summary',
      label: 'Details',
      sortable: false,
      render: (r) => (
        <span className="text-xs text-ink-muted break-words">{r.summary || '—'}</span>
      ),
    },
  ];

  const hasFilters = dateRange !== '30d' || category !== 'ALL';

  return (
    <div className="space-y-6">
      <PageHeader
        title="My activity"
        breadcrumbs={[{ label: 'Home', to: user?.homePath || '/' }, { label: 'My activity' }]}
        subtitle="Your sign-ins, profile changes, and actions on this account."
        statusPills={<StatusBadge tone="info" label="Permanent append-only ledger" />}
      />

      {summaryQuery.error && (
        <ErrorState message={summaryQuery.error.message} onRetry={summaryQuery.refetch} />
      )}

      {/* 3 KPI Cards */}
      <section aria-label="My activity metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {summaryQuery.isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Sign-ins (30 days)"
              value={kpis?.signIns30d ?? 0}
              hint="Verified AAU Google sessions"
              accent="cobalt"
              icon="ShieldCheck"
            />
            <KpiCard
              label="Last sign-in"
              value={kpis?.lastSignInAt ? formatDateTime(kpis.lastSignInAt) : '—'}
              hint="Most recent session"
              accent="sky"
              icon="Clock"
            />
            <KpiCard
              label="Actions this month"
              value={kpis?.actionsThisMonth ?? 0}
              hint="Recorded for your account"
              accent="emerald"
              icon="ListChecks"
            />
          </>
        )}
      </section>

      {/* Compact Activity Chart */}
      <LineChartCard
        title="Recent account activity"
        subtitle="Daily events over the last 14 days."
        data={chartData}
        xKey="label"
        yKey="events"
        yLabel="Events"
        yUnit=""
        yDomain={[0, chartMax]}
        yTicks={chartTicks}
        secondaryMetrics={[{ key: 'signIns', label: 'Sign-ins' }]}
        isLoading={summaryQuery.isLoading}
        emptyTitle="No recent activity"
        emptyDescription="Your sign-ins and actions will chart here automatically."
      />

      {/* FilterBar (No CSV export for Students) */}
      <FilterBar
        ariaLabel="Filter my activity"
        dateRange={dateRange}
        datePresets={DATE_PRESETS}
        onDateRangeChange={(v) => {
          setDateRange(v);
          setPage(1);
        }}
        selects={[
          {
            id: 'my-activity-category',
            ariaLabel: 'Filter by event category',
            value: category,
            onChange: (v) => {
              setCategory(v);
              setPage(1);
            },
            options: CATEGORY_OPTIONS,
          },
        ]}
        hasActiveFilters={hasFilters}
        onReset={() => {
          setDateRange('30d');
          setCategory('ALL');
          setPage(1);
        }}
        onExport={isStudent ? null : handleExport}
        exportLabel="Export CSV"
      />

      {/* Main Activity List (Timeline-only for Students; Table/Timeline for Staff & Admins) */}
      <Card
        title="Activity history"
        subtitle="Showing events for your own account only."
        action={
          !isStudent ? (
            <div
              role="group"
              aria-label="Activity view mode"
              className="inline-flex rounded-xl border border-border bg-surface-subtle p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === 'table'
                    ? 'bg-surface text-brand-text shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Table
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'timeline'}
                onClick={() => setViewMode('timeline')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === 'timeline'
                    ? 'bg-surface text-brand-text shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Timeline
              </button>
            </div>
          ) : null
        }
      >
        {listQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : listQuery.error ? (
          <ErrorState message={listQuery.error.message} onRetry={listQuery.refetch} />
        ) : isStudent || viewMode === 'timeline' ? (
          <ActivityTimelineList items={items} />
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(r) => r.auditId}
            sortable
            mobileMode="scroll"
            emptyTitle="No matching activity"
            emptyDescription="Try widening the date range or clearing category filters."
          />
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="mt-4">
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </Card>

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}
