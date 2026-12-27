import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  compareWorkflowVersions,
  createWorkflowDraft,
  getWorkflowDetail,
  previewWorkflowRoute,
} from '../../api/endpoints/admin.js';
import { WorkflowDraftEditor } from './WorkflowDraftEditor.jsx';
import {
  Button,
  Card,
  Checkbox,
  ErrorState,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Select,
  StatusBadge,
} from '../../design-system/components/index.js';
import { Icons } from '../../design-system/icons.js';

function formatWaitTime(metrics) {
  if (!metrics || metrics.avgWaitingHours === null || metrics.avgWaitingHours === undefined) {
    return 'No wait data yet';
  }
  const hrs = Number(metrics.avgWaitingHours);
  const formatted = hrs >= 24 ? `${(hrs / 24).toFixed(1)} days` : `${hrs.toFixed(1)} hrs`;
  const basis = metrics.avgWaitBasis === 'PENDING' ? 'active queue' : 'historical avg';
  return `${formatted} (${basis})`;
}

function versionStatusTone(status) {
  if (status === 'ACTIVE') return 'success';
  if (status === 'DRAFT') return 'warning';
  return 'neutral';
}

export function AdminWorkflowDetailPage() {
  const { typeCode } = useParams();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState('steps');
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [studioFeedback, setStudioFeedback] = useState(null);
  const [studioError, setStudioError] = useState(null);

  // Version comparison state
  const [compareFromId, setCompareFromId] = useState('');
  const [compareToId, setCompareToId] = useState('');

  // Route preview state
  const [previewCollegeId, setPreviewCollegeId] = useState('');
  const [previewDeptId, setPreviewDeptId] = useState('');
  const [previewProgramId, setPreviewProgramId] = useState('');
  const [previewSponsorship, setPreviewSponsorship] = useState('GOVERNMENT_SPONSORED');
  const [previewIsForeign, setPreviewIsForeign] = useState(false);
  const [previewWorkflowId, setPreviewWorkflowId] = useState('');
  const [previewResult, setPreviewResult] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-workflow-detail', typeCode],
    queryFn: () => getWorkflowDetail(typeCode),
    enabled: Boolean(typeCode),
  });

  const versions = useMemo(() => data?.versions || [], [data]);
  const activeVersion = useMemo(
    () => versions.find((v) => v.status === 'ACTIVE') || versions[0] || null,
    [versions]
  );
  const draftVersion = useMemo(
    () => versions.find((v) => v.status === 'DRAFT') || null,
    [versions]
  );

  async function handleCreateOrRestoreDraft(sourceWorkflowId = null) {
    setCreatingDraft(true);
    setStudioError(null);
    setStudioFeedback(null);
    try {
      const created = await createWorkflowDraft(
        typeCode,
        sourceWorkflowId ? { sourceWorkflowId } : {}
      );
      qc.invalidateQueries({ queryKey: ['admin-workflows'] });
      await refetch();
      setActiveTab('editor');
      setStudioFeedback(
        sourceWorkflowId
          ? `Created Draft v${created.versionNo} restored from v${created.sourceVersionNo}.`
          : `Created Draft v${created.versionNo} from the active workflow.`
      );
    } catch (err) {
      setStudioError(err?.message || 'Unable to create workflow draft.');
    } finally {
      setCreatingDraft(false);
    }
  }

  const viewedVersion = useMemo(() => {
    if (selectedVersionId) {
      const found = versions.find((v) => String(v.workflowId) === String(selectedVersionId));
      if (found) return found;
    }
    return activeVersion;
  }, [versions, selectedVersionId, activeVersion]);

  const effectiveCompareFrom = useMemo(() => {
    if (compareFromId) return compareFromId;
    if (versions.length >= 2) return String(versions[1].workflowId);
    return versions[0] ? String(versions[0].workflowId) : '';
  }, [compareFromId, versions]);

  const effectiveCompareTo = useMemo(() => {
    if (compareToId) return compareToId;
    return versions[0] ? String(versions[0].workflowId) : '';
  }, [compareToId, versions]);

  const {
    data: comparisonData,
    isLoading: compareLoading,
    error: compareError,
  } = useQuery({
    queryKey: ['admin-workflow-compare', typeCode, effectiveCompareFrom, effectiveCompareTo],
    queryFn: () =>
      compareWorkflowVersions(typeCode, {
        from: Number(effectiveCompareFrom),
        to: Number(effectiveCompareTo),
      }),
    enabled:
      activeTab === 'versions' &&
      Boolean(typeCode) &&
      Boolean(effectiveCompareFrom) &&
      Boolean(effectiveCompareTo),
  });

  const readinessByStageId = useMemo(() => {
    const map = new Map();
    for (const sr of data?.stageReadiness || []) {
      map.set(Number(sr.stageId), sr);
    }
    return map;
  }, [data]);

  const totalPending = useMemo(
    () =>
      (activeVersion?.stages || []).reduce(
        (sum, st) => sum + Number(st.metrics?.pendingCount || 0),
        0
      ),
    [activeVersion]
  );

  const filteredDepts = useMemo(() => {
    if (!previewCollegeId) return [];
    return (data?.previewLookups?.departments || []).filter(
      (d) => String(d.collegeId) === String(previewCollegeId)
    );
  }, [data, previewCollegeId]);

  const filteredPrograms = useMemo(() => {
    if (!previewCollegeId) return [];
    return (data?.previewLookups?.programs || []).filter((p) => {
      if (String(p.collegeId) !== String(previewCollegeId)) return false;
      if (previewDeptId && p.departmentId && String(p.departmentId) !== String(previewDeptId)) {
        return false;
      }
      return true;
    });
  }, [data, previewCollegeId, previewDeptId]);

  async function handleRunPreview(e) {
    if (e) e.preventDefault();
    setPreviewError(null);
    if (!previewCollegeId) {
      setPreviewError('Select a college to preview its clearance route.');
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await previewWorkflowRoute(typeCode, {
        collegeId: Number(previewCollegeId),
        departmentId: previewDeptId ? Number(previewDeptId) : null,
        programId: previewProgramId ? Number(previewProgramId) : null,
        isForeign: previewIsForeign || previewSponsorship === 'FOREIGN',
        sponsorshipStatus: previewSponsorship,
        workflowId: previewWorkflowId ? Number(previewWorkflowId) : null,
      });
      setPreviewResult(res);
    } catch (err) {
      setPreviewError(err?.message || 'Unable to preview workflow route.');
    } finally {
      setPreviewLoading(false);
    }
  }

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Workflow Detail"
          breadcrumbs={[
            { label: 'Home', to: '/admin' },
            { label: 'Form Workflows', to: '/admin/workflows' },
            { label: typeCode || 'Detail' },
          ]}
        />
        <ErrorState message={error.message || 'Unable to load workflow detail.'} onRetry={refetch} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? data.name : 'Workflow Detail'}
        breadcrumbs={[
          { label: 'Home', to: '/admin' },
          { label: 'Form Workflows', to: '/admin/workflows' },
          { label: data?.name || typeCode },
        ]}
        subtitle={
          data
            ? `${data.typeCode} · ${data.formNoLabel}${data.purpose ? ` — ${data.purpose}` : ''}`
            : 'Loading workflow definition…'
        }
        statusPills={
          activeVersion ? (
            <StatusBadge tone="success" label={`Active v${activeVersion.versionNo}`} />
          ) : null
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {draftVersion ? (
              <Button variant="primary" onClick={() => setActiveTab('editor')}>
                Open Draft v{draftVersion.versionNo}
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={creatingDraft}
                onClick={() => handleCreateOrRestoreDraft(null)}
              >
                Edit as new draft
              </Button>
            )}
            <Link to="/admin/workflows">
              <Button variant="secondary">Back to workflows</Button>
            </Link>
          </div>
        }
      />

      {studioFeedback && <InfoBanner tone="success">{studioFeedback}</InfoBanner>}
      {studioError && <InfoBanner tone="danger">{studioError}</InfoBanner>}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Active steps"
              value={activeVersion?.stages?.length ?? 0}
              accent="sky"
              icon="GitBranch"
            />
            <KpiCard
              label="Ready colleges"
              value={`${data?.readyCollegesCount ?? 0} / ${data?.totalColleges ?? 0}`}
              accent={(data?.unreadyColleges?.length ?? 0) > 0 ? 'amber' : 'emerald'}
              icon="CheckCircle"
            />
            <KpiCard
              label="Pending stage tasks"
              value={totalPending}
              accent="indigo"
              icon="Clock"
            />
            <KpiCard
              label="Recorded versions"
              value={versions.length}
              accent="slate"
              icon="History"
            />
          </>
        )}
      </section>

      <div
        role="tablist"
        aria-label="Workflow studio sections"
        className="flex flex-wrap gap-2 border-b border-border pb-2"
      >
        {[
          { id: 'steps', label: 'Step diagram & metrics' },
          {
            id: 'readiness',
            label: `College readiness${
              (data?.unreadyColleges?.length ?? 0) > 0
                ? ` (${data.unreadyColleges.length} unready)`
                : ''
            }`,
          },
          { id: 'preview', label: 'Route preview' },
          { id: 'versions', label: `Versions & compare (${versions.length})` },
          ...(draftVersion ? [{ id: 'editor', label: `Draft editor (v${draftVersion.versionNo})` }] : []),
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
              activeTab === tab.id
                ? 'bg-brand text-white shadow-sm'
                : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Ordered Step Diagram & Per-Step Metrics */}
      {activeTab === 'steps' && (
        <Card
          title="Ordered sequential step diagram"
          subtitle="Tasks progress strictly from step 1 to the locked Registrar final step."
          actions={
            versions.length > 0 ? (
              <div className="min-w-[200px]">
                <Select
                  id="workflow-version-view"
                  aria-label="Select workflow version to inspect"
                  size="sm"
                  value={viewedVersion ? String(viewedVersion.workflowId) : ''}
                  onChange={(e) => setSelectedVersionId(e.target.value)}
                  options={versions.map((v) => ({
                    value: String(v.workflowId),
                    label: `v${v.versionNo} (${v.status})`,
                  }))}
                />
              </div>
            ) : null
          }
        >
          {isLoading ? (
            <p className="py-6 text-sm text-ink-muted">Loading workflow steps…</p>
          ) : !viewedVersion || viewedVersion.stages.length === 0 ? (
            <p className="py-6 text-sm text-ink-muted">No stages defined for this version.</p>
          ) : (
            <ol className="space-y-3" aria-label="Sequential workflow steps">
              {viewedVersion.stages.map((st, idx) => {
                const sr = readinessByStageId.get(st.stageId);
                return (
                  <li key={st.stageId} className="relative">
                    <div className="rounded-2xl border border-border bg-surface-subtle/30 p-4 transition hover:border-brand/40">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white"
                          >
                            {st.sequenceNo}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-ink">{st.officeTypeTitle}</h3>
                              <span className="font-mono text-[11px] text-ink-muted">
                                {st.officeTypeCode}
                              </span>
                            </div>
                            <p className="text-xs text-ink-muted">
                              Approving role: <strong className="text-ink">{st.roleTitle}</strong>{' '}
                              <span className="font-mono text-[11px]">({st.roleCode})</span>
                            </p>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              <StatusBadge
                                tone={st.conditionType === 'ALWAYS' ? 'neutral' : 'info'}
                                label={st.conditionLabel}
                              />
                              {st.isMandatory && <StatusBadge tone="info" label="Mandatory" />}
                              {st.isLockedLast && (
                                <StatusBadge tone="warning" label="Locked final step" />
                              )}
                              {st.isDepartmentScoped && (
                                <StatusBadge tone="neutral" label="Department-scoped" />
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
                          <div className="flex items-center gap-4 text-xs">
                            <div className="text-right">
                              <div className="text-ink-muted">Pending</div>
                              <div className="font-bold text-ink tabular-nums">
                                {st.metrics?.pendingCount ?? 0}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-ink-muted">Avg wait</div>
                              <div className="font-semibold text-ink tabular-nums">
                                {formatWaitTime(st.metrics)}
                              </div>
                            </div>
                          </div>
                          {sr && (
                            <StatusBadge
                              tone={
                                sr.status === 'READY'
                                  ? 'success'
                                  : sr.status === 'BLOCKED'
                                    ? 'danger'
                                    : 'warning'
                              }
                              label={`Ready: ${sr.readyCollegesCount}/${sr.totalColleges} colleges`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                    {idx < viewedVersion.stages.length - 1 && (
                      <div
                        aria-hidden="true"
                        className="flex justify-center py-1 text-ink-subtle"
                      >
                        <Icons.ArrowDown className="h-4 w-4" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      )}

      {/* TAB 2: College Readiness for Every Step */}
      {activeTab === 'readiness' && (
        <Card
          title="College readiness by workflow step"
          subtitle="Every active college needs an active office and at least one active officer for each mandatory step."
          actions={
            <Link to="/admin/offices">
              <Button size="sm" variant="secondary">
                Manage offices & officers
              </Button>
            </Link>
          }
        >
          {(data?.stageReadiness || []).length === 0 ? (
            <p className="py-6 text-sm text-ink-muted">No readiness data available.</p>
          ) : (
            <div className="space-y-4">
              {data.stageReadiness.map((sr) => (
                <div
                  key={sr.stageId}
                  className="rounded-2xl border border-border bg-surface-subtle/20 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-ink">
                        {sr.sequenceNo}. {sr.stageTitle}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        {sr.officeTypeCode}
                        {sr.isDepartmentScoped ? ' · Department-scoped' : ' · College / Cross-college'}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        sr.status === 'READY'
                          ? 'success'
                          : sr.status === 'BLOCKED'
                            ? 'danger'
                            : 'warning'
                      }
                      label={`${sr.readyCollegesCount} / ${sr.totalColleges} colleges ready`}
                    />
                  </div>
                  {sr.unreadyColleges.length === 0 ? (
                    <p className="mt-2 text-xs text-status-success-text">
                      All active colleges have an active office and at least one active officer.
                    </p>
                  ) : (
                    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                      {sr.unreadyColleges.map((u) => (
                        <li
                          key={`${sr.stageId}-${u.collegeId}`}
                          className="rounded-xl border border-status-warning-border bg-status-warning-bg/40 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink">
                              {u.collegeCode} — {u.collegeName}
                            </span>
                            <StatusBadge
                              tone={u.reason === 'NO_ACTIVE_OFFICE' ? 'danger' : 'warning'}
                              label={
                                u.reason === 'NO_ACTIVE_OFFICE' ? 'No office' : 'No officer'
                              }
                            />
                          </div>
                          {u.details && <p className="mt-1 text-ink-muted">{u.details}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: Interactive Read-Only Route Preview */}
      {activeTab === 'preview' && (
        <div className="space-y-4">
          <InfoBanner tone="info" title="Read-only route simulation">
            Choose a college, optional department and program, and student flags to see the exact
            offices that will handle a submission. This preview never creates any request, draft, or
            database record.
          </InfoBanner>

          <Card title="Simulate student context">
            <form onSubmit={handleRunPreview} className="space-y-4">
              {previewError && <InfoBanner tone="danger">{previewError}</InfoBanner>}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Select
                  id="preview-college"
                  label="College"
                  required
                  value={previewCollegeId}
                  onChange={(e) => {
                    setPreviewCollegeId(e.target.value);
                    setPreviewDeptId('');
                    setPreviewProgramId('');
                  }}
                  placeholder="Select college…"
                  options={(data?.previewLookups?.colleges || []).map((c) => ({
                    value: String(c.collegeId),
                    label: `${c.code} — ${c.name}${c.campus ? ` (${c.campus})` : ''}`,
                  }))}
                />
                <Select
                  id="preview-department"
                  label="Department (optional)"
                  disabled={!previewCollegeId || filteredDepts.length === 0}
                  value={previewDeptId}
                  onChange={(e) => {
                    setPreviewDeptId(e.target.value);
                    setPreviewProgramId('');
                  }}
                  placeholder={
                    !previewCollegeId ? 'Select college first…' : 'Any / College-wide'
                  }
                  options={filteredDepts.map((d) => ({
                    value: String(d.departmentId),
                    label: d.name,
                  }))}
                />
                <Select
                  id="preview-program"
                  label="Academic program (optional)"
                  disabled={!previewCollegeId || filteredPrograms.length === 0}
                  value={previewProgramId}
                  onChange={(e) => setPreviewProgramId(e.target.value)}
                  placeholder={!previewCollegeId ? 'Select college first…' : 'Any program'}
                  options={filteredPrograms.map((p) => ({
                    value: String(p.programId),
                    label: `${p.name} (${p.level})`,
                  }))}
                />
                <Select
                  id="preview-sponsorship"
                  label="Sponsorship status"
                  value={previewSponsorship}
                  onChange={(e) => {
                    setPreviewSponsorship(e.target.value);
                    if (e.target.value === 'FOREIGN') setPreviewIsForeign(true);
                  }}
                  options={[
                    { value: 'GOVERNMENT_SPONSORED', label: 'Government sponsored' },
                    { value: 'SELF_SPONSORED', label: 'Self sponsored' },
                    { value: 'FOREIGN', label: 'Foreign student' },
                  ]}
                />
                <Select
                  id="preview-version"
                  label="Workflow version"
                  value={previewWorkflowId}
                  onChange={(e) => setPreviewWorkflowId(e.target.value)}
                  placeholder={
                    activeVersion ? `Active (v${activeVersion.versionNo})` : 'Active version'
                  }
                  options={versions.map((v) => ({
                    value: String(v.workflowId),
                    label: `v${v.versionNo} (${v.status})`,
                  }))}
                />
                <div className="flex items-end pb-2">
                  <Checkbox
                    id="preview-is-foreign"
                    label="Foreign student flag"
                    checked={previewIsForeign || previewSponsorship === 'FOREIGN'}
                    onChange={(e) => {
                      setPreviewIsForeign(e.target.checked);
                      if (!e.target.checked && previewSponsorship === 'FOREIGN') {
                        setPreviewSponsorship('GOVERNMENT_SPONSORED');
                      }
                    }}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={previewLoading}>
                  Preview resolved route
                </Button>
              </div>
            </form>
          </Card>

          {previewResult && (
            <Card
              title={`Resolved route — ${previewResult.context.collegeCode} (v${previewResult.versionNo})`}
              subtitle={`${previewResult.context.collegeName}${
                previewResult.context.departmentName
                  ? ` · ${previewResult.context.departmentName}`
                  : ''
              }${
                previewResult.context.programName ? ` · ${previewResult.context.programName}` : ''
              }`}
              actions={
                <StatusBadge
                  tone={previewResult.canSubmit ? 'success' : 'danger'}
                  label={previewResult.canSubmit ? 'Ready to submit' : 'Submission blocked'}
                />
              }
            >
              {previewResult.blockers.length > 0 && (
                <div className="mb-4">
                  <InfoBanner tone="danger" title="Submission would be blocked">
                    {previewResult.blockers.join(' ')}
                  </InfoBanner>
                </div>
              )}
              <ol className="space-y-2.5">
                {previewResult.steps.map((step) => (
                  <li
                    key={step.stageId}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-surface-subtle/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-ink">
                          {step.sequenceNo}. {step.stageTitle}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted">
                          {step.officeTypeCode}
                        </span>
                      </div>
                      <div className="text-xs text-ink-muted">
                        {step.applies
                          ? step.resolvedOfficeTitle
                            ? `Resolved office: ${step.resolvedOfficeTitle} (${step.activeOfficerCount} active officer${step.activeOfficerCount === 1 ? '' : 's'})`
                            : 'No active office configured'
                          : step.skipReason || 'Skipped by condition'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {step.applies && step.resolvedOfficeTitle && (
                        <StatusBadge
                          tone={step.isCrossCollege ? 'info' : 'neutral'}
                          label={step.isCrossCollege ? 'Cross-college' : 'College'}
                        />
                      )}
                      <StatusBadge
                        tone={
                          step.readinessStatus === 'READY'
                            ? 'success'
                            : step.readinessStatus === 'SKIPPED'
                              ? 'neutral'
                              : step.readinessStatus === 'NO_OFFICER'
                                ? 'warning'
                                : 'danger'
                        }
                        label={
                          step.readinessStatus === 'READY'
                            ? 'Ready'
                            : step.readinessStatus === 'SKIPPED'
                              ? 'Skipped'
                              : step.readinessStatus === 'NO_OFFICER'
                                ? 'No officer'
                                : 'No office'
                        }
                      />
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      )}

      {/* TAB 4: Version History & Version Comparison */}
      {activeTab === 'versions' && (
        <div className="space-y-6">
          <Card title="Version history">
            <ul className="divide-y divide-border">
              {versions.map((v) => (
                <li
                  key={v.workflowId}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-ink">Version {v.versionNo}</span>
                      <StatusBadge tone={versionStatusTone(v.status)} label={v.status} />
                      <span className="text-xs text-ink-muted">
                        {v.stages.length} steps
                        {v.effectiveFrom ? ` · Effective ${v.effectiveFrom}` : ''}
                      </span>
                    </div>
                    {v.changeNote && <p className="text-xs text-ink-muted">{v.changeNote}</p>}
                    {v.publishedByName && (
                      <p className="text-[11px] text-ink-subtle">
                        Published by {v.publishedByName}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {v.status === 'RETIRED' && !draftVersion && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={creatingDraft}
                        onClick={() => handleCreateOrRestoreDraft(v.workflowId)}
                      >
                        Restore to draft
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setSelectedVersionId(String(v.workflowId));
                        setActiveTab('steps');
                      }}
                    >
                      View steps
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card
            title="Compare two versions"
            subtitle="Inspect added, removed, reordered, or modified steps side by side."
          >
            {versions.length < 2 ? (
              <p className="text-sm text-ink-muted">
                Only one version exists for this form so far. Comparison will activate once a second
                version is created.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    id="compare-from-version"
                    label="Base version (From)"
                    value={effectiveCompareFrom}
                    onChange={(e) => setCompareFromId(e.target.value)}
                    options={versions.map((v) => ({
                      value: String(v.workflowId),
                      label: `v${v.versionNo} (${v.status})`,
                    }))}
                  />
                  <Select
                    id="compare-to-version"
                    label="Target version (To)"
                    value={effectiveCompareTo}
                    onChange={(e) => setCompareToId(e.target.value)}
                    options={versions.map((v) => ({
                      value: String(v.workflowId),
                      label: `v${v.versionNo} (${v.status})`,
                    }))}
                  />
                </div>

                {compareError && (
                  <InfoBanner tone="danger">
                    {compareError.message || 'Unable to compare versions.'}
                  </InfoBanner>
                )}
                {compareLoading && <p className="text-sm text-ink-muted">Comparing versions…</p>}

                {comparisonData && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge
                        tone="success"
                        label={`+${comparisonData.summary.addedCount} added`}
                      />
                      <StatusBadge
                        tone="danger"
                        label={`-${comparisonData.summary.removedCount} removed`}
                      />
                      <StatusBadge
                        tone="warning"
                        label={`${comparisonData.summary.changedCount} modified`}
                      />
                      <StatusBadge
                        tone="neutral"
                        label={`${comparisonData.summary.unchangedCount} unchanged`}
                      />
                    </div>

                    {comparisonData.added.map((s) => (
                      <div
                        key={`add-${s.officeTypeCode}`}
                        className="rounded-xl border border-status-success-border bg-status-success-bg/40 px-3 py-2 text-xs"
                      >
                        <strong className="text-ink">Added step {s.sequenceNo}:</strong>{' '}
                        {s.officeTypeTitle} ({s.roleTitle})
                      </div>
                    ))}
                    {comparisonData.removed.map((s) => (
                      <div
                        key={`rem-${s.officeTypeCode}`}
                        className="rounded-xl border border-status-danger-border bg-status-danger-bg/40 px-3 py-2 text-xs"
                      >
                        <strong className="text-ink">Removed step {s.sequenceNo}:</strong>{' '}
                        {s.officeTypeTitle} ({s.roleTitle})
                      </div>
                    ))}
                    {comparisonData.changed.map((c) => (
                      <div
                        key={`chg-${c.officeTypeCode}`}
                        className="rounded-xl border border-status-warning-border bg-status-warning-bg/40 px-3 py-2 text-xs"
                      >
                        <strong className="text-ink">{c.to.officeTypeTitle}:</strong>{' '}
                        {c.changes
                          .map((ch) => `${ch.label}: ${String(ch.from)} → ${String(ch.to)}`)
                          .join(' · ')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 5: Workflow Draft Editor */}
      {activeTab === 'editor' && draftVersion && (
        <WorkflowDraftEditor
          draftVersion={draftVersion}
          editorLookups={data?.editorLookups}
          onSaved={async () => {
            await refetch();
          }}
          onPublished={async (verNo) => {
            qc.invalidateQueries({ queryKey: ['admin-workflows'] });
            await refetch();
            setActiveTab('steps');
            setStudioFeedback(
              `Workflow v${verNo} published and active. New submissions will use v${verNo}; already-submitted requests keep their original version.`
            );
          }}
          onDiscarded={async () => {
            qc.invalidateQueries({ queryKey: ['admin-workflows'] });
            await refetch();
            setActiveTab('steps');
            setStudioFeedback('Workflow draft discarded.');
          }}
        />
      )}
    </div>
  );
}
