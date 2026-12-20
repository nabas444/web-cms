import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { listCollegeRequests } from '../../api/endpoints/college.js';
import {
  ActiveFilterChips,
  Card,
  DataTable,
  FilterBar,
  InfoBanner,
  PageHeader,
  Pagination,
  StatusBadge,
  Tabs,
  downloadCsv,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

const REQUEST_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'IN_REVIEW', label: 'In review' },
  { key: 'OVERDUE', label: 'Overdue' },
  { key: 'RETURNED', label: 'Returned' },
  { key: 'COMPLETED', label: 'Completed' },
];

export function CollegeRequestsPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = String(searchParams.get('tab') || 'ALL').toUpperCase();
  const [tab, setTab] = useState(
    REQUEST_TABS.some((item) => item.key === initialTab) ? initialTab : 'ALL'
  );
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [page, setPage] = useState(1);

  const dateRange = searchParams.get('dateRange') || '';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-requests', tab, q, dateRange, from, to, page],
    queryFn: () =>
      listCollegeRequests({
        tab,
        q,
        ...(dateRange ? { dateRange } : {}),
        ...(dateRange === 'custom' && from ? { from } : {}),
        ...(dateRange === 'custom' && to ? { to } : {}),
        page,
        pageSize: 20,
      }),
  });

  const activeChips = useMemo(() => {
    const chips = [];
    if (tab !== 'ALL') {
      const label = REQUEST_TABS.find((i) => i.key === tab)?.label || tab;
      chips.push({
        key: 'tab',
        label: `Status: ${label}`,
        onRemove: () => {
          setTab('ALL');
          setPage(1);
          const next = new URLSearchParams(searchParams);
          next.delete('tab');
          setSearchParams(next, { replace: true });
        },
      });
    }
    if (dateRange) {
      const periodLabel =
        dateRange === 'custom' && from && to
          ? `${from} to ${to}`
          : dateRange === '7d'
            ? 'Last 7 days'
            : dateRange === '30d'
              ? 'Last 30 days'
              : dateRange === 'all'
                ? 'All time'
                : dateRange;
      chips.push({
        key: 'period',
        label: `Period: ${periodLabel}`,
        onRemove: () => {
          setPage(1);
          const next = new URLSearchParams(searchParams);
          next.delete('dateRange');
          next.delete('from');
          next.delete('to');
          setSearchParams(next, { replace: true });
        },
      });
    }
    return chips;
  }, [tab, dateRange, from, to, searchParams, setSearchParams]);

  const rows = data?.items || [];

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/college/requests/${r.requestId}`}
          className="font-mono text-xs font-semibold text-brand-text hover:underline"
        >
          {r.referenceNo}
        </Link>
      ),
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.studentName}</p>
          <p className="text-xs text-ink-subtle">{r.studentNumber}</p>
        </div>
      ),
    },
    { key: 'formName', label: 'Form' },
    {
      key: 'currentOfficeTitle',
      label: 'Current office',
      render: (r) => <span className="text-ink-muted">{r.currentOfficeTitle || '—'}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)} label={t(`status.${r.status}`, r.status)} />
      ),
    },
    {
      key: 'updatedAt',
      label: 'Updated',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.updatedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="College Requests"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College Requests' }]}
        subtitle="Submitted clearance requests within your college."
      />

      <InfoBanner
        tone="info"
        title="Read-only monitoring (BR-007, FR-017, DC-14)"
        details="You can inspect progress, send reminders, or reassign stalled tasks within your college, but never approve or return requests."
      >
        Inspect progress, remind, or reassign — no approve or return.
      </InfoBanner>

      <FilterBar
        ariaLabel="Filter college requests"
        searchValue={q}
        onSearchChange={(val) => {
          setQ(val);
          setPage(1);
        }}
        searchPlaceholder="Search reference, student name, or ID…"
        hasActiveFilters={Boolean(q) || tab !== 'ALL' || Boolean(dateRange)}
        onReset={() => {
          setQ('');
          setTab('ALL');
          setPage(1);
          setSearchParams({}, { replace: true });
        }}
        onExport={() =>
          downloadCsv(
            `college-requests-${tab.toLowerCase()}.csv`,
            [
              { key: 'referenceNo', label: 'Reference' },
              { key: 'studentName', label: 'Student' },
              { key: 'studentNumber', label: 'Student ID' },
              { key: 'formName', label: 'Form' },
              { key: 'currentOfficeTitle', label: 'Current Office' },
              { key: 'status', label: 'Status' },
              { key: 'updatedAt', label: 'Updated' },
            ],
            rows
          )
        }
      />

      <ActiveFilterChips
        chips={activeChips}
        onClearAll={() => {
          setQ('');
          setTab('ALL');
          setPage(1);
          setSearchParams({}, { replace: true });
        }}
      />

      <Card title="Submitted requests" subtitle="Filter by workflow state or open a request to send reminders.">
        <div className="space-y-4">
          <Tabs
            ariaLabel="Request status tabs"
            items={REQUEST_TABS}
            activeKey={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
          />
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.requestId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            sortable
            defaultSortKey="updatedAt"
            defaultSortDir="desc"
            emptyTitle="No matching requests"
            emptyDescription="No submitted college requests match this filter."
          />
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
