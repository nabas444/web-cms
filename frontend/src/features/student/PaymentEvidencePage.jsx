import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getMyPayments } from '../../api/endpoints/requests.js';
import {
  Card,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
} from '../../design-system/components/index.js';
import { PaymentEvidenceForm } from './components/PaymentEvidenceForm.jsx';

export function PaymentEvidencePage() {
  const { requestId, paymentCode } = useParams();
  const { data: payments, isLoading, error, refetch } = useQuery({
    queryKey: ['my-payments', requestId],
    queryFn: () => getMyPayments(requestId),
  });

  if (isLoading) return <Skeleton className="h-72 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const payment = (payments || []).find((p) => p.paymentCode === paymentCode);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={
          paymentCode === 'ID_REPLACEMENT'
            ? 'ID Replacement Fee (Payment 2)'
            : 'Woreda Police Receipt (Payment 1)'
        }
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking', to: '/student/requests' },
          { label: 'Payment evidence' },
        ]}
        subtitle="Upload payment details and receipt scan for verification."
        actions={
          <Link
            to={`/student/requests/${requestId}`}
            className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
          >
            Back to request
          </Link>
        }
      />

      {!payment ? (
        <InfoBanner
          tone="warning"
          title="Payment not open yet"
          details="Payment 2 (Registrar ID Replacement Fee) opens automatically after Campus Police verifies Payment 1 and approves your Lost ID request."
        >
          Opens automatically after Campus Police approval.
        </InfoBanner>
      ) : (
        <Card>
          <PaymentEvidenceForm requestId={requestId} payment={payment} onSaved={refetch} />
        </Card>
      )}
    </div>
  );
}
