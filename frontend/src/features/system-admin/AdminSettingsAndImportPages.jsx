import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  cleanupOrphanedStorage,
  commitImportBatch,
  getPlatformSettings,
  getStorageSummary,
  listImports,
  updatePlatformSettings,
  uploadImportCsv,
} from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  Checkbox,
  DataTable,
  ErrorState,
  Field,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  StickyFormBar,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

function mapSettingsToForm(data) {
  return {
    activeYear: String(data.activeYear),
    activeSemesterLabel: data.activeSemesterLabel,
    withdrawalDeadline: data.withdrawalDeadline || '',
    reminderAfterDays: String(data.reminderAfterDays),
    overdueAfterDays: String(data.overdueAfterDays),
    emailRetryLimit: String(data.emailRetryLimit),
    lostIdFeeAmount: String(data.lostIdFeeAmount),
    lostIdPaymentAccount: data.lostIdPaymentAccount,
    chatbotEnabled: Boolean(data.ai?.enabled),
    chatbotPerStudentPerMinute: String(data.ai?.perStudentPerMinute ?? 3),
    chatbotPerStudentPerDay: String(data.ai?.perStudentPerDay ?? 30),
    chatbotRetentionDays: String(data.ai?.retentionDays ?? 180),
  };
}

export function AdminSettingsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: getPlatformSettings,
  });
  const storageQ = useQuery({
    queryKey: ['admin-storage-summary'],
    queryFn: getStorageSummary,
  });
  const [cleaningOrphans, setCleaningOrphans] = useState(false);

  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  useEffect(() => {
    if (!data) return;
    setForm(mapSettingsToForm(data));
  }, [data]);

  const initialForm = useMemo(() => (data ? mapSettingsToForm(data) : null), [data]);
  const isDirty = useMemo(() => {
    if (!form || !initialForm) return false;
    return JSON.stringify(form) !== JSON.stringify(initialForm);
  }, [form, initialForm]);

  const validationErrors = useMemo(() => {
    if (!form) return {};
    const errs = {};
    if (Number(form.overdueAfterDays) <= Number(form.reminderAfterDays)) {
      errs.overdueAfterDays = 'Overdue threshold must be greater than reminder threshold.';
    }
    if (Number(form.emailRetryLimit) < 1) {
      errs.emailRetryLimit = 'Must be at least 1 retry.';
    }
    if (Number(form.chatbotRetentionDays) < 7) {
      errs.chatbotRetentionDays = 'Retention must be at least 7 days.';
    }
    return errs;
  }, [form]);

  if (isLoading || !form) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  async function handleSave(e) {
    e.preventDefault();
    if (Object.keys(validationErrors).length > 0) {
      setErrMsg('Please fix the highlighted validation errors before saving.');
      return;
    }
    setSaving(true);
    setMsg(null);
    setErrMsg(null);
    try {
      await updatePlatformSettings({
        activeYear: Number(form.activeYear),
        activeSemesterLabel: form.activeSemesterLabel,
        withdrawalDeadline: form.withdrawalDeadline || undefined,
        reminderAfterDays: Number(form.reminderAfterDays),
        overdueAfterDays: Number(form.overdueAfterDays),
        emailRetryLimit: Number(form.emailRetryLimit),
        lostIdFeeAmount: Number(form.lostIdFeeAmount),
        lostIdPaymentAccount: form.lostIdPaymentAccount,
        chatbotEnabled: form.chatbotEnabled,
        chatbotPerStudentPerMinute: Number(form.chatbotPerStudentPerMinute),
        chatbotPerStudentPerDay: Number(form.chatbotPerStudentPerDay),
        chatbotRetentionDays: Number(form.chatbotRetentionDays),
      });
      setMsg('Platform settings saved and audited.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Platform Settings"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Platform Settings' }]}
        subtitle="Academic calendar, reminder/overdue SLA thresholds, Lost ID defaults, and AI limits (SA-16, SA-17, BR-076)."
      />
      {msg && <InfoBanner tone="success">{msg}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <form onSubmit={handleSave} className="space-y-6">
        <Card
          title="Academic calendar & Lost ID defaults"
          subtitle="Applies to new clearance requests and Lost Student ID payment guidance (BR-047)."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="set-year"
              label="Active academic year"
              type="number"
              value={form.activeYear}
              onChange={(e) => setForm({ ...form, activeYear: e.target.value })}
            />
            <Field
              id="set-sem"
              label="Semester label"
              value={form.activeSemesterLabel}
              onChange={(e) => setForm({ ...form, activeSemesterLabel: e.target.value })}
            />
            <Field
              id="set-deadline"
              label="Withdrawal deadline"
              type="date"
              help="Displayed on student reminders and calendars."
              value={form.withdrawalDeadline}
              onChange={(e) => setForm({ ...form, withdrawalDeadline: e.target.value })}
            />
            <Field
              id="set-fee"
              label="Default Lost ID fee (ETB)"
              type="number"
              help="Registrar digital replacement fee (BR-047)."
              value={form.lostIdFeeAmount}
              onChange={(e) => setForm({ ...form, lostIdFeeAmount: e.target.value })}
            />
            <div className="sm:col-span-2">
              <Field
                id="set-account"
                label="Default Lost ID payment account"
                value={form.lostIdPaymentAccount}
                onChange={(e) => setForm({ ...form, lostIdPaymentAccount: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card
          title="Reminders, overdue escalation & email retries (BR-066)"
          subtitle="Controls automated officer reminders and email retry backoff."
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              id="set-rem"
              label="Remind after (days)"
              type="number"
              min="1"
              value={form.reminderAfterDays}
              onChange={(e) => setForm({ ...form, reminderAfterDays: e.target.value })}
            />
            <Field
              id="set-over"
              label="Overdue after (days)"
              type="number"
              min="2"
              error={validationErrors.overdueAfterDays}
              value={form.overdueAfterDays}
              onChange={(e) => setForm({ ...form, overdueAfterDays: e.target.value })}
            />
            <Field
              id="set-retry"
              label="Email retry limit"
              type="number"
              min="1"
              error={validationErrors.emailRetryLimit}
              value={form.emailRetryLimit}
              onChange={(e) => setForm({ ...form, emailRetryLimit: e.target.value })}
            />
          </div>
        </Card>

        <Card
          title="AI Clearance Assistant limits & retention (BR-076)"
          subtitle="Informational assistant guardrails — student records are never sent to Gemini."
        >
          <div className="space-y-4">
            <Checkbox
              id="set-ai-on"
              label="Enable AI Clearance Assistant panel for students"
              checked={form.chatbotEnabled}
              onChange={(e) => setForm({ ...form, chatbotEnabled: e.target.checked })}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                id="set-ai-min"
                label="Per student / min"
                type="number"
                min="1"
                value={form.chatbotPerStudentPerMinute}
                onChange={(e) => setForm({ ...form, chatbotPerStudentPerMinute: e.target.value })}
              />
              <Field
                id="set-ai-day"
                label="Per student / day"
                type="number"
                min="1"
                value={form.chatbotPerStudentPerDay}
                onChange={(e) => setForm({ ...form, chatbotPerStudentPerDay: e.target.value })}
              />
              <Field
                id="set-ai-ret"
                label="Conversation retention (days)"
                type="number"
                min="7"
                error={validationErrors.chatbotRetentionDays}
                value={form.chatbotRetentionDays}
                onChange={(e) => setForm({ ...form, chatbotRetentionDays: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card
          title="File storage & usage"
          subtitle="Tracks active stored files and orphaned bucket objects."
          action={
            storageQ.data?.bucketChecked && storageQ.data?.orphanCount > 0 ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={cleaningOrphans}
                onClick={async () => {
                  setCleaningOrphans(true);
                  setErrMsg(null);
                  try {
                    const out = await cleanupOrphanedStorage();
                    setMsg(
                      `Cleaned ${out.deletedCount} orphaned object(s)${
                        out.skippedRecentCount ? ` (${out.skippedRecentCount} recent skipped)` : ''
                      }.`
                    );
                    await storageQ.refetch();
                  } catch (e) {
                    setErrMsg(e.message || 'Could not clean up orphaned objects.');
                  } finally {
                    setCleaningOrphans(false);
                  }
                }}
              >
                Clean up orphans ({storageQ.data.orphanCount})
              </Button>
            ) : null
          }
        >
          {storageQ.isLoading ? (
            <Skeleton className="h-14 w-full" />
          ) : storageQ.data ? (
            <div className="space-y-3 text-sm">
              {storageQ.data.nearQuota && (
                <InfoBanner tone="warning" title="Storage usage above 80%">
                  Storage usage is at {storageQ.data.usedPct}% of the configured{' '}
                  {storageQ.data.quotaMb} MB allowance.
                </InfoBanner>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <StatusBadge
                  tone={storageQ.data.activeDriver === 's3' ? 'success' : 'info'}
                  label={`Driver: ${storageQ.data.activeDriver}`}
                />
                <span className="font-semibold text-ink tabular-nums">
                  {(storageQ.data.totalBytes / (1024 * 1024)).toFixed(2)} MB /{' '}
                  {storageQ.data.quotaMb} MB ({storageQ.data.usedPct}%)
                </span>
                <span className="text-xs text-ink-muted tabular-nums">
                  · {storageQ.data.totalFiles} active file(s)
                </span>
                {storageQ.data.bucketChecked && (
                  <span className="text-xs text-ink-muted tabular-nums">
                    · {storageQ.data.orphanCount} orphan(s)
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-ink-subtle">Storage summary unavailable.</p>
          )}
        </Card>

        <StickyFormBar
          dirty={isDirty}
          saving={saving}
          saveLabel="Save platform settings"
          cancelLabel="Discard changes"
          onCancel={() => {
            if (initialForm) setForm(initialForm);
            setErrMsg(null);
          }}
        />
      </form>
    </div>
  );
}

const VALID_IMPORT_DATASETS = new Set(['STUDENTS', 'COLLEGES', 'DEPARTMENTS', 'PROGRAMS']);

export function AdminImportPage() {
  const [searchParams] = useSearchParams();
  const initialDatasetParam = (searchParams.get('dataset') || '').toUpperCase();
  const [dataset, setDataset] = useState(
    VALID_IMPORT_DATASETS.has(initialDatasetParam) ? initialDatasetParam : 'STUDENTS'
  );
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState(null);

  useEffect(() => {
    const param = (searchParams.get('dataset') || '').toUpperCase();
    if (VALID_IMPORT_DATASETS.has(param)) {
      setDataset(param);
    }
  }, [searchParams]);

  const { data: history, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-imports'],
    queryFn: listImports,
  });

  const batches = useMemo(() => history || [], [history]);
  const importStats = useMemo(() => {
    const validTotal = batches.reduce((s, b) => s + Number(b.validRows || 0), 0);
    const errorTotal = batches.reduce((s, b) => s + Number(b.errorRows || 0), 0);
    return { batches: batches.length, validTotal, errorTotal };
  }, [batches]);

  async function handleValidate(e) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await uploadImportCsv(dataset, file);
      setPreview(res);
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!preview?.batchId) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const committed = await commitImportBatch(preview.batchId);
      setPreview({ ...preview, status: committed.status, committed: committed.committed });
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'dataset',
      label: 'Dataset',
      render: (r) => <StatusBadge tone="info" label={r.dataset} />,
    },
    {
      key: 'fileName',
      label: 'File',
      render: (r) => <span className="font-medium text-ink">{r.fileName}</span>,
    },
    { key: 'totalRows', label: 'Rows' },
    { key: 'validRows', label: 'Valid' },
    { key: 'errorRows', label: 'Errors' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'IMPORTED' ? 'success' : 'warning'} label={r.status} />
      ),
    },
    {
      key: 'createdAt',
      label: 'Uploaded',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Import (CSV)"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Data Import' }]}
        subtitle="Import colleges, departments, programs, or students."
        actions={
          <Link to="/admin/users/import">
            <Button variant="primary" size="sm">
              Import users (CSV / XLSX)
            </Button>
          </Link>
        }
      />
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <section aria-label="Import summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Import Batches"
              value={importStats.batches}
              hint="Validated & committed CSVs"
              accent="cobalt"
              icon="Upload"
            />
            <KpiCard
              label="Valid Rows Processed"
              value={importStats.validTotal}
              hint="Across all datasets"
              accent="emerald"
              icon="CheckCircle2"
            />
            <KpiCard
              label="Validation Errors"
              value={importStats.errorTotal}
              hint="Flagged before commit"
              accent={importStats.errorTotal > 0 ? 'amber' : 'sky'}
              icon="AlertTriangle"
            />
          </>
        )}
      </section>

      <Card title="Upload & validate CSV" subtitle="Step 1: Validate rows. Step 2: Commit valid records.">
        <form onSubmit={handleValidate} className="grid gap-4 sm:grid-cols-3">
          <Select
            id="imp-dataset"
            label="Dataset"
            value={dataset}
            onChange={(e) => setDataset(e.target.value)}
            options={[
              { value: 'STUDENTS', label: 'Students' },
              { value: 'COLLEGES', label: 'Colleges' },
              { value: 'DEPARTMENTS', label: 'Departments' },
              { value: 'PROGRAMS', label: 'Programs' },
            ]}
          />
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="imp-file" className="block text-xs font-semibold text-ink">
              CSV file
            </label>
            <input
              id="imp-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full rounded-xl border border-border-strong bg-surface p-1 text-sm text-ink file:mr-3 file:min-h-[34px] file:cursor-pointer file:rounded-lg file:border-0 file:bg-surface-subtle file:px-3 file:text-xs file:font-semibold file:text-brand-text hover:file:bg-surface-hover"
            />
          </div>
          <div className="flex flex-wrap gap-3 sm:col-span-3">
            <Button type="submit" variant="primary" loading={busy} disabled={!file}>
              Validate CSV
            </Button>
            {preview?.status === 'VALIDATED' && preview.validRows > 0 && (
              <Button type="button" variant="secondary" loading={busy} onClick={handleCommit}>
                Commit {preview.validRows} valid row(s)
              </Button>
            )}
          </div>
        </form>

        {preview && (
          <div className="mt-4 space-y-2 rounded-xl border border-border bg-surface-subtle p-4 text-sm">
            <p className="font-semibold text-ink">
              Batch #{preview.batchId} — {preview.status}: {preview.validRows} valid /{' '}
              {preview.errorRows} error(s) of {preview.totalRows} row(s).
            </p>
            {preview.errors?.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-status-danger-text">
                {preview.errors.slice(0, 10).map((er, i) => (
                  <li key={`${er.rowNo}-${i}`}>
                    Row {er.rowNo} ({er.fieldName}): {er.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      <Card title="Recent import batches">
        <DataTable
          columns={columns}
          rows={batches}
          rowKey={(r) => r.batchId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search dataset or filename…"
          searchAriaLabel="Search import batches"
          searchKeys={['dataset', 'fileName', 'status']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'VALIDATED', label: 'Validated' },
            { value: 'IMPORTED', label: 'Imported' },
          ]}
          sortable
          defaultSortKey="createdAt"
          defaultSortDir="desc"
          pageSize={10}
          exportFilename="aau-import-batches.csv"
          emptyTitle="No import batches yet"
          emptyDescription="Upload a CSV above to validate and import university datasets."
        />
      </Card>
    </div>
  );
}
