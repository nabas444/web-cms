import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createCollegeOffice,
  createCollegeProposal,
  deactivateCollegeOffice,
  listCollegeDepartments,
  listCollegeOffices,
  listOfficeTypesLookup,
  reactivateCollegeOffice,
  updateCollegeOffice,
} from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';

export function CollegeOfficesPage() {
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editingOffice, setEditingOffice] = useState(null);
  const [officeTypeId, setOfficeTypeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [title, setTitle] = useState('');
  const [formError, setFormError] = useState(null);

  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [deactivateError, setDeactivateError] = useState(null);

  const [proposeOffice, setProposeOffice] = useState(null);
  const [proposeReason, setProposeReason] = useState('');
  const [proposeError, setProposeError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const { data: offices, isLoading, error, refetch } = useQuery({
    queryKey: ['college-offices'],
    queryFn: listCollegeOffices,
  });
  const { data: officeTypes } = useQuery({
    queryKey: ['office-types'],
    queryFn: listOfficeTypesLookup,
    enabled: formOpen && !editingOffice,
  });
  const { data: departments } = useQuery({
    queryKey: ['college-departments'],
    queryFn: listCollegeDepartments,
    enabled: formOpen,
  });

  const rows = useMemo(() => offices || [], [offices]);
  const summary = useMemo(() => {
    const active = rows.filter((o) => o.status === 'ACTIVE').length;
    const officers = rows.reduce((s, o) => s + Number(o.officerCount || 0), 0);
    const openTasks = rows.reduce((s, o) => s + Number(o.openTasks || 0), 0);
    return { active, officers, openTasks };
  }, [rows]);

  function openCreateDialog() {
    setEditingOffice(null);
    setOfficeTypeId('');
    setDepartmentId('');
    setTitle('');
    setFormError(null);
    setFormOpen(true);
  }

  function openEditDialog(row) {
    setEditingOffice(row);
    setOfficeTypeId(String(row.officeTypeId || ''));
    setDepartmentId(row.departmentId ? String(row.departmentId) : '');
    setTitle(row.title || '');
    setFormError(null);
    setFormOpen(true);
  }

  function closeFormDialog() {
    setFormOpen(false);
    setEditingOffice(null);
    setFormError(null);
  }

  async function handleSaveOffice(e) {
    if (e) e.preventDefault();
    setFormError(null);
    const trimmed = title.trim();
    if (!editingOffice && !officeTypeId) {
      setFormError('Select an office type.');
      return;
    }
    if (trimmed.length < 2) {
      setFormError('Office title must be at least 2 characters.');
      return;
    }

    setSaving(true);
    setErrMsg(null);
    try {
      if (editingOffice) {
        await updateCollegeOffice(editingOffice.officeId, {
          title: trimmed,
          departmentId: departmentId ? Number(departmentId) : null,
        });
        setFeedback('Office updated.');
      } else {
        await createCollegeOffice({
          officeTypeId: Number(officeTypeId),
          departmentId: departmentId ? Number(departmentId) : null,
          title: trimmed,
        });
        setFeedback('College office created.');
      }
      closeFormDialog();
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
      await refetch();
    } catch (err) {
      setFormError(err?.message || 'Unable to save office.');
    } finally {
      setSaving(false);
    }
  }

  function openDeactivateDialog(row) {
    setDeactivateTarget(row);
    setDeactivateReason('');
    setDeactivateError(null);
  }

  async function handleConfirmDeactivate(e) {
    if (e) e.preventDefault();
    setDeactivateError(null);
    const reason = deactivateReason.trim();
    if (reason.length < 5) {
      setDeactivateError('Enter a reason (at least 5 characters).');
      return;
    }
    setSaving(true);
    setErrMsg(null);
    try {
      await deactivateCollegeOffice(deactivateTarget.officeId, reason);
      setDeactivateTarget(null);
      setDeactivateReason('');
      setFeedback('Office deactivated.');
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
      await refetch();
    } catch (err) {
      setDeactivateError(err?.message || 'Unable to deactivate office.');
    } finally {
      setSaving(false);
    }
  }

  async function handleProposeOfficeDeactivation(e) {
    if (e) e.preventDefault();
    setProposeError(null);
    const reason = proposeReason.trim();
    if (reason.length < 10) {
      setProposeError('Enter a clear reason (at least 10 characters).');
      return;
    }
    setSaving(true);
    setErrMsg(null);
    try {
      await createCollegeProposal({
        proposalType: 'OFFICE_DEACTIVATION',
        targetOfficeId: proposeOffice.officeId,
        reason,
      });
      setProposeOffice(null);
      setProposeReason('');
      setFeedback('Office deactivation proposal sent to the System Administrator.');
    } catch (err) {
      setProposeError(err?.message || 'Unable to submit proposal.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReactivate(officeId) {
    setErrMsg(null);
    setFeedback(null);
    try {
      await reactivateCollegeOffice(officeId);
      setFeedback('Office reactivated.');
      await refetch();
    } catch (err) {
      setErrMsg(err?.message || 'Unable to reactivate office.');
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Office title',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-ink">{r.title}</span>
            {r.isLockedByAdmin && (
              <StatusBadge
                tone="warning"
                label="Managed by System Admin"
                title="Created, locked, or deactivated by the System Administrator."
              />
            )}
          </div>
          {r.status === 'INACTIVE' && r.deactivatedReason && (
            <p className="mt-0.5 text-[11px] text-ink-subtle">Reason: {r.deactivatedReason}</p>
          )}
        </div>
      ),
    },
    {
      key: 'officeTypeCode',
      label: 'Type',
      render: (r) => <StatusBadge tone="info" label={r.officeTypeCode} />,
    },
    {
      key: 'departmentName',
      label: 'Department',
      render: (r) => <span className="text-ink-muted">{r.departmentName || 'College-wide'}</span>,
    },
    { key: 'officerCount', label: 'Officers' },
    { key: 'openTasks', label: 'Open tasks' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'} label={r.status} />
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) =>
        r.isLockedByAdmin ? (
          r.status === 'ACTIVE' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setProposeOffice(r);
                setProposeReason('');
                setProposeError(null);
              }}
            >
              Propose deactivation
            </Button>
          ) : (
            <span className="text-xs text-ink-subtle">Locked</span>
          )
        ) : (
          <div className="inline-flex flex-wrap justify-end gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => openEditDialog(r)}>
              Edit
            </Button>
            {r.status === 'ACTIVE' ? (
              Number(r.openTasks || 0) > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setProposeOffice(r);
                    setProposeReason('');
                    setProposeError(null);
                  }}
                >
                  Propose deactivation
                </Button>
              ) : (
                <Button
                  variant="danger-outline"
                  size="sm"
                  onClick={() => openDeactivateDialog(r)}
                >
                  Deactivate
                </Button>
              )
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleReactivate(r.officeId)}
              >
                Reactivate
              </Button>
            )}
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="College Offices"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College Offices' }]}
        subtitle="Create, edit, and deactivate clearing offices owned by your college."
        actions={
          <Button variant="primary" onClick={openCreateDialog}>
            Add college office
          </Button>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <section aria-label="College offices summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Active Offices"
              value={summary.active}
              hint={`${rows.length} configured total`}
              accent="cobalt"
              icon="Building2"
            />
            <KpiCard
              label="Assigned Officers"
              value={summary.officers}
              hint="Active clearing staff"
              accent="emerald"
              icon="Users"
            />
            <KpiCard
              label="Open Office Tasks"
              value={summary.openTasks}
              hint="Pending across your offices"
              accent={summary.openTasks > 0 ? 'amber' : 'sky'}
              icon="Inbox"
            />
          </>
        )}
      </section>

      <Card title="College offices directory">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.officeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search office, type, or department…"
          searchAriaLabel="Search college offices"
          searchKeys={['title', 'officeTypeCode', 'departmentName']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="title"
          pageSize={10}
          exportFilename="college-offices.csv"
          emptyTitle="No offices configured"
          emptyDescription="Add your first college office above."
        />
      </Card>

      <Dialog
        open={formOpen}
        title={editingOffice ? 'Edit college office' : 'Create college office'}
        onClose={closeFormDialog}
        footer={
          <>
            <Button variant="secondary" onClick={closeFormDialog}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleSaveOffice}>
              {editingOffice ? 'Save changes' : 'Create office'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveOffice} className="space-y-3">
          {formError && <InfoBanner tone="danger">{formError}</InfoBanner>}
          {!editingOffice && (
            <Select
              id="office-type"
              label="Office type"
              required
              value={officeTypeId}
              onChange={(e) => setOfficeTypeId(e.target.value)}
              options={[
                { value: '', label: 'Select office type…' },
                ...(officeTypes || []).map((ot) => ({
                  value: String(ot.officeTypeId),
                  label: ot.defaultTitle,
                })),
              ]}
            />
          )}
          <Select
            id="office-dept"
            label="Department (optional — for department offices)"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            options={[
              { value: '', label: 'College-wide' },
              ...(departments || []).map((d) => ({
                value: String(d.departmentId),
                label: d.name,
              })),
            ]}
          />
          <Field
            id="office-title"
            label="Display title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Information Science Department Office"
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deactivateTarget)}
        title="Deactivate college office"
        onClose={() => setDeactivateTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeactivateTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={handleConfirmDeactivate}>
              Confirm deactivate
            </Button>
          </>
        }
      >
        <form onSubmit={handleConfirmDeactivate} className="space-y-3">
          {deactivateError && <InfoBanner tone="danger">{deactivateError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Deactivating <strong className="text-ink">{deactivateTarget?.title}</strong> prevents new
            tasks from routing to it. Historical records stay preserved.
          </p>
          <Textarea
            id="deactivate-office-reason"
            label="Reason for deactivation"
            required
            rows={3}
            value={deactivateReason}
            onChange={(e) => setDeactivateReason(e.target.value)}
            placeholder="Explain why this office is being deactivated…"
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(proposeOffice)}
        title="Propose office deactivation"
        onClose={() => setProposeOffice(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setProposeOffice(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleProposeOfficeDeactivation}>
              Submit proposal
            </Button>
          </>
        }
      >
        <form onSubmit={handleProposeOfficeDeactivation} className="space-y-3">
          {proposeError && <InfoBanner tone="danger">{proposeError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Request that the System Administrator deactivate{' '}
            <strong className="text-ink">{proposeOffice?.title}</strong>. The office remains active
            until approved.
          </p>
          <Textarea
            id="propose-office-deact-reason"
            label="Reason"
            required
            rows={3}
            value={proposeReason}
            onChange={(e) => setProposeReason(e.target.value)}
            placeholder="Explain why this office should be deactivated (at least 10 characters)…"
          />
        </form>
      </Dialog>
    </div>
  );
}
