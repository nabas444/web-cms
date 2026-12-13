import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listCollegeRecords } from '../../api/endpoints/college.js';
import {
  Card,
  DataTable,
  FilterBar,
  PageHeader,
  Pagination,
  StatusBadge,
  Tabs,
  downloadCsv,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const FILING_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'NEW', label: 'New' },
  { key: 'FILED', label: 'Filed' },
];

export function CollegeRecordsPage() {
  const [state, setState] = useState('ALL');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-records', state, q, page],
    queryFn: () => listCollegeRecords({ state, q, page, pageSize: 20 }),
  });

  const rows = data?.items || [];

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/college/records/${r.recordId}`}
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
      key: 'recordState',
      label: 'Filing state',
      render: (r) => (
        <StatusBadge tone={r.recordState === 'FILED' ? 'success' : 'info'} label={r.recordState} />
      ),
    },
    {
      key: 'completedAt',
      label: 'Completed',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.completedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Completed Records"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Completed Records' }]}
        subtitle="File completed clearance records received from the Registrar Office (BR-053)."
      />

      <FilterBar
        ariaLabel="Filter completed records"
        searchValue={q}
        onSearchChange={(val) => {
          setQ(val);
          setPage(1);
        }}
        searchPlaceholder="Search reference, student name, or ID…"
        hasActiveFilters={Boolean(q) || state !== 'ALL'}
        onReset={() => {
          setQ('');
          setState('ALL');
          setPage(1);
        }}
        onExport={() =>
          downloadCsv(
            `college-completed-records-${state.toLowerCase()}.csv`,
            [
              { key: 'referenceNo', label: 'Reference' },
              { key: 'studentName', label: 'Student' },
              { key: 'studentNumber', label: 'Student ID' },
              { key: 'formName', label: 'Form' },
              { key: 'recordState', label: 'Filing State' },
              { key: 'completedAt', label: 'Completed At' },
            ],
            rows
          )
        }
      />

      <Card title="College archive register">
        <div className="space-y-4">
          <Tabs
            ariaLabel="Record filing state tabs"
            items={FILING_TABS}
            activeKey={state}
            onChange={(next) => {
              setState(next);
              setPage(1);
            }}
          />
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.recordId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            sortable
            defaultSortKey="completedAt"
            defaultSortDir="desc"
            emptyTitle="No completed records"
            emptyDescription="Completed clearances will appear here after final Registrar approval."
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
