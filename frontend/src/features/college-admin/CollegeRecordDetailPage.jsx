import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getCollegeRecord, markRecordFiled } from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function CollegeRecordDetailPage() {
  const { recordId } = useParams();
  const [filing, setFiling] = useState(false);
  const [actionError, setActionError] = useState(null);

  const { data: rec, isLoading, error, refetch } = useQuery({
    queryKey: ['college-record', recordId],
    queryFn: () => getCollegeRecord(recordId),
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleFile() {
    setFiling(true);
    setActionError(null);
    try {
      await markRecordFiled(recordId);
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Could not mark record as filed. Please try again.');
    } finally {
      setFiling(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={rec.referenceNo}
        breadcrumbs={[
          { label: 'Home', to: '/college' },
          { label: 'Completed Records', to: '/college/records' },
          { label: 'Record detail' },
        ]}
        subtitle={`${rec.formName} · ${rec.formNoLabel}`}
        statusPills={
          <StatusBadge
            tone={rec.recordState === 'FILED' ? 'success' : 'info'}
            label={rec.recordState}
          />
        }
        actions={
          <>
            {rec.recordState === 'NEW' && (
              /* DC-15: primary-blue button, never green; request status remains COMPLETED */
              <Button variant="primary" size="sm" loading={filing} onClick={handleFile}>
                Mark as filed
              </Button>
            )}
            <a
              href={rec.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[36px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Download PDF
            </a>
            <Link
              to="/college/records"
              className="inline-flex min-h-[36px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              Back
            </Link>
          </>
        }
      />

      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      <InfoBanner
        tone="info"
        title="Archive filing confirmation"
        details={`Filing records receipt in your college archive. The clearance request status remains ${rec.requestStatus}.`}
      >
        Logs college archive receipt — status remains <strong>{rec.requestStatus}</strong>.
      </InfoBanner>

      <Card title="Record summary">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Student</dt>
            <dd className="mt-1 font-semibold text-ink">
              {rec.studentName} ({rec.studentNumber})
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Completed at</dt>
            <dd className="mt-1 font-semibold text-ink tabular-nums">
              {formatDateTime(rec.completedAt)}
            </dd>
          </div>
          {rec.filedAt && (
            <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
              <dt className="text-xs font-medium text-ink-subtle">Filed at</dt>
              <dd className="mt-1 font-semibold text-ink tabular-nums">
                {formatDateTime(rec.filedAt)}
              </dd>
            </div>
          )}
        </dl>
      </Card>
    </div>
  );
}
