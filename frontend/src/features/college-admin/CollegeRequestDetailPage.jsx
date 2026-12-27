import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  getCollegeRequest,
  listCollegeStaff,
  reassignTask,
  remindOffice,
} from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  InfoBanner,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  Timeline,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

export function CollegeRequestDetailPage() {
  const { requestId } = useParams();
  const { t } = useTranslation();
  const [remindTask, setRemindTask] = useState(null);
  const [reassignTarget, setReassignTarget] = useState(null);
  const [note, setNote] = useState('');
  const [officerId, setOfficerId] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [actionError, setActionError] = useState(null);

  const { data: req, isLoading, error, refetch } = useQuery({
    queryKey: ['college-request', requestId],
    queryFn: () => getCollegeRequest(requestId),
  });

  const { data: staff } = useQuery({
    queryKey: ['college-staff'],
    queryFn: listCollegeStaff,
    enabled: Boolean(reassignTarget),
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const eligibleOfficers = (staff || []).filter(
    (s) => s.status === 'ACTIVE' && Number(s.officeId) === Number(reassignTarget?.officeId)
  );

  async function handleRemind() {
    setSaving(true);
    setActionError(null);
    try {
      await remindOffice(remindTask.taskId, note.trim() || null);
      setRemindTask(null);
      setNote('');
      setFeedback('Reminder sent and logged in escalation history.');
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Could not send reminder. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReassign() {
    if (!officerId) return;
    setSaving(true);
    setActionError(null);
    try {
      await reassignTask(reassignTarget.taskId, {
        officerUserId: Number(officerId),
        note: note.trim() || null,
      });
      setReassignTarget(null);
      setOfficerId('');
      setNote('');
      setFeedback('Task reassigned and logged.');
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Could not reassign task. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={req.referenceNo}
        breadcrumbs={[
          { label: 'Home', to: '/college' },
          { label: 'College Requests', to: '/college/requests' },
          { label: 'Request detail' },
        ]}
        subtitle={`${req.studentName} (${req.studentNumber}) · ${req.formName}`}
        statusPills={
          <StatusBadge tone={statusTone(req.status)} label={t(`status.${req.status}`, req.status)} />
        }
        actions={
          <Link
            to="/college/requests"
            className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            Back to requests
          </Link>
        }
      />

      <InfoBanner
        tone="info"
        title="Supervisor view"
        details="Approve and Return controls are unavailable to College Administrators. Use Remind or Reassign to unblock delays. Cross-college tasks (Kennedy Library) support Remind only."
      >
        Remind or reassign stalled tasks — Approve and Return are unavailable.
      </InfoBanner>

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {actionError && !remindTask && !reassignTarget && (
        <InfoBanner tone="danger">{actionError}</InfoBanner>
      )}

      <Card
        title="Workflow stages & supervisor actions"
        subtitle="Sequential stages with supervisor follow-up controls."
      >
        <ol className="divide-y divide-border text-sm">
          {req.tasks.map((task) => (
            <li key={task.taskId} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {task.sequenceNo}. {task.officeTitle}
                  {task.isCrossCollege && (
                    <span className="ml-1.5 text-xs font-medium text-ink-subtle">
                      (Cross-college — Remind only)
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Assigned officer: {task.assignedOfficerName || 'Office queue (unassigned)'}
                  {task.overdueAt ? ` · Overdue since ${formatDateTime(task.overdueAt)}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone={statusTone(task.taskStatus)}
                  label={t(`status.${task.taskStatus}`, task.taskStatus)}
                />
                {task.canRemind && (
                  <Button variant="secondary" size="sm" onClick={() => setRemindTask(task)}>
                    Send reminder
                  </Button>
                )}
                {task.canReassign && (
                  <Button variant="secondary" size="sm" onClick={() => setReassignTarget(task)}>
                    Reassign
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Escalation & reminder log" subtitle="Audit history of supervisor interventions.">
        {req.escalations.length === 0 ? (
          <EmptyState
            icon="Clock"
            title="No escalations recorded"
            description="No reminders or reassignments have been recorded for this request yet."
          />
        ) : (
          <Timeline
            items={req.escalations.map((e) => ({
              id: e.escalationId,
              title: e.kind,
              subtitle: [e.sentByName, e.note].filter(Boolean).join(' — '),
              timestamp: formatDateTime(e.createdAt),
            }))}
          />
        )}
      </Card>

      <Dialog
        open={Boolean(remindTask)}
        title={`Send reminder to ${remindTask?.officeTitle || ''}`}
        onClose={() => {
          setRemindTask(null);
          setActionError(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRemindTask(null);
                setActionError(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleRemind}>
              Send reminder
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}
          <Textarea
            id="remind-note"
            label="Optional note to office"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add context about student deadline or urgency…"
            rows={3}
          />
        </div>
      </Dialog>

      <Dialog
        open={Boolean(reassignTarget)}
        title={`Reassign task — ${reassignTarget?.officeTitle || ''}`}
        onClose={() => {
          setReassignTarget(null);
          setActionError(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setReassignTarget(null);
                setActionError(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" loading={saving} disabled={!officerId} onClick={handleReassign}>
              Confirm reassign
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}
          <Select
            id="reassign-officer"
            label="Active officer in this office"
            value={officerId}
            onChange={(e) => setOfficerId(e.target.value)}
            options={[
              { value: '', label: 'Select an officer…' },
              ...eligibleOfficers.map((o) => ({ value: String(o.userId), label: o.fullName })),
            ]}
          />
          <Textarea
            id="reassign-note"
            label="Reason / note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note for the substitute officer…"
            rows={2}
          />
        </div>
      </Dialog>
    </div>
  );
}
