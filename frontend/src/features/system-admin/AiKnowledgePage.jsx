import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  approveKnowledgeVersion,
  createKnowledgeDocument,
  getAiUsageSummary,
  listKnowledgeDocuments,
  retireKnowledgeVersion,
  retryKnowledgeIndexing,
} from '../../api/endpoints/admin.js';
import {
  ActiveFilterChips,
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  InfoBanner,
  KpiCard,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

function indexingTone(status) {
  if (status === 'INDEXED') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'PROCESSING' || status === 'UPLOADED') return 'warning';
  return 'neutral';
}

/**
 * AI Knowledge Management screen (UI-02, UC-52, FR-132 to FR-135, BR-075, Report Figure 7).
 * Strictly System Admin only. Only APPROVED + INDEXED documents are used by Gemini File Search.
 */
export function AiKnowledgePage() {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [approveTarget, setApproveTarget] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('POLICY');
  const [departmentLabel, setDepartmentLabel] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [approvalRef, setApprovalRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const indexingStatusFilter = (searchParams.get('indexingStatus') || '').toUpperCase();

  const { data: docs, isLoading, error, refetch } = useQuery({
    queryKey: ['ai-knowledge-docs'],
    queryFn: listKnowledgeDocuments,
  });

  const filteredDocs = useMemo(() => {
    const list = docs || [];
    if (!indexingStatusFilter) return list;
    return list.filter(
      (d) => String(d.latestIndexingStatus || d.indexingStatus || '').toUpperCase() === indexingStatusFilter
    );
  }, [docs, indexingStatusFilter]);

  const activeChips = useMemo(() => {
    if (!indexingStatusFilter) return [];
    return [
      {
        key: 'indexingStatus',
        label: `Indexing: ${indexingStatusFilter}`,
        onRemove: () => {
          const next = new URLSearchParams(searchParams);
          next.delete('indexingStatus');
          setSearchParams(next, { replace: true });
        },
      },
    ];
  }, [indexingStatusFilter, searchParams, setSearchParams]);
  const { data: usage, refetch: refetchUsage } = useQuery({
    queryKey: ['ai-usage-summary'],
    queryFn: getAiUsageSummary,
  });

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await createKnowledgeDocument({ title, category, departmentLabel, description }, file);
      setUploadOpen(false);
      setTitle('');
      setDepartmentLabel('');
      setDescription('');
      setFile(null);
      setMsg('Knowledge document uploaded (status: UPLOADED, pending approval).');
      await Promise.all([refetch(), refetchUsage()]);
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove(e) {
    e.preventDefault();
    if (!approveTarget) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await approveKnowledgeVersion(
        approveTarget.documentId,
        approveTarget.latestVersionId,
        approvalRef.trim()
      );
      setApproveTarget(null);
      setApprovalRef('');
      setMsg(`Version approved — indexing status: ${res.indexingStatus}.`);
      await Promise.all([refetch(), refetchUsage()]);
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Document',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.title}</p>
          <p className="text-xs text-ink-subtle">
            {r.category} · v{r.latestVersionNo || 1}
            {r.approvalReference ? ` · Ref: ${r.approvalReference}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'approvalStatus',
      label: 'Approval',
      render: (r) => (
        <StatusBadge
          tone={r.approvalStatus === 'APPROVED' ? 'success' : 'warning'}
          label={r.approvalStatus || 'PENDING'}
        />
      ),
    },
    {
      key: 'indexingStatus',
      label: 'File Search status',
      render: (r) => (
        <div>
          <StatusBadge tone={indexingTone(r.indexingStatus)} label={r.indexingStatus || 'UPLOADED'} />
          {r.indexingError && (
            <p className="mt-1 text-xs text-status-danger-text">{r.indexingError}</p>
          )}
        </div>
      ),
    },
    {
      key: 'indexedAt',
      label: 'Indexed at',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.indexedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-2">
          {r.approvalStatus === 'PENDING' && (
            <Button variant="primary" size="sm" onClick={() => setApproveTarget(r)}>
              Approve & Index
            </Button>
          )}
          {r.indexingStatus === 'FAILED' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await retryKnowledgeIndexing(r.documentId, r.latestVersionId);
                await refetch();
              }}
            >
              Retry index
            </Button>
          )}
          {r.indexingStatus !== 'ARCHIVED' && r.latestVersionId && (
            <Button
              variant="danger-outline"
              size="sm"
              onClick={async () => {
                await retireKnowledgeVersion(r.documentId, r.latestVersionId);
                setMsg('Version retired and removed from Gemini File Search.');
                await Promise.all([refetch(), refetchUsage()]);
              }}
            >
              Retire
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Knowledge Management"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'AI Knowledge Management' }]}
        subtitle="Approved public AAU clearance documents indexed for Gemini File Search."
        actions={
          <Button variant="primary" onClick={() => setUploadOpen(true)}>
            Upload official document
          </Button>
        }
      />

      <InfoBanner
        tone="info"
        title="Public official documents only (BR-074, BR-075)"
        details="Never upload student records or personal data. Only versions that are both APPROVED and INDEXED are used to answer student questions. Retiring a version removes it from Gemini File Search."
      >
        Only approved &amp; indexed public documents answer student questions.
      </InfoBanner>

      {msg && <InfoBanner tone="success">{msg}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}
      <ActiveFilterChips chips={activeChips} />

      {usage && (
        <section
          aria-label="AI assistant usage aggregates"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <KpiCard
            label="Indexed versions"
            value={usage.indexedVersions}
            formatValue={(v) => String(v)}
            accent="emerald"
            icon="Sparkles"
          />
          <KpiCard
            label="Total assistant calls"
            value={usage.totalCalls}
            formatValue={(v) => String(v)}
            accent="cobalt"
            icon="TrendingUp"
          />
          <KpiCard
            label="Failed calls"
            value={usage.failedCalls}
            formatValue={(v) => String(v)}
            accent={usage.failedCalls > 0 ? 'danger' : 'sky'}
            icon="AlertCircle"
          />
          <KpiCard
            label="Total tokens (aggregate)"
            value={usage.totalTokens}
            formatValue={(v) => String(v)}
            accent="indigo"
            icon="FileText"
          />
        </section>
      )}

      <Card title="Knowledge documents" subtitle="Search, filter by File Search status, or export metadata.">
        <DataTable
          columns={columns}
          rows={filteredDocs}
          rowKey={(r) => r.documentId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search document title or category…"
          searchAriaLabel="Search knowledge documents"
          searchKeys={['title', 'category', 'approvalReference']}
          statusFilterKey="indexingStatus"
          statusOptions={[
            { value: 'UPLOADED', label: 'Uploaded' },
            { value: 'PROCESSING', label: 'Processing' },
            { value: 'INDEXED', label: 'Indexed' },
            { value: 'FAILED', label: 'Failed' },
          ]}
          sortable
          defaultSortKey="title"
          pageSize={10}
          exportFilename="aau-ai-knowledge-documents.csv"
          exportColumns={[
            { key: 'title', label: 'Document' },
            { key: 'category', label: 'Category' },
            { key: 'approvalStatus', label: 'Approval Status' },
            { key: 'indexingStatus', label: 'Indexing Status' },
            { key: 'indexedAt', label: 'Indexed At' },
          ]}
          emptyTitle="No knowledge documents yet"
          emptyDescription="Upload an official public AAU clearance policy or guide to begin."
        />
      </Card>

      <Dialog
        open={uploadOpen}
        title="Upload official knowledge document"
        onClose={() => setUploadOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} disabled={!file} onClick={handleUpload}>
              Upload
            </Button>
          </>
        }
      >
        <form onSubmit={handleUpload} className="space-y-3">
          <Field
            id="kd-title"
            label="Document title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. AAU Undergraduate Clearance Policy 2026"
          />
          <Select
            id="kd-cat"
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: 'POLICY', label: 'Policy' },
              { value: 'PROCEDURE', label: 'Procedure' },
              { value: 'FORM_GUIDE', label: 'Form guide' },
              { value: 'FAQ', label: 'FAQ' },
              { value: 'DEPARTMENT_GUIDE', label: 'Department guide' },
              { value: 'OTHER', label: 'Other' },
            ]}
          />
          <Field
            id="kd-dept"
            label="Responsible office / department (optional)"
            value={departmentLabel}
            onChange={(e) => setDepartmentLabel(e.target.value)}
          />
          <Textarea
            id="kd-desc"
            label="Short description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
          <div className="space-y-1.5">
            <label htmlFor="kd-file" className="block text-xs font-semibold text-ink">
              File (PDF, DOCX, TXT, or Markdown — max 20 MB)
            </label>
            <input
              id="kd-file"
              type="file"
              accept=".pdf,.docx,.txt,.md"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full rounded-xl border border-border-strong bg-surface p-1 text-sm text-ink file:mr-3 file:min-h-[34px] file:cursor-pointer file:rounded-lg file:border-0 file:bg-surface-subtle file:px-3 file:text-xs file:font-semibold file:text-brand-text hover:file:bg-surface-hover"
            />
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(approveTarget)}
        title={`Approve & index "${approveTarget?.title || ''}"`}
        onClose={() => setApproveTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setApproveTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={approvalRef.trim().length < 3}
              onClick={handleApprove}
            >
              Approve & index to File Search
            </Button>
          </>
        }
      >
        <form onSubmit={handleApprove} className="space-y-3">
          <p className="text-sm text-ink-muted">
            Confirm this document is an approved public AAU resource with zero personal data.
          </p>
          <Field
            id="kd-ref"
            label="Approval reference (min 3 characters)"
            required
            value={approvalRef}
            onChange={(e) => setApprovalRef(e.target.value)}
            placeholder="e.g. AAU-REG-2026-014"
          />
        </form>
      </Dialog>
    </div>
  );
}
