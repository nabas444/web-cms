import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { getMyRequest, resubmitRequest } from '../../api/endpoints/requests.js';
import {
  Button,
  Card,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
  Textarea,
} from '../../design-system/components/index.js';
import { DynamicForm } from './components/DynamicForm.jsx';
import { DocumentUploader } from './components/DocumentUploader.jsx';

/**
 * Correct & resubmit page (/student/requests/:requestId/correct, STU-52 / M-22).
 * Shows officer reason verbatim (BR-029) and unlocks ONLY flagged correctItems (DC-31).
 */
export function CorrectResubmitPage() {
  const { requestId } = useParams();
  const navigate = useNavigate();
  const [values, setValues] = useState({});
  const [explanation, setExplanation] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const { data: req, isLoading, error, refetch } = useQuery({
    queryKey: ['my-request', requestId],
    queryFn: () => getMyRequest(requestId),
  });

  useEffect(() => {
    if (req?.fieldData) setValues(req.fieldData);
  }, [req]);

  const unlockedKeys = useMemo(() => {
    const keys = new Set();
    for (const item of req?.returnInfo?.correctItems || []) {
      for (const k of item.fieldKeys || []) keys.add(k);
    }
    return keys;
  }, [req]);

  if (isLoading) return <Skeleton className="h-72 rounded-2xl" />;
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleResubmit(e) {
    e.preventDefault();
    setSaving(true);
    setSubmitError(null);
    try {
      await resubmitRequest(requestId, { fieldData: values, explanation });
      navigate(`/student/requests/${requestId}`, { replace: true });
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleResubmit} className="space-y-6">
      <PageHeader
        title="Correct & Resubmit"
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Status Tracking', to: '/student/requests' },
          { label: 'Correct & Resubmit' },
        ]}
        subtitle={`${req.referenceNo || ''} · ${req.formName}`}
      />

      {req.returnInfo && (
        <InfoBanner
          tone="danger"
          title={`Returned by ${req.returnInfo.officeTitle}`}
          details={`After you resubmit, this request returns directly to ${req.returnInfo.officeTitle} without repeating already approved stages (BR-032).`}
        >
          {req.returnInfo.reason}
        </InfoBanner>
      )}
      {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

      <Card
        title="Requested corrections"
        subtitle="Only items flagged by the returning office are unlocked (DC-31)."
      >
        <DynamicForm
          fields={req.fields}
          values={values}
          unlockedKeys={unlockedKeys}
          onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
        />
      </Card>

      <Card title="Supporting documents">
        <DocumentUploader
          requestId={requestId}
          documents={req.documents}
          onUpdated={refetch}
        />
      </Card>

      <Card title="Note to the returning office (optional)">
        <Textarea
          id="resubmit-explanation"
          label="Explain what you corrected"
          maxLength={500}
          value={explanation}
          onChange={(e) => setExplanation(e.target.value)}
        />
      </Card>

      <div className="sticky bottom-3 z-20 flex justify-end gap-2 rounded-2xl border border-border-strong bg-surface/95 px-4 py-3 shadow-tooltip backdrop-blur-sm">
        <Button variant="secondary" onClick={() => navigate(`/student/requests/${requestId}`)}>
          Cancel
        </Button>
        <Button type="submit" loading={saving}>
          Resubmit to {req.returnInfo?.officeTitle || 'office'}
        </Button>
      </div>
    </form>
  );
}
