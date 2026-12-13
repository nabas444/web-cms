import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listRegistrarRecords } from '../../api/endpoints/office.js';
import { completionPdfUrl } from '../../api/endpoints/requests.js';
import {
  Card,
  DataTable,
  FilterBar,
  PageHeader,
  Pagination,
  downloadCsv,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function RegistrarRecordsPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['registrar-records', q, page],
    queryFn: () => listRegistrarRecords({ q, page, pageSize: 20 }),
  });

  const rows = data?.items || [];

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/office/records/${r.requestId}`}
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
      key: 'completedAt',
      label: 'Completed',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.completedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'PDF',
      align: 'right',
      render: (r) => (
        <a
          href={completionPdfUrl(r.requestId)}
          target="_blank"
          rel="noreferrer"
          className="text-xs font-semibold text-brand-text hover:underline"
        >
          Download PDF
        </a>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Completed Records"
        breadcrumbs={[{ label: 'Home', to: '/office' }, { label: 'Completed Records' }]}
        subtitle="Registrar archive of completed student clearances in your college."
      />

      <FilterBar
        ariaLabel="Filter completed registrar records"
        searchValue={q}
        onSearchChange={(val) => {
          setQ(val);
          setPage(1);
        }}
        searchPlaceholder="Search reference, student name, or ID…"
        hasActiveFilters={Boolean(q)}
        onReset={() => {
          setQ('');
          setPage(1);
        }}
        onExport={() =>
          downloadCsv(
            'registrar-completed-records.csv',
            [
              { key: 'referenceNo', label: 'Reference' },
              { key: 'studentName', label: 'Student' },
              { key: 'studentNumber', label: 'Student ID' },
              { key: 'formName', label: 'Form' },
              { key: 'completedAt', label: 'Completed At' },
            ],
            rows
          )
        }
      />

      <Card title="Registrar completion archive">
        <div className="space-y-4">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.requestId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            sortable
            defaultSortKey="completedAt"
            defaultSortDir="desc"
            emptyTitle="No completed records yet"
            emptyDescription="Completed clearance records will appear here after final Registrar approval."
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
