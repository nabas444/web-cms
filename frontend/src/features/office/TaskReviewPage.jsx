import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  approveTask,
  getReturnOptions,
  getTaskReview,
  returnPaymentEvidence,
  returnTask,
  verifyPaymentAndApprove,
} from '../../api/endpoints/office.js';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  InfoBanner,
  PageHeader,
  RouteDots,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

function humanizeKey(key) {
  return String(key)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function TaskReviewPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [checkedItems, setCheckedItems] = useState({});
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveNote, setApproveNote] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [reasonCategoryId, setReasonCategoryId] = useState('');
  const [reason, setReason] = useState('');
  const [returnNote, setReturnNote] = useState('');
  const [selectedCorrectIds, setSelectedCorrectIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [showPhoto, setShowPhoto] = useState(false);

  const { data: task, isLoading, error, refetch } = useQuery({
    queryKey: ['office-task', taskId],
    queryFn: () => getTaskReview(taskId),
  });

  const { data: returnOptions } = useQuery({
    queryKey: ['return-options', taskId],
    queryFn: () => getReturnOptions(taskId),
    enabled: returnOpen,
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-80" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const fieldEntries = Object.entries(task.visibleFields || {});
  const isRegistrar = task.officeTypeCode === 'REGISTRAR';

  function toggleCorrectItem(id) {
    setSelectedCorrectIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleApprove() {
    setSubmitting(true);
    setActionError(null);
    try {
      const approveFn = task.requiresPaymentVerification ? verifyPaymentAndApprove : approveTask;
      const result = await approveFn(taskId, {
        internalNote: approveNote.trim() || null,
      });
      setApproveOpen(false);
      navigate(`/office/tasks/${taskId}/decided`, {
        replace: true,
        state: {
          decision: 'APPROVED',
          referenceNo: task.referenceNo,
          requestStatus: result.requestStatus,
          completed: result.completed,
          requestId: result.requestId ?? task.requestId,
        },
      });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReturn() {
    if (reason.trim().length < 1) {
      setActionError('A written return reason is required (BR-029).');
      return;
    }
    const items = returnOptions?.correctItems || [];
    const chosenIds =
      selectedCorrectIds.length > 0
        ? selectedCorrectIds
        : items[0]
          ? [items[0].itemId]
          : [];
    if (chosenIds.length === 0) {
      setActionError('Select at least one item the student must correct (DC-31).');
      return;
    }

    setSubmitting(true);
    setActionError(null);
    try {
      const returnFn = task.requiresPaymentVerification ? returnPaymentEvidence : returnTask;
      const result = await returnFn(taskId, {
        reasonCategoryId: reasonCategoryId ? Number(reasonCategoryId) : null,
        reason: reason.trim(),
        internalNote: returnNote.trim() || null,
        correctItemIds: chosenIds,
      });
      setReturnOpen(false);
      navigate(`/office/tasks/${taskId}/decided`, {
        replace: true,
        state: {
          decision: 'RETURNED',
          referenceNo: task.referenceNo,
          requestStatus: result.requestStatus,
          completed: false,
          requestId: task.requestId,
        },
      });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${task.referenceNo} — ${task.officeTitle}`}
        breadcrumbs={[
          { label: 'Home', to: '/office' },
          { label: 'Task Queue', to: '/office/tasks' },
          { label: 'Task review' },
        ]}
        subtitle={`${task.formName} · ${task.formNoLabel} · Round ${task.roundNo}`}
        statusPills={
          <StatusBadge
            tone={statusTone(task.displayState)}
            label={t(`status.${task.displayState}`, task.displayState)}
          />
        }
        actions={
          <Link
            to="/office/tasks"
            className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            Back to queue
          </Link>
        }
      />

      {task.ownershipNotice && (
        <InfoBanner
          compact
          tone="info"
          title="Cross-college review (KEN-03)"
          details={task.ownershipNotice}
        >
          Cross-college request routed to your office.
        </InfoBanner>
      )}

      {(task.officeTypeCode === 'FACULTY_ADVISOR' || task.officeTypeCode === 'ASSOCIATE_DEAN') &&
        (task.visibleFields?.clearance_trigger || task.visibleFields?.thesis_status) && (
          <Card
            title="Academic & postgraduate standing (ADV-01)"
            subtitle="Key academic details for Faculty Advisor / Associate Dean review."
          >
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">Clearance trigger</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {task.visibleFields.clearance_trigger || '—'}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">Effective date</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {task.visibleFields.trigger_date || task.visibleFields.last_class_date || '—'}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">Thesis status</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {task.visibleFields.thesis_status || '—'}
                </dd>
              </div>
            </dl>
          </Card>
        )}

      {task.actions?.blockedReason && (
        <InfoBanner tone="warning" title="Waiting for earlier offices">
          {task.actions.blockedReason}
        </InfoBanner>
      )}

      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      {task.precedingRoute?.length > 0 && (
        <Card title="Earlier stages on this route (read-only)">
          <RouteDots steps={task.precedingRoute} showLabels />
        </Card>
      )}

      {task.requiresPaymentVerification && task.payment && (
        <Card
          title={task.payment.label}
          subtitle="Verify receipt and payment details (BR-039, BR-045)."
          actions={
            <StatusBadge
              tone={statusTone(task.payment.verificationStatus)}
              label={task.payment.verificationStatus}
            />
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface-subtle p-3">
              <dt className="text-xs font-medium text-ink-subtle">Expected fee</dt>
              <dd className="mt-1 font-semibold text-ink">
                {task.payment.expectedAmount ? `${task.payment.expectedAmount} ETB` : '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-surface-subtle p-3">
              <dt className="text-xs font-medium text-ink-subtle">Amount entered</dt>
              <dd className="mt-1 font-semibold text-ink">
                {task.payment.amountEntered ? `${task.payment.amountEntered} ETB` : '—'}
              </dd>
            </div>
            {task.payment.paymentCode === 'WOREDA_POLICE' ? (
              <>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs font-medium text-ink-subtle">Police receipt No.</dt>
                  <dd className="mt-1 font-semibold text-ink">{task.payment.receiptNo || '—'}</dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs font-medium text-ink-subtle">Police station</dt>
                  <dd className="mt-1 font-semibold text-ink">{task.payment.station || '—'}</dd>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs font-medium text-ink-subtle">Transaction ID</dt>
                  <dd className="mt-1 font-mono text-xs font-semibold text-ink">
                    {task.payment.transactionId || '—'}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs font-medium text-ink-subtle">Payment date</dt>
                  <dd className="mt-1 font-semibold text-ink">{task.payment.paymentDate || '—'}</dd>
                </div>
              </>
            )}
          </dl>

          {task.payment.files?.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <p className="text-xs font-semibold text-ink-muted">
                Receipt files (opening a receipt is logged in your Access Log)
              </p>
              <ul className="mt-1 divide-y divide-border text-sm">
                {task.payment.files.map((f) => (
                  <li key={f.fileId} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="text-ink">
                      v{f.versionNo} · {f.originalName}{' '}
                      {!f.isCurrent && <span className="text-ink-subtle">(superseded)</span>}
                    </span>
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-xs font-semibold text-brand-text hover:underline"
                    >
                      Open receipt
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {task.studentPhotoUrl && (
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-muted">
                  Student photo access is restricted to Campus Police and writes a `record_view_log`
                  entry (FR-113).
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowPhoto((v) => !v)}
                >
                  {showPhoto ? 'Hide student photo' : 'View student photo (logged)'}
                </Button>
              </div>
              {showPhoto && (
                <div className="mt-3">
                  <img
                    src={task.studentPhotoUrl}
                    alt="Student record"
                    className="h-32 w-32 rounded-xl border border-border object-cover"
                  />
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <Card
        title="Request details visible to your office"
        subtitle={
          isRegistrar
            ? 'Full clearance record for final Registrar sign-off.'
            : 'Fields required for your office decision (FR-029).'
        }
      >
        {fieldEntries.length === 0 ? (
          <EmptyState
            icon="FileText"
            title="No fields configured"
            description="No form fields are configured for this stage."
          />
        ) : (
          <dl className="grid gap-3 sm:grid-cols-2">
            {fieldEntries.map(([key, val]) => (
              <div key={key} className="rounded-xl border border-border bg-surface-subtle p-3.5">
                <dt className="text-xs font-medium text-ink-subtle">{humanizeKey(key)}</dt>
                <dd className="mt-1 text-sm font-semibold text-ink">
                  {val === null || val === undefined || val === '' ? '—' : String(val)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Card>

      <Card title="Supporting documents">
        {task.documents.length === 0 ? (
          <EmptyState
            icon="FileText"
            title="No supporting documents"
            description="No supporting documents were uploaded with this request."
          />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {task.documents.map((doc) => (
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

      {task.checklist?.length > 0 && (
        <Card
          title="Verification checklist"
          subtitle="Confirm before recording your decision."
        >
          <div className="space-y-2">
            {task.checklist.map((item) => (
              <Checkbox
                key={item.checklistItemId}
                id={`chk-${item.checklistItemId}`}
                label={`${item.label}${item.isOptional ? ' (optional)' : ''}`}
                checked={Boolean(checkedItems[item.checklistItemId])}
                onChange={(v) =>
                  setCheckedItems((prev) => ({ ...prev, [item.checklistItemId]: v }))
                }
              />
            ))}
          </div>
        </Card>
      )}

      {/* Decision Action Bar */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-strong bg-surface/95 px-4 py-3 shadow-tooltip backdrop-blur-sm">
        <p className="text-xs font-medium text-ink-muted">
          {task.actions?.blockedReason
            ? 'Approval locked until earlier stages clear (BR-028).'
            : 'Verify details before recording your decision.'}
        </p>
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            variant="danger-outline"
            disabled={!task.actions?.canReturn}
            onClick={() => {
              setActionError(null);
              setReturnOpen(true);
            }}
          >
            Return for correction
          </Button>
          <Button
            variant="approve"
            disabled={!task.actions?.canApprove}
            onClick={() => {
              setActionError(null);
              setApproveOpen(true);
            }}
          >
            {task.requiresPaymentVerification
              ? isRegistrar
                ? 'Verify Payment 2 & Complete'
                : 'Verify Police Receipt & Approve'
              : isRegistrar
                ? 'Approve & Complete Clearance'
                : 'Approve'}
          </Button>
        </div>
      </div>

      {/* Approve confirmation dialog (OFF-05) */}
      <Dialog
        open={approveOpen}
        title={isRegistrar ? 'Confirm final Registrar approval?' : 'Confirm office approval?'}
        onClose={() => setApproveOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setApproveOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleApprove}>
              {isRegistrar ? 'Complete clearance' : 'Confirm approval'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            {isRegistrar
              ? 'Recording final Registrar approval will mark this clearance COMPLETED, generate the official PDF with QR code, and notify the student and College Administrator.'
              : 'Approving this stage is permanent for the current round and activates the next office on the route.'}
          </p>
          <Textarea
            id="approve-internal-note"
            label="Internal office note (optional — not visible to student)"
            value={approveNote}
            onChange={(e) => setApproveNote(e.target.value)}
            rows={3}
          />
        </div>
      </Dialog>

      {/* Return dialog (OFF-06, DC-31) */}
      <Dialog
        open={returnOpen}
        title="Return request to student"
        onClose={() => setReturnOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturnOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={submitting} onClick={handleReturn}>
              Confirm return
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}
          {returnOptions?.reasonCategories?.length > 0 && (
            <Select
              id="return-reason-category"
              label="Return category (optional)"
              value={reasonCategoryId}
              onChange={(e) => setReasonCategoryId(e.target.value)}
              options={[
                { value: '', label: 'Select a category…' },
                ...returnOptions.reasonCategories.map((c) => ({
                  value: String(c.categoryId),
                  label: c.label,
                })),
              ]}
            />
          )}

          <Textarea
            id="return-reason"
            label="Reason shown to student (required)"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain clearly what must be corrected before resubmission."
            rows={3}
          />

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-ink">
              Items student must correct (required)
            </legend>
            {(returnOptions?.correctItems || []).length === 0 ? (
              <p className="text-xs text-ink-subtle">Loading correctable items…</p>
            ) : (
              returnOptions.correctItems.map((item) => (
                <Checkbox
                  key={item.itemId}
                  id={`corr-${item.itemId}`}
                  label={item.label}
                  checked={selectedCorrectIds.includes(item.itemId)}
                  onChange={() => toggleCorrectItem(item.itemId)}
                />
              ))
            )}
          </fieldset>

          <Textarea
            id="return-internal-note"
            label="Internal office note (optional — not visible to student)"
            value={returnNote}
            onChange={(e) => setReturnNote(e.target.value)}
            rows={2}
          />
        </div>
      </Dialog>
    </div>
  );
}
