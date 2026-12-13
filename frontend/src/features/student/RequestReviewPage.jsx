import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  getMyRequest,
  submitRequest,
  discardDraft,
} from '../../api/endpoints/requests.js';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  ErrorState,
  FormStepper,
  InfoBanner,
  PageHeader,
  Skeleton,
} from '../../design-system/components/index.js';
import { ReviewSummary } from './components/ReviewSummary.jsx';

const WIZARD_STEPS = ['Context', 'Part I', 'Part II', 'Review'];

export function RequestReviewPage() {
  const { requestId } = useParams();
  const navigate = useNavigate();
  const [declared, setDeclared] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const { data: req, isLoading, error, refetch } = useQuery({
    queryKey: ['my-request', requestId],
    queryFn: () => getMyRequest(requestId),
  });

  if (isLoading) return <Skeleton className="h-72 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleSubmit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitRequest(requestId, true);
      navigate(`/student/requests/${requestId}/submitted`, { replace: true });
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDiscard() {
    await discardDraft(requestId);
    navigate('/student/requests', { replace: true });
  }

  return (
    <div className="space-y-6">
      <FormStepper steps={WIZARD_STEPS} currentStep={4} />
      <PageHeader
        title={`${req.formName} · Review & Submit`}
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Start Request', to: '/student/request' },
          { label: 'Review' },
        ]}
        subtitle={`${req.formNoLabel} · Verify details before submitting to the first office.`}
      />
      {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

      <ReviewSummary request={req} />

      <Card title="Declaration (required)">
        <Checkbox
          id="submit-declaration"
          label="I confirm that the information and documents provided are accurate and complete (BR-023)."
          checked={declared}
          onChange={(e) => setDeclared(e.target.checked)}
        />
      </Card>

      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-strong bg-surface/95 px-4 py-3 shadow-tooltip backdrop-blur-sm">
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => navigate(`/student/requests/${requestId}/edit/part-2`)}
          >
            Back: Part II
          </Button>
          <Button variant="danger-outline" onClick={() => setDiscardOpen(true)}>
            Cancel request
          </Button>
        </div>
        <Button
          variant="approve"
          disabled={!declared}
          loading={submitting}
          onClick={handleSubmit}
        >
          Submit clearance request
        </Button>
      </div>

      <Dialog
        open={discardOpen}
        title="Discard this draft?"
        onClose={() => setDiscardOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDiscardOpen(false)}>
              Keep draft
            </Button>
            <Button variant="danger" onClick={handleDiscard}>
              Discard draft
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          This draft has not been submitted yet. Discarding it cancels the draft permanently.
        </p>
      </Dialog>
    </div>
  );
}
