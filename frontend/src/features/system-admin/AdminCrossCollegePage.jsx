import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createCrossCollegeRule,
  getCrossCollegeCoverage,
  listCrossCollegeScopes,
  setCrossCollegeRuleStatus,
  setupStandardKennedyRules,
  updateCrossCollegeRule,
} from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  DataTable,
  Dialog,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Select,
  StatusBadge,
} from '../../design-system/components/index.js';

const WARNING_LABELS = {
  INACTIVE_OFFICE: 'Office inactive',
  NO_ACTIVE_OFFICER: 'No active officer',
  NON_CROSS_COLLEGE_OFFICE: 'Not cross-college',
};

const ACTION_LABELS = {
  CREATE: { label: 'Add rule', tone: 'info' },
  ALREADY_ACTIVE: { label: 'Already active', tone: 'success' },
  REPLACE_CONFLICT: { label: 'Replace conflicting rule', tone: 'warning' },
};

export function AdminCrossCollegePage() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState('rules');
  const [selectedFormCode, setSelectedFormCode] = useState('');

  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [officeTypeId, setOfficeTypeId] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [formTypeId, setFormTypeId] = useState('');
  const [appliesTo, setAppliesTo] = useState('ALL_COLLEGES');
  const [campus, setCampus] = useState('');
  const [formError, setFormError] = useState(null);

  const [kennedyDialogOpen, setKennedyDialogOpen] = useState(false);
  const [kennedyPreview, setKennedyPreview] = useState(null);
  const [kennedyLoading, setKennedyLoading] = useState(false);
  const [kennedyError, setKennedyError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const {
    data: scopesData,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['admin-cross-college'],
    queryFn: listCrossCollegeScopes,
  });

  const {
    data: coverageData,
    isLoading: coverageLoading,
    error: coverageError,
    refetch: refetchCoverage,
  } = useQuery({
    queryKey: ['admin-cross-college-coverage'],
    queryFn: getCrossCollegeCoverage,
  });

  const rules = useMemo(() => scopesData?.rules || [], [scopesData]);
  const lookups = useMemo(
    () =>
      scopesData?.lookups || {
        crossCollegeOffices: [],
        officeTypes: [],
        forms: [],
        campuses: [],
      },
    [scopesData]
  );

  const summary = useMemo(() => {
    const active = rules.filter((r) => r.status === 'ACTIVE').length;
    const inactive = rules.filter((r) => r.status !== 'ACTIVE').length;
    const withWarnings = rules.filter(
      (r) => r.status === 'ACTIVE' && Array.isArray(r.warnings) && r.warnings.length > 0
    ).length;
    return { total: rules.length, active, inactive, withWarnings };
  }, [rules]);

  const matchingActiveOffices = useMemo(() => {
    const allCross = lookups.crossCollegeOffices || [];
    return allCross.filter(
      (o) =>
        o.status === 'ACTIVE' &&
        (!officeTypeId || String(o.officeTypeId) === String(officeTypeId))
    );
  }, [lookups, officeTypeId]);

  const effectiveFormCode = useMemo(() => {
    const forms = coverageData?.forms || [];
    if (selectedFormCode && forms.some((f) => f.typeCode === selectedFormCode)) {
      return selectedFormCode;
    }
    return forms[0]?.typeCode || '';
  }, [coverageData, selectedFormCode]);

  const activeCoverageForm = useMemo(
    () => (coverageData?.forms || []).find((f) => f.typeCode === effectiveFormCode) || null,
    [coverageData, effectiveFormCode]
  );

  function refreshAll() {
    qc.invalidateQueries({ queryKey: ['admin-cross-college'] });
    qc.invalidateQueries({ queryKey: ['admin-cross-college-coverage'] });
    refetch();
    refetchCoverage();
  }

  function openCreateDialog() {
    setEditingRule(null);
    setOfficeTypeId('');
    setOfficeId('');
    setFormTypeId('');
    setAppliesTo('ALL_COLLEGES');
    setCampus('');
    setFormError(null);
    setRuleDialogOpen(true);
  }

  function openEditDialog(row) {
    setEditingRule(row);
    setOfficeTypeId(String(row.officeTypeId));
    setOfficeId(String(row.officeId));
    setFormTypeId(String(row.formTypeId));
    setAppliesTo(row.appliesTo);
    setCampus(row.campus || '');
    setFormError(null);
    setRuleDialogOpen(true);
  }

  async function handleSaveRule(e) {
    if (e) e.preventDefault();
    setFormError(null);
    if (!officeTypeId) {
      setFormError('Select an office type.');
      return;
    }
    if (!officeId) {
      setFormError('Select an active cross-college office matching that office type.');
      return;
    }
    if (!formTypeId) {
      setFormError('Select a clearance form.');
      return;
    }
    if (appliesTo === 'CAMPUS' && !campus.trim()) {
      setFormError('Select a campus when rule scope is set to one campus.');
      return;
    }

    setSaving(true);
    setErrMsg(null);
    try {
      const payload = {
        officeTypeId: Number(officeTypeId),
        officeId: Number(officeId),
        formTypeId: Number(formTypeId),
        appliesTo,
        campus: appliesTo === 'CAMPUS' ? campus.trim() : null,
      };
      if (editingRule) {
        await updateCrossCollegeRule(editingRule.scopeId, payload);
        setFeedback('Cross-college routing rule updated. Changes apply to new submissions only.');
      } else {
        await createCrossCollegeRule(payload);
        setFeedback('Cross-college routing rule created. Changes apply to new submissions only.');
      }
      setRuleDialogOpen(false);
      refreshAll();
    } catch (err) {
      setFormError(err?.message || 'Unable to save routing rule.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(row) {
    const nextStatus = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setSaving(true);
    setErrMsg(null);
    setFeedback(null);
    try {
      await setCrossCollegeRuleStatus(row.scopeId, nextStatus);
      setFeedback(
        nextStatus === 'ACTIVE'
          ? `Routing rule for ${row.formName} activated.`
          : `Routing rule for ${row.formName} deactivated. Existing submitted requests are unaffected.`
      );
      refreshAll();
    } catch (err) {
      setErrMsg(err?.message || 'Unable to update rule status.');
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenKennedyPreview() {
    setKennedyError(null);
    setKennedyPreview(null);
    setKennedyLoading(true);
    setKennedyDialogOpen(true);
    try {
      const preview = await setupStandardKennedyRules({ dryRun: true });
      setKennedyPreview(preview);
    } catch (err) {
      setKennedyError(err?.message || 'Unable to prepare standard Kennedy rules.');
    } finally {
      setKennedyLoading(false);
    }
  }

  async function handleConfirmKennedyApply() {
    setSaving(true);
    setKennedyError(null);
    try {
      await setupStandardKennedyRules({
        dryRun: false,
        officeId: kennedyPreview?.kennedyOffice?.officeId ?? null,
      });
      setKennedyDialogOpen(false);
      setFeedback(
        'Standard Kennedy Library routing rules applied. Changes affect new submissions only.'
      );
      refreshAll();
    } catch (err) {
      setKennedyError(err?.message || 'Unable to apply standard Kennedy rules.');
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'officeTitle',
      label: 'Cross-college office',
      render: (r) => (
        <div className="space-y-1">
          <div className="font-semibold text-ink">{r.officeTitle}</div>
          <div className="text-xs text-ink-muted">{r.officeTypeTitle}</div>
          {Array.isArray(r.warnings) && r.warnings.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {r.warnings.map((w) => (
                <StatusBadge key={w} tone="warning" label={WARNING_LABELS[w] || w} />
              ))}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'formName',
      label: 'Clearance form',
      render: (r) => (
        <div>
          <div className="font-medium text-ink">{r.formName}</div>
          <div className="font-mono text-xs text-ink-muted">{r.typeCode}</div>
        </div>
      ),
    },
    {
      key: 'appliesTo',
      label: 'Applies to',
      render: (r) =>
        r.appliesTo === 'ALL_COLLEGES' ? (
          <StatusBadge tone="info" label="All colleges" />
        ) : (
          <StatusBadge tone="neutral" label={`Campus: ${r.campus}`} />
        ),
    },
    {
      key: 'activeOfficerCount',
      label: 'Active officers',
      render: (r) => (
        <span
          className={`font-semibold tabular-nums ${
            r.activeOfficerCount === 0 ? 'text-status-warning-text' : 'text-ink'
          }`}
        >
          {r.activeOfficerCount}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge
          tone={r.status === 'ACTIVE' ? 'success' : 'neutral'}
          label={r.status === 'ACTIVE' ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => openEditDialog(r)}>
            Edit
          </Button>
          <Button
            size="sm"
            variant={r.status === 'ACTIVE' ? 'ghost' : 'primary'}
            disabled={saving}
            onClick={() => handleToggleStatus(r)}
          >
            {r.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cross-College Offices"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Cross-College Offices' }]}
        subtitle="Manage cross-college routing rules and inspect which office handles every workflow step per college."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={handleOpenKennedyPreview}>
              Set up standard Kennedy rules
            </Button>
            <Button variant="primary" onClick={openCreateDialog}>
              Add routing rule
            </Button>
          </div>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <InfoBanner tone="info" title="Deterministic routing — new submissions only">
        Campus-specific rules take priority over all-college rules. Activating, editing, or
        deactivating a rule affects only new submissions; requests already in review keep their
        existing route.
      </InfoBanner>

      <section className="grid gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard label="Active rules" value={summary.active} accent="emerald" icon="CheckCircle" />
            <KpiCard label="Inactive rules" value={summary.inactive} accent="slate" icon="PauseCircle" />
            <KpiCard
              label="Active rules with warnings"
              value={summary.withWarnings}
              accent={summary.withWarnings > 0 ? 'amber' : 'sky'}
              icon="AlertTriangle"
            />
          </>
        )}
      </section>

      <div
        role="tablist"
        aria-label="Cross-college office views"
        className="flex flex-wrap gap-2 border-b border-border pb-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rules'}
          onClick={() => setActiveTab('rules')}
          className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
            activeTab === 'rules'
              ? 'bg-brand text-white shadow-sm'
              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
          }`}
        >
          Routing rules ({summary.total})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'coverage'}
          onClick={() => setActiveTab('coverage')}
          className={`min-h-[40px] rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
            activeTab === 'coverage'
              ? 'bg-brand text-white shadow-sm'
              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
          }`}
        >
          Coverage grid
        </button>
      </div>

      {activeTab === 'rules' ? (
        <Card
          title="Cross-college routing rules"
          subtitle="Rules are never hard-deleted — deactivate a rule to preserve history."
        >
          <DataTable
            columns={columns}
            rows={rules}
            rowKey={(r) => r.scopeId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            searchable
            searchPlaceholder="Search office, office type, form, or campus…"
            searchAriaLabel="Search cross-college routing rules"
            searchKeys={['officeTitle', 'officeTypeTitle', 'formName', 'typeCode', 'campus']}
            statusFilterKey="status"
            statusOptions={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
            sortable
            defaultSortKey="formName"
            exportFilename="aau-cross-college-rules.csv"
            emptyTitle="No cross-college routing rules"
            emptyDescription="Add a routing rule or run the standard Kennedy Library setup."
          />
        </Card>
      ) : (
        <Card
          title="Effective routing coverage grid"
          subtitle="Resolved live using the exact same route resolver as student submissions."
          actions={
            <div className="min-w-[220px]">
              <Select
                id="coverage-form-select"
                aria-label="Select clearance form for coverage grid"
                size="sm"
                value={effectiveFormCode}
                onChange={(e) => setSelectedFormCode(e.target.value)}
                options={(coverageData?.forms || []).map((f) => ({
                  value: f.typeCode,
                  label: `${f.name} (v${f.versionNo})`,
                }))}
              />
            </div>
          }
        >
          {coverageError && (
            <InfoBanner tone="danger">{coverageError.message || 'Unable to load coverage grid.'}</InfoBanner>
          )}
          {coverageLoading ? (
            <p className="py-6 text-sm text-ink-muted">Loading live coverage…</p>
          ) : !activeCoverageForm ? (
            <p className="py-6 text-sm text-ink-muted">No active workflow found for coverage preview.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/60 text-ink-muted">
                    <th className="px-3 py-2.5 font-semibold">Workflow step</th>
                    {(coverageData?.colleges || []).map((col) => (
                      <th key={col.collegeId} className="px-3 py-2.5 font-semibold">
                        <div className="text-ink">{col.code}</div>
                        <div className="font-normal text-ink-muted">{col.campus || '—'}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {activeCoverageForm.stages.map((st) => (
                    <tr key={st.stageId} className="hover:bg-surface-subtle/40">
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-semibold text-ink">
                          {st.sequenceNo}. {st.stageTitle}
                        </div>
                        <div className="font-mono text-[11px] text-ink-muted">
                          {st.officeTypeCode}
                        </div>
                      </td>
                      {st.cells.map((cell) => (
                        <td key={cell.collegeId} className="px-3 py-2.5 align-top">
                          {cell.warning === 'NO_OFFICE' ? (
                            <StatusBadge tone="danger" label="No active office" />
                          ) : (
                            <div className="space-y-1">
                              <div className="font-medium text-ink">{cell.officeTitle}</div>
                              <div className="flex flex-wrap gap-1">
                                <StatusBadge
                                  tone={cell.isCrossCollege ? 'info' : 'neutral'}
                                  label={cell.isCrossCollege ? 'Cross-college' : 'College'}
                                />
                                {cell.warning === 'NO_OFFICER' && (
                                  <StatusBadge tone="warning" label="No officer" />
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Create / Edit Rule Dialog */}
      <Dialog
        open={ruleDialogOpen}
        title={editingRule ? 'Edit routing rule' : 'Add cross-college routing rule'}
        onClose={() => setRuleDialogOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRuleDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleSaveRule}>
              {editingRule ? 'Save changes' : 'Create rule'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveRule} className="space-y-3">
          {formError && <InfoBanner tone="danger">{formError}</InfoBanner>}
          <Select
            id="ccs-office-type"
            label="Office type"
            required
            value={officeTypeId}
            onChange={(e) => {
              setOfficeTypeId(e.target.value);
              setOfficeId('');
            }}
            placeholder="Select office type…"
            options={(lookups.officeTypes || []).map((ot) => ({
              value: String(ot.officeTypeId),
              label: ot.defaultTitle,
            }))}
          />
          <Select
            id="ccs-office"
            label="Cross-college office"
            required
            disabled={!officeTypeId}
            value={officeId}
            onChange={(e) => setOfficeId(e.target.value)}
            placeholder={
              !officeTypeId
                ? 'Select office type first…'
                : matchingActiveOffices.length === 0
                  ? 'No active cross-college office of this type'
                  : 'Select active cross-college office…'
            }
            options={matchingActiveOffices.map((o) => ({
              value: String(o.officeId),
              label:
                o.activeOfficerCount === 0
                  ? `${o.title} (0 active officers)`
                  : `${o.title} (${o.activeOfficerCount} officer${o.activeOfficerCount === 1 ? '' : 's'})`,
            }))}
          />
          {officeTypeId && matchingActiveOffices.length === 0 && (
            <InfoBanner tone="warning">
              No active cross-college office exists for this office type.{' '}
              <Link to="/admin/offices" className="font-semibold underline">
                Create one in Offices
              </Link>{' '}
              first.
            </InfoBanner>
          )}
          <Select
            id="ccs-form"
            label="Clearance form"
            required
            value={formTypeId}
            onChange={(e) => setFormTypeId(e.target.value)}
            placeholder="Select clearance form…"
            options={(lookups.forms || []).map((f) => ({
              value: String(f.formTypeId),
              label: f.name,
            }))}
          />
          <Select
            id="ccs-applies-to"
            label="Rule scope"
            required
            value={appliesTo}
            onChange={(e) => {
              setAppliesTo(e.target.value);
              if (e.target.value === 'ALL_COLLEGES') setCampus('');
            }}
            options={[
              { value: 'ALL_COLLEGES', label: 'All colleges (University-wide)' },
              { value: 'CAMPUS', label: 'Single campus only' },
            ]}
          />
          {appliesTo === 'CAMPUS' && (
            <Select
              id="ccs-campus"
              label="Campus"
              required
              value={campus}
              onChange={(e) => setCampus(e.target.value)}
              placeholder="Select campus…"
              options={(lookups.campuses || []).map((c) => ({ value: c, label: c }))}
            />
          )}
        </form>
      </Dialog>

      {/* Standard Kennedy Rules Preview & Confirmation Dialog */}
      <Dialog
        open={kennedyDialogOpen}
        title="Set up standard Kennedy Library rules"
        onClose={() => setKennedyDialogOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setKennedyDialogOpen(false)}>
              Cancel
            </Button>
            {kennedyPreview && (
              <Button variant="primary" loading={saving} onClick={handleConfirmKennedyApply}>
                Confirm and apply rules
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3">
          {kennedyLoading && <p className="text-sm text-ink-muted">Calculating routing preview…</p>}
          {kennedyError && (
            <InfoBanner tone="danger">
              {kennedyError}{' '}
              <Link to="/admin/offices" className="font-semibold underline">
                Go to Offices
              </Link>
            </InfoBanner>
          )}
          {kennedyPreview && (
            <>
              <InfoBanner tone="info">
                Target office: <strong>{kennedyPreview.kennedyOffice.title}</strong> (
                {kennedyPreview.kennedyOffice.activeOfficerCount} active officer
                {kennedyPreview.kennedyOffice.activeOfficerCount === 1 ? '' : 's'}). Already
                submitted requests will keep their existing route.
              </InfoBanner>
              {kennedyPreview.warnings?.map((w, i) => (
                <InfoBanner key={i} tone="warning">
                  {w}
                </InfoBanner>
              ))}
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Planned standard rules
                </h3>
                <ul className="space-y-1.5">
                  {kennedyPreview.plannedRules.map((r) => {
                    const meta = ACTION_LABELS[r.action] || { label: r.action, tone: 'neutral' };
                    return (
                      <li
                        key={`${r.typeCode}-${r.appliesTo}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                      >
                        <span>
                          <strong className="text-ink">{r.formName}</strong> ·{' '}
                          {r.appliesTo === 'ALL_COLLEGES' ? 'All colleges' : `${r.campus} campus`}
                        </span>
                        <StatusBadge tone={meta.tone} label={meta.label} />
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Colleges whose routing will change ({kennedyPreview.affectedColleges.length})
                </h3>
                {kennedyPreview.affectedColleges.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No college routing changes — all colleges already resolve to the standard offices.
                  </p>
                ) : (
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                    {kennedyPreview.affectedColleges.map((c, idx) => (
                      <li
                        key={`${c.formTypeCode}-${c.collegeId}-${idx}`}
                        className="rounded-lg border border-border bg-surface-subtle/40 px-3 py-2 text-xs"
                      >
                        <div className="font-semibold text-ink">
                          {c.collegeCode} ({c.campus || '—'}) · {c.formName}
                        </div>
                        <div className="text-ink-muted">
                          {c.beforeOfficeTitle} →{' '}
                          <span className="font-semibold text-brand-text">{c.afterOfficeTitle}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}
