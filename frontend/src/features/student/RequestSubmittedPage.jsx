import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getMyRequest } from '../../api/endpoints/requests.js';
import {
  Card,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { statusTone } from '../shared/statusMaps.js';

export function RequestSubmittedPage() {
  const { requestId } = useParams();
  const { t } = useTranslation();
  const { data: req, isLoading, error, refetch } = useQuery({
    queryKey: ['my-request', requestId],
    queryFn: () => getMyRequest(requestId),
  });

  if (isLoading) return <Skeleton className="h-48 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const firstOffice = req.route?.find((s) => s.state === 'PENDING')?.officeTitle;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Request submitted"
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking', to: '/student/requests' },
          { label: 'Submitted' },
        ]}
        subtitle={`${req.formName} · ${req.formNoLabel}`}
        statusPills={
          <StatusBadge
            tone={statusTone(req.status)}
            label={t(`status.${req.status}`, req.status)}
          />
        }
      />

      <InfoBanner tone="success" title="Clearance request submitted">
        Assigned <strong>{req.referenceNo}</strong> and routed to{' '}
        <strong>{firstOffice || 'the first office'}</strong>.
      </InfoBanner>

      <Card title="Submission summary">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Reference No.</dt>
            <dd className="mt-1 font-mono text-sm font-bold text-ink">{req.referenceNo}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
            <dt className="text-xs font-medium text-ink-subtle">Current office</dt>
            <dd className="mt-1 font-semibold text-ink">{firstOffice || 'First office'}</dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            to={`/student/requests/${requestId}`}
            className="inline-flex min-h-[40px] items-center rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            Track request status
          </Link>
          <Link
            to="/student"
            className="inline-flex min-h-[40px] items-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
          >
            Back to dashboard
          </Link>
        </div>
      </Card>
    </div>
  );
}
