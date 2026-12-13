import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listCollegeAudit } from '../../api/endpoints/college.js';
import {
  Card,
  DataTable,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function CollegeAuditPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-audit', page],
    queryFn: () => listCollegeAudit({ page, pageSize: 25 }),
  });

  const items = useMemo(() => data?.items || [], [data]);
  const distinctActors = useMemo(
    () => new Set(items.map((r) => r.actorName).filter(Boolean)).size,
    [items]
  );

  const columns = [
    {
      key: 'occurredAt',
      label: 'Timestamp',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.occurredAt)}
        </span>
      ),
    },
    {
      key: 'auditRef',
      label: 'Ref',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.auditRef}</span>,
    },
    {
      key: 'actorName',
      label: 'Actor',
      render: (r) => <span className="font-medium text-ink">{r.actorName}</span>,
    },
    {
      key: 'action',
      label: 'Action',
      render: (r) => <StatusBadge tone="info" label={r.action} />,
    },
    {
      key: 'entityType',
      label: 'Entity',
      render: (r) => <span className="text-xs text-ink-muted">{r.entityType}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="College Audit Log"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Audit Log' }]}
        subtitle="Append-only operational and administrative history scoped to your college (BR-067, DC-28)."
        statusPills={<StatusBadge tone="info" label="Immutable ledger" />}
      />

      <InfoBanner tone="info">
        Audit records are append-only and cannot be edited or deleted.
      </InfoBanner>

      <section aria-label="College audit summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Total College Events"
              value={data?.total ?? items.length}
              hint="Scoped to your college"
              accent="cobalt"
              icon="BookOpen"
            />
            <KpiCard
              label="Events on Current Page"
              value={items.length}
              hint={`Page ${data?.page ?? 1}`}
              accent="sky"
              icon="ListChecks"
            />
            <KpiCard
              label="Active Actors (Page)"
              value={distinctActors}
              hint="College officers & admins"
              accent="indigo"
              icon="Shield"
            />
          </>
        )}
      </section>

      <Card title="College audit trail" subtitle="Search loaded entries or export as CSV.">
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(r) => r.auditId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search ref, actor, action, or entity…"
          searchAriaLabel="Search college audit log"
          searchKeys={['auditRef', 'actorName', 'action', 'entityType']}
          sortable
          defaultSortKey="occurredAt"
          defaultSortDir="desc"
          exportFilename={`college-audit-page-${page}.csv`}
          emptyTitle="No audit entries yet"
          emptyDescription="College activity will appear here automatically."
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
