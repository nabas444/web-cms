import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getFormDefinition } from '../../api/endpoints/forms.js';
import { createRequest } from '../../api/endpoints/requests.js';
import {
  Button,
  Card,
  ErrorState,
  FormStepper,
  InfoBanner,
  PageHeader,
  Skeleton,
} from '../../design-system/components/index.js';
import { RouteCard } from './components/RouteCard.jsx';

const WIZARD_STEPS = ['Context', 'Part I', 'Part II', 'Review'];

export function RequestStep1Page() {
  const { typeCode } = useParams();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['form-def', typeCode],
    queryFn: () => getFormDefinition(typeCode),
  });

  if (isLoading) return <Skeleton className="h-64 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleNext() {
    setSubmitError(null);
    if (data.form.openRequestId) {
      navigate(`/student/requests/${data.form.openRequestId}/edit/part-1`);
      return;
    }
    setBusy(true);
    try {
      const created = await createRequest(typeCode);
      navigate(`/student/requests/${created.requestId}/edit/part-1`);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <FormStepper steps={WIZARD_STEPS} currentStep={1} />
      <PageHeader
        title={data.form.name}
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Start Request', to: '/student/request' },
          { label: 'Step 1 · Context' },
        ]}
        subtitle={`${data.form.formNoLabel} · Confirm your record and approval route.`}
      />

      {!data.form.suggested && typeCode !== 'LOST_ID' && (
        <InfoBanner
          tone="warning"
          title="Form differs from your record (BR-052)"
          details="Students can only request clearance for their own college and study modality. Check that this clearance form matches your academic record."
        >
          Confirm this form matches your college and modality.
        </InfoBanner>
      )}
      {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Academic context" subtitle="Pre-filled from your university record.">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">Full name</dt>
                <dd className="mt-0.5 font-semibold text-ink">{data.student.fullName}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">I.D. No.</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-ink">
                  {data.student.studentNumber}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">College</dt>
                <dd className="mt-0.5 font-semibold text-ink">{data.student.college.name}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs font-medium text-ink-subtle">Program</dt>
                <dd className="mt-0.5 font-semibold text-ink">{data.student.program}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                <dt className="text-xs font-medium text-ink-subtle">Level · Modality</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {data.student.level} · {data.student.modality}
                </dd>
              </div>
            </dl>
          </Card>

          <RouteCard route={data.route} title="Your resolved office route" />
        </div>

        <Card title="Form summary" className="h-fit">
          {data.form.purpose && (
            <p className="text-xs leading-relaxed text-ink-muted">{data.form.purpose}</p>
          )}
          {data.form.deadlineText && (
            <div className="mt-3 rounded-xl border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs font-semibold text-status-warning-text">
              {data.form.deadlineText}
            </div>
          )}
          {data.form.recordNote && (
            <p className="mt-3 text-xs text-ink-subtle">{data.form.recordNote}</p>
          )}
        </Card>
      </div>

      <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-border-strong bg-surface/95 px-4 py-3 shadow-tooltip backdrop-blur-sm">
        <Link
          to="/student/request"
          className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
        >
          Switch form
        </Link>
        <Button loading={busy} onClick={handleNext}>
          {data.form.openRequestId ? 'Continue existing draft' : 'Next: Part I'}
        </Button>
      </div>
    </div>
  );
}
