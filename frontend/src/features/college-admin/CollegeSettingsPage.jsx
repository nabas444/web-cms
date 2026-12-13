import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCollegeSettings, updateCollegeSettings } from '../../api/endpoints/college.js';
import {
  Card,
  ErrorState,
  Field,
  InfoBanner,
  PageHeader,
  Skeleton,
  StickyFormBar,
  Textarea,
} from '../../design-system/components/index.js';

export function CollegeSettingsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-settings'],
    queryFn: getCollegeSettings,
  });

  const [feeAmount, setFeeAmount] = useState('');
  const [account, setAccount] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  useEffect(() => {
    if (!data) return;
    setFeeAmount(String(data.lostId.feeAmount ?? 200));
    setAccount(data.lostId.paymentAccount || '');
    setInstructions(data.lostId.instructionsEn || '');
  }, [data]);

  const isDirty = useMemo(() => {
    if (!data) return false;
    return (
      feeAmount !== String(data.lostId.feeAmount ?? 200) ||
      account !== (data.lostId.paymentAccount || '') ||
      instructions !== (data.lostId.instructionsEn || '')
    );
  }, [data, feeAmount, account, instructions]);

  const feeError = useMemo(() => {
    if (feeAmount !== '' && Number(feeAmount) < 1) {
      return 'Replacement fee must be at least 1 ETB.';
    }
    return null;
  }, [feeAmount]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleSave(e) {
    e.preventDefault();
    if (feeError) return;
    setSaving(true);
    setMessage(null);
    setErrMsg(null);
    try {
      await updateCollegeSettings({
        lostIdFeeAmount: Number(feeAmount),
        lostIdPaymentAccount: account.trim(),
        lostIdPaymentInstructions: instructions.trim(),
      });
      setMessage('College Lost ID payment settings saved and audited.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    if (!data) return;
    setFeeAmount(String(data.lostId.feeAmount ?? 200));
    setAccount(data.lostId.paymentAccount || '');
    setInstructions(data.lostId.instructionsEn || '');
    setErrMsg(null);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="College Settings"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College Settings' }]}
        subtitle="Configure college-specific Lost ID replacement fee and digital receipt instructions (DC-05, BR-047)."
      />

      {message && <InfoBanner tone="success">{message}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <Card title="College profile (read-only)" subtitle="Managed by the System Administrator.">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface-subtle p-3">
            <dt className="text-xs font-medium text-ink-subtle">Code</dt>
            <dd className="mt-1 font-mono font-semibold text-brand-text">{data.college.code}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3">
            <dt className="text-xs font-medium text-ink-subtle">College name</dt>
            <dd className="mt-1 font-semibold text-ink">{data.college.name}</dd>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle p-3">
            <dt className="text-xs font-medium text-ink-subtle">Campus</dt>
            <dd className="mt-1 font-semibold text-ink">{data.college.campus}</dd>
          </div>
        </dl>
      </Card>

      <form onSubmit={handleSave} className="space-y-6">
        <Card
          title="Lost ID Payment 2 configuration"
          subtitle="Registrar digital replacement fee instructions shown to students on Lost ID forms."
        >
          <div className="space-y-4">
            <Field
              id="col-fee"
              label="ID replacement fee amount (ETB)"
              type="number"
              min="1"
              required
              error={feeError}
              help="Standard university replacement fee is 200 ETB (configurable)."
              value={feeAmount}
              onChange={(e) => setFeeAmount(e.target.value)}
            />
            <Field
              id="col-account"
              label="Bank & account number"
              required
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
            <Textarea
              id="col-instructions"
              label="Student payment instructions"
              required
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={3}
            />
          </div>
        </Card>

        <StickyFormBar
          dirty={isDirty}
          saving={saving}
          saveLabel="Save college settings"
          cancelLabel="Discard changes"
          onCancel={handleReset}
        />
      </form>
    </div>
  );
}
