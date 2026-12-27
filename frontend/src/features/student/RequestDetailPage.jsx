import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getMyPayments, getMyRequest, cancelRequest } from '../../api/endpoints/requests.js';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  InfoBanner,
  PageHeader,
  ProgressRing,
  Skeleton,
  StatusBadge,
  Tabs,
  Timeline,
} from '../../design-system/components/index.js';
import { RouteCard } from './components/RouteCard.jsx';
import { ReviewSummary } from './components/ReviewSummary.jsx';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

const DETAIL_TABS = [
  { key: 'progress', label: 'Progress' },
  { key: 'details', label: 'Details' },
  { key: 'documents', label: 'Documents' },
  { key: 'history', label: 'History' },
];

export function RequestDetailPage() {
  const { requestId } = useParams();
  const { t } = useTranslation();
  const [tab, setTab] = useState('progress');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);

  const { data: req, isLoading, error, refetch } = useQuery({
    queryKey: ['my-request', requestId],
    queryFn: () => getMyRequest(requestId),
  });

  const { data: payments } = useQuery({
    queryKey: ['my-payments', requestId],
    queryFn: () => getMyPayments(requestId),
    enabled: req?.typeCode === 'LOST_ID',
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-72 rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleCancel() {
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelRequest(requestId, 'Cancelled by student');
      setCancelOpen(false);
      await refetch();
    } catch (err) {
      setCancelError(err?.message || 'Could not cancel this request. Please try again.');
    } finally {
      setCancelling(false);
    }
  }

  const route = req.route || [];
  const applicable = route.filter((s) => s.applies !== false && s.state !== 'SKIPPED');
  const approvedCount = applicable.filter((s) => s.state === 'APPROVED').length;
  const percent =
    req.status === 'COMPLETED'
      ? 100
      : applicable.length > 0
        ? Math.round((approvedCount / applicable.length) * 100)
        : 0;
  const ringTone =
    req.status === 'COMPLETED'
      ? 'success'
      : req.status === 'RETURNED'
        ? 'danger'
        : req.status === 'IN_REVIEW'
          ? 'warning'
          : 'info';

  const activeStage = route.find((s) => s.state === 'PENDING' || s.state === 'RETURNED') || null;
  const needsPayment1 = payments?.some(
    (p) =>
      p.paymentCode === 'WOREDA_POLICE' &&
      ['AWAITING_EVIDENCE', 'RETURNED'].includes(p.verificationStatus)
  );
  const needsPayment2 = payments?.some(
    (p) =>
      p.paymentCode === 'ID_REPLACEMENT' &&
      ['AWAITING_EVIDENCE', 'RETURNED'].includes(p.verificationStatus)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={req.referenceNo || req.formName}
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking', to: '/student/requests' },
          { label: 'Request detail' },
        ]}
        subtitle={`${req.formName} · ${req.formNoLabel}`}
        statusPills={
          <StatusBadge
            tone={statusTone(req.status)}
            label={t(`status.${req.status}`, req.status)}
          />
        }
        actions={
          <>
            {req.status === 'COMPLETED' && (
              <Link
                to={`/student/requests/${requestId}/record`}
                className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
              >
                View completion record
              </Link>
            )}
            {req.typeCode === 'LOST_ID' && req.status !== 'DRAFT' && (
              <Link
                to={`/student/requests/${requestId}/gate`}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
              >
                Show at gate
              </Link>
            )}
            {needsPayment1 && (
              <Link
                to={`/student/requests/${requestId}/payment/WOREDA_POLICE`}
                className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
              >
                Update police receipt
              </Link>
            )}
            {needsPayment2 && (
              <Link
                to={`/student/requests/${requestId}/payment/ID_REPLACEMENT`}
                className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
              >
                Submit Payment 2
              </Link>
            )}
            {req.actions.canResubmit && (
              <Link
                to={`/student/requests/${requestId}/correct`}
                className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
              >
                Correct &amp; resubmit
              </Link>
            )}
            {req.actions.canCancel && (
              <Button variant="danger-outline" size="sm" onClick={() => setCancelOpen(true)}>
                Cancel request
              </Button>
            )}
          </>
        }
      />

      {/* Visual Progress Hero: Ring + Key Facts + Return Reason Callout */}
      <section
        aria-label="Clearance progress overview"
        className="rounded-2xl border border-border bg-surface p-5 shadow-card"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ProgressRing
            percent={percent}
            tone={ringTone}
            approved={approvedCount}
            total={applicable.length}
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={statusTone(req.status)}
                label={t(`status.${req.status}`, req.status)}
              />
              {activeStage && (
                <span className="text-xs font-medium text-ink-muted">
                  Current office: <strong className="text-ink">{activeStage.officeTitle}</strong>
                </span>
              )}
            </div>

            {req.nextStep && (
              <p className="text-sm font-medium text-ink">{req.nextStep}</p>
            )}

            {req.status === 'RETURNED' && req.returnInfo?.reason && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-status-danger-border bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger-text"
              >
                <Icons.AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">
                    Returned by {req.returnInfo.officeTitle || 'reviewing office'}
                  </p>
                  <p className="mt-0.5 leading-snug">{req.returnInfo.reason}</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 text-xs text-ink-subtle">
              <span className="inline-flex items-center gap-1.5">
                <Icons.FileText aria-hidden="true" className="h-3.5 w-3.5" />
                {req.formNoLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Icons.Upload aria-hidden="true" className="h-3.5 w-3.5" />
                {req.documents?.length ?? 0} document{(req.documents?.length ?? 0) === 1 ? '' : 's'}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Icons.Clock aria-hidden="true" className="h-3.5 w-3.5" />
                Updated {formatDateTime(req.updatedAt)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {req.status === 'RETURNED' && !req.returnInfo?.reason && req.nextStep && (
        <InfoBanner tone="danger" title="Action needed">
          {req.nextStep}
        </InfoBanner>
      )}

      <Tabs
        ariaLabel="Request detail sections"
        items={DETAIL_TABS}
        activeKey={tab}
        onChange={setTab}
      />

      {tab === 'progress' && (
        <RouteCard
          route={route}
          title="Office approval timeline"
          collapseAfter={12}
          returnInfo={req.returnInfo}
        />
      )}

      {tab === 'details' && <ReviewSummary request={req} />}

      {tab === 'documents' && (
        <Card title="Uploaded documents">
          {req.documents.length === 0 ? (
            <EmptyState
              icon="FileText"
              title="No supporting documents"
              description="No supporting documents are attached to this request."
            />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {req.documents.map((doc) => (
                <li key={doc.fileId} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{doc.originalName}</p>
                    <p className="text-xs text-ink-subtle">
                      v{doc.versionNo} · Uploaded {formatDateTime(doc.uploadedAt)}
                    </p>
                  </div>
                  <a
                    href={doc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-xs font-semibold text-brand-text hover:underline"
                  >
                    Open
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'history' && (
        <Card title="Request history">
          <Timeline
            items={(req.history || []).map((h) => ({
              id: h.historyId,
              title: h.eventType,
              subtitle: [h.officeTitle, h.actorName].filter(Boolean).join(' · '),
              timestamp: formatDateTime(h.createdAt),
            }))}
          />
        </Card>
      )}

      <Dialog
        open={cancelOpen}
        title="Cancel this request?"
        onClose={() => {
          setCancelOpen(false);
          setCancelError(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setCancelOpen(false);
                setCancelError(null);
              }}
            >
              Keep request
            </Button>
            <Button variant="danger" loading={cancelling} onClick={handleCancel}>
              Confirm cancel
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {cancelError && <InfoBanner tone="danger">{cancelError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Cancelling is allowed only before any office has recorded a decision.
          </p>
        </div>
      </Dialog>
    </div>
  );
}
