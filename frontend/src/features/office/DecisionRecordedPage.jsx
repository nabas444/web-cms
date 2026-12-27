import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getNextTask } from '../../api/endpoints/office.js';
import {
  Button,
  Card,
  InfoBanner,
  PageHeader,
} from '../../design-system/components/index.js';

export function DecisionRecordedPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state || {};
  const [loadingNext, setLoadingNext] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState(null);
  const [actionError, setActionError] = useState(null);

  const isCompleted = Boolean(state.completed);
  const isReturned = state.decision === 'RETURNED';

  async function handleNextTask() {
    setLoadingNext(true);
    setEmptyMessage(null);
    setActionError(null);
    try {
      const next = await getNextTask();
      if (next?.taskId) {
        navigate(`/office/tasks/${next.taskId}`);
      } else {
        setEmptyMessage('No more pending tasks in your queue right now.');
      }
    } catch (err) {
      setActionError(err?.message || 'Could not load the next task. Please try again.');
    } finally {
      setLoadingNext(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={
          isCompleted
            ? 'Clearance completed & PDF issued'
            : isReturned
              ? 'Request returned to student'
              : 'Approval recorded'
        }
        breadcrumbs={[
          { label: 'Home', to: '/office' },
          { label: 'Task Queue', to: '/office/tasks' },
          { label: 'Decision recorded' },
        ]}
        subtitle={state.referenceNo ? `Reference ${state.referenceNo}` : undefined}
      />

      <InfoBanner
        tone={isReturned ? 'warning' : 'success'}
        details={
          isCompleted
            ? 'All clearance stages are complete. The official PDF completion record with QR verification code has been generated and sent to the student and College Administrator.'
            : null
        }
      >
        {isCompleted
          ? 'Clearance completed — QR-verified PDF issued to student and College Admin.'
          : isReturned
            ? 'Student notified with your return reason and required corrections.'
            : 'Approval saved — next office on the route is now active.'}
      </InfoBanner>

      {emptyMessage && <InfoBanner tone="info">{emptyMessage}</InfoBanner>}
      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      <Card title="Next steps">
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" loading={loadingNext} onClick={handleNextTask}>
            Open next pending task
          </Button>
          {isCompleted && state.requestId && (
            <Link
              to={`/office/records/${state.requestId}`}
              className="inline-flex min-h-[42px] items-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              View completed record
            </Link>
          )}
          <Link
            to="/office/tasks"
            className="inline-flex min-h-[42px] items-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            Back to queue
          </Link>
        </div>
      </Card>
    </div>
  );
}
