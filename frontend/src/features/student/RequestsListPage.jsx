import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { listMyRequests } from '../../api/endpoints/requests.js';
import { Icons } from '../../design-system/icons.js';
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  SearchInput,
  Skeleton,
  StatusBadge,
  Tabs,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'IN_REVIEW', label: 'In review' },
  { key: 'RETURNED', label: 'Returned' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'DRAFT', label: 'Drafts' },
];

export function RequestsListPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['my-requests', status, q, page],
    queryFn: () => listMyRequests({ status: status || undefined, q: q || undefined, page }),
  });

  function actionLink(row) {
    if (row.primaryAction === 'CONTINUE') {
      return { to: `/student/requests/${row.requestId}/edit/part-1`, label: 'Continue draft', primary: true };
    }
    if (row.primaryAction === 'CORRECT') {
      return { to: `/student/requests/${row.requestId}/correct`, label: 'Fix & resubmit', primary: true };
    }
    if (row.primaryAction === 'DOWNLOAD_PDF') {
      return { to: `/student/requests/${row.requestId}/record`, label: 'View PDF', primary: true };
    }
    return { to: `/student/requests/${row.requestId}`, label: 'View progress', primary: false };
  }

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Clearance Requests"
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking' },
        ]}
        subtitle="Track active requests, drafts, and completed records."
        actions={
          <Link
            to="/student/request"
            className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            New request
          </Link>
        }
      />

      <Card>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            ariaLabel="Filter requests by status"
            items={STATUS_TABS}
            activeKey={status}
            onChange={(key) => {
              setStatus(key);
              setPage(1);
            }}
          />
          <div className="w-full sm:w-64">
            <SearchInput
              value={q}
              onChange={(val) => {
                setQ(val);
                setPage(1);
              }}
              placeholder="Search reference or form…"
            />
          </div>
        </div>

        {error && <ErrorState message={error.message} onRetry={refetch} />}

        {isLoading && (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        )}

        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon="FileText"
            title="No clearance requests found"
            description="Start a new clearance request or switch the status filter."
          />
        )}

        {!isLoading && !error && items.length > 0 && (
          <ul className="space-y-3">
            {items.map((row) => {
              const link = actionLink(row);
              return (
                <li
                  key={row.requestId}
                  className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-subtle p-4 transition hover:border-brand/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/student/requests/${row.requestId}`}
                        className="font-mono text-sm font-bold text-ink hover:text-brand-text hover:underline"
                      >
                        {row.referenceNo || 'Draft request'}
                      </Link>
                      <StatusBadge
                        tone={statusTone(row.status)}
                        label={t(`status.${row.status}`, row.status)}
                      />
                    </div>
                    <p className="text-xs font-medium text-ink-muted">{row.formName}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-subtle">
                      <span className="inline-flex items-center gap-1">
                        <Icons.Building2 aria-hidden="true" className="h-3.5 w-3.5" />
                        {row.currentOfficeTitle || 'No pending office'}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Icons.Clock aria-hidden="true" className="h-3.5 w-3.5" />
                        Updated {formatDateTime(row.updatedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      to={link.to}
                      className={
                        link.primary
                          ? 'inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover'
                          : 'inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle'
                      }
                    >
                      <span>{link.label}</span>
                      <Icons.ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {data && (
          <div className="mt-4">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
