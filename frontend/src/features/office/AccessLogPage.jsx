import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listMyAccessLog } from '../../api/endpoints/office.js';
import {
  Card,
  DataTable,
  InfoBanner,
  PageHeader,
  Pagination,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function AccessLogPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['office-access-log', page],
    queryFn: () => listMyAccessLog({ page, pageSize: 20 }),
  });

  const columns = [
    {
      key: 'viewedAt',
      label: 'Viewed at',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.viewedAt)}
        </span>
      ),
    },
    {
      key: 'referenceNo',
      label: 'Request ref',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.referenceNo}</span>,
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => (
        <span className="font-medium text-ink">
          {r.studentName}
          {r.studentNumber ? ` (${r.studentNumber})` : ''}
        </span>
      ),
    },
    {
      key: 'item',
      label: 'Item accessed',
      render: (r) => <StatusBadge tone="info" label={r.item} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Access Log"
        breadcrumbs={[{ label: 'Home', to: '/office' }, { label: 'My Access Log' }]}
        subtitle="Read-only audit log of opened photos and receipts (FR-113)."
        statusPills={<StatusBadge tone="info" label="Audit trail" />}
      />

      <InfoBanner
        tone="info"
        title="Automatic view logging (FR-113)"
        details="Every view of a student photo or police receipt is automatically recorded in this read-only audit trail."
      >
        Photo and receipt views are logged automatically.
      </InfoBanner>

      <Card title="Recorded views">
        <DataTable
          columns={columns}
          rows={data?.items || []}
          rowKey={(r) => r.viewId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search ref, student, or item…"
          searchAriaLabel="Search access log"
          searchKeys={['referenceNo', 'studentName', 'studentNumber', 'item']}
          sortable
          defaultSortKey="viewedAt"
          defaultSortDir="desc"
          emptyTitle="No access events yet"
          emptyDescription="Viewing a student photo or police receipt during task review will appear here."
        />

        {data && (
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={setPage}
          />
        )}
      </Card>
    </div>
  );
}
