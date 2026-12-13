import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getCompletion } from '../../api/endpoints/requests.js';
import { Icons } from '../../design-system/icons.js';
import {
  Card,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function CompletedRecordPage() {
  const { requestId } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['completion-record', requestId],
    queryFn: () => getCompletion(requestId),
  });

  if (isLoading) return <Skeleton className="h-80 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Completion Record — ${data.referenceNo}`}
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking', to: '/student/requests' },
          { label: 'Completion record' },
        ]}
        subtitle={`${data.formName} · ${data.formNoLabel}`}
        statusPills={<StatusBadge tone="success" label="Completed" />}
        actions={
          <>
            <a
              href={data.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Download official PDF</span>
            </a>
            <Link
              to={`/student/requests/${requestId}`}
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
            >
              Back to request
            </Link>
          </>
        }
      />

      <InfoBanner tone="success" title="Clearance complete">
        Present your QR-verified PDF wherever official clearance proof is required.
      </InfoBanner>

      <Card title="Official clearance details">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Reference number</dt>
            <dd className="mt-1 font-mono text-sm font-bold text-ink">{data.referenceNo}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Student</dt>
            <dd className="mt-1 font-semibold text-ink">{data.studentName}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Completed at</dt>
            <dd className="mt-1 font-semibold text-ink tabular-nums">
              {formatDateTime(data.completedAt)}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Integrity hash (SHA-256)</dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-ink">{data.hashShort}…</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5 sm:col-span-2">
            <dt className="text-xs font-medium text-ink-subtle">Public QR verification link</dt>
            <dd className="mt-1 truncate text-xs font-semibold text-brand-text">
              <a href={data.verifyUrl} target="_blank" rel="noreferrer" className="hover:underline">
                {data.verifyUrl}
              </a>
            </dd>
          </div>
        </dl>
      </Card>

      <Card title="Recorded office approvals">
        <ol className="divide-y divide-border text-sm">
          {(data.approvals || []).map((a) => (
            <li
              key={`${a.sequenceNo}-${a.officeTitle}`}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-status-success-bg text-status-success-text">
                  <Icons.Check aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                <div>
                  <p className="font-semibold text-ink">
                    {a.sequenceNo}. {a.officeTitle}
                  </p>
                  <p className="text-xs text-ink-muted">{a.approverName}</p>
                </div>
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
