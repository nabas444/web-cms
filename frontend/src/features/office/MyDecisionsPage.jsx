import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listMyDecisions } from '../../api/endpoints/office.js';
import {
  Card,
  DataTable,
  PageHeader,
  Pagination,
  StatusBadge,
  Tabs,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

const DECISION_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'RETURNED', label: 'Returned' },
];

export function MyDecisionsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('ALL');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['office-decisions', tab, page],
    queryFn: () => listMyDecisions({ tab: tab === 'ALL' ? undefined : tab, page, pageSize: 20 }),
  });

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.referenceNo}</span>,
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => <span className="font-semibold text-ink">{r.studentName}</span>,
    },
    { key: 'formName', label: 'Form' },
    {
      key: 'decisionType',
      label: 'Decision',
      render: (r) => (
        <StatusBadge
          tone={statusTone(r.decisionType)}
          label={t(`status.${r.decisionType}`, r.decisionType)}
        />
      ),
    },
    {
      key: 'reason',
      label: 'Return reason',
      render: (r) => <span className="text-xs text-ink-muted">{r.reason || '—'}</span>,
    },
    {
      key: 'decidedAt',
      label: 'Recorded',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.decidedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Decisions"
        breadcrumbs={[{ label: 'Home', to: '/office' }, { label: 'My Decisions' }]}
        subtitle="Audit history of approvals and returns you have recorded."
      />

      <Card title="Decision log" subtitle="Search loaded entries, filter by decision type, or export.">
        <div className="space-y-4">
          <Tabs
            items={DECISION_TABS}
            activeKey={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            ariaLabel="Decision filter"
          />

          <DataTable
            columns={columns}
            rows={data?.items || []}
            rowKey={(r) => r.decisionId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            searchable
            searchPlaceholder="Search reference, student, or reason…"
            searchAriaLabel="Search my decisions"
            searchKeys={['referenceNo', 'studentName', 'formName', 'reason']}
            sortable
            defaultSortKey="decidedAt"
            defaultSortDir="desc"
            exportFilename={`office-my-decisions-${tab.toLowerCase()}.csv`}
            emptyTitle="No decisions recorded yet"
            emptyDescription="Decisions you record from the Task Queue will appear here."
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
