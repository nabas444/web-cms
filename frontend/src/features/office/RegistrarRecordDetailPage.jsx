import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getRegistrarRecord } from '../../api/endpoints/office.js';
import {
  Card,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function RegistrarRecordDetailPage() {
  const { requestId } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['registrar-record', requestId],
    queryFn: () => getRegistrarRecord(requestId),
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.referenceNo}
        breadcrumbs={[
          { label: 'Home', to: '/office' },
          { label: 'Completed Records', to: '/office/records' },
          { label: 'Record detail' },
        ]}
        subtitle={`${data.formName} · ${data.formNoLabel}`}
        statusPills={<StatusBadge tone="success" label="Completed" />}
        actions={
          <>
            <a
              href={data.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              Download PDF
            </a>
            <Link
              to="/office/records"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Back to records
            </Link>
          </>
        }
      />

      <Card title="Record summary">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Student</dt>
            <dd className="mt-1 font-semibold text-ink">
              {data.studentName} ({data.studentNumber})
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Completed at</dt>
            <dd className="mt-1 font-semibold text-ink tabular-nums">
              {formatDateTime(data.completedAt)}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">SHA-256 fingerprint</dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-ink">{data.hashShort}…</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Verification URL</dt>
            <dd className="mt-1 truncate text-xs font-semibold text-brand-text">
              <a href={data.verifyUrl} target="_blank" rel="noreferrer" className="hover:underline">
                {data.verifyUrl}
              </a>
            </dd>
          </div>
        </dl>
      </Card>

      <Card title="Recorded approvals" subtitle="Immutable chronological sequence of office sign-offs.">
        <ol className="divide-y divide-border text-sm">
          {(data.approvals || []).map((a) => (
            <li
              key={`${a.sequenceNo}-${a.officeTitle}`}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div>
                <p className="font-semibold text-ink">
                  {a.sequenceNo}. {a.officeTitle}
                </p>
                <p className="text-xs text-ink-muted">{a.approverName}</p>
              </div>
              <span className="text-xs text-ink-subtle tabular-nums">
                {formatDateTime(a.decidedAt)}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
