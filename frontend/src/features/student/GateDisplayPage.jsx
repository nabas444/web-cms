import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getGateView } from '../../api/endpoints/requests.js';
import {
  Avatar,
  Card,
  ErrorState,
  InfoBanner,
  RouteDots,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { statusTone } from '../shared/statusMaps.js';

/**
 * Phone-sized Gate Display for Lost ID (360-390 px safe, STU-46, BR-005, DC-21).
 * Read-only: changes no status; gate guards have no account.
 */
export function GateDisplayPage() {
  const { requestId } = useParams();
  const { t } = useTranslation();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['gate-view', requestId],
    queryFn: () => getGateView(requestId),
  });

  if (isLoading) return <Skeleton className="mx-auto h-96 max-w-sm rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  return (
    <div className="mx-auto max-w-sm space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold text-ink">AAU Gate Display</h1>
        <Link
          to={`/student/requests/${requestId}`}
          className="text-xs font-semibold text-brand-text hover:underline"
        >
          Back
        </Link>
      </div>

      {/* Centered identity card matching STU-46 */}
      <Card>
        <div className="flex flex-col items-center text-center">
          <Avatar name={data.student.fullName} photoUrl={data.student.photoUrl} size="lg" />
          <p className="mt-3 text-base font-bold text-ink">{data.student.fullName}</p>
          <p className="text-xs text-ink-muted">
            {data.student.studentNumber} · {data.student.collegeCode}
            {data.student.yearLabel ? ` · Year ${data.student.yearLabel}` : ''}
          </p>
        </div>
      </Card>

      {/* Reference + Route progress (actual request status per DC-21) */}
      <Card>
        <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <p className="text-xs text-ink-subtle">Reference</p>
            <p className="font-mono text-sm font-bold text-ink">{data.referenceNo || 'Draft'}</p>
          </div>
          <StatusBadge
            tone={statusTone(data.status)}
            label={t(`status.${data.status}`, data.status)}
          />
        </div>
        <div className="pt-3">
          <RouteDots steps={data.route || []} showLabels />
        </div>
      </Card>

      {/* Police receipt dashed callout matching STU-46 */}
      <Card title="Police receipt">
        <div className="rounded-xl border border-dashed border-status-info-border bg-status-info-bg px-3 py-3 text-center text-xs text-status-info-text">
          {data.policeReceipt?.receiptNo ? (
            <>
              <p className="font-semibold text-ink">
                Receipt no. {data.policeReceipt.receiptNo}
                {data.policeReceipt.receiptDate ? ` · ${data.policeReceipt.receiptDate}` : ''}
              </p>
              {data.policeReceipt.station && (
                <p className="mt-0.5 text-ink-muted">{data.policeReceipt.station}</p>
              )}
            </>
          ) : (
            <p className="text-ink-muted">No police receipt recorded yet.</p>
          )}
        </div>
      </Card>

      {/* Prominent amber notice matching STU-46 (BR-005, DC-21) */}
      <InfoBanner tone="warning" title="Not an approval">
        {data.notice}
      </InfoBanner>
    </div>
  );
}
