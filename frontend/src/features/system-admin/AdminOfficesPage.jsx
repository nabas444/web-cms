import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  assignOfficerToAdminOffice,
  createAdminOffice,
  deactivateAdminOffice,
  getAdminOfficeLookups,
  listAdminOffices,
  reactivateAdminOffice,
  removeAdminOfficerAssignment,
  updateAdminOffice,
} from '../../api/endpoints/admin.js';
import {
  Avatar,
  Button,
  Card,
  Checkbox,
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

export function AdminOfficesPage() {
  const qc = useQueryClient();
  const [collegeFilter, setCollegeFilter] = useState('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editingOffice, setEditingOffice] = useState(null);
  const [scopeType, setScopeType] = useState('COLLEGE');
  const [collegeId, setCollegeId] = useState('');
  const [officeTypeId, setOfficeTypeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [title, setTitle] = useState('');
  const [isLockedByAdmin, setIsLockedByAdmin] = useState(true);
  const [formError, setFormError] = useState(null);

  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [deactivateError, setDeactivateError] = useState(null);

  const [assignOffice, setAssignOffice] = useState(null);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignValidUntil, setAssignValidUntil] = useState('');
  const [assignError, setAssignError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const { data: offices, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-offices', collegeFilter],
    queryFn: () => listAdminOffices({ collegeId: collegeFilter === 'ALL' ? undefined : collegeFilter }),
  });
  const { data: lookups } = useQuery({
    queryKey: ['admin-office-lookups'],
    queryFn: getAdminOfficeLookups,
  });

  const rows = useMemo(() => offices || [], [offices]);
  const summary = useMemo(() => {
    const active = rows.filter((o) => o.status === 'ACTIVE').length;
    const locked = rows.filter((o) => o.isLockedByAdmin).length;
    const assigned = rows.reduce((s, o) => s + Number(o.officerCount || 0), 0);
    const openTasks = rows.reduce((s, o) => s + Number(o.openTasks || 0), 0);
    return { active, locked, assigned, openTasks };
  }, [rows]);

  const filteredDepts = useMemo(() => {
    const cid = editingOffice ? editingOffice.collegeId : Number(collegeId);
    if (!cid) return [];
    return (lookups?.departments || []).filter((d) => d.collegeId === cid);
  }, [lookups, collegeId, editingOffice]);

  const eligibleForAssignOffice = useMemo(() => {
    if (!assignOffice) return [];
    const list = lookups?.eligibleOfficers || [];
    if (assignOffice.scopeType === 'CROSS_COLLEGE' || !assignOffice.collegeId) {
      return list;
    }
    return list.filter((u) => !u.collegeId || u.collegeId === assignOffice.collegeId);
  }, [lookups, assignOffice]);

  function openCreateDialog() {
    setEditingOffice(null);
    setScopeType(collegeFilter === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'COLLEGE');
    setCollegeId(collegeFilter !== 'ALL' && collegeFilter !== 'CROSS_COLLEGE' ? collegeFilter : '');
    setOfficeTypeId('');
    setDepartmentId('');
    setTitle('');
    setIsLockedByAdmin(true);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditDialog(row) {
    setEditingOffice(row);
    setCollegeId(row.collegeId ? String(row.collegeId) : '');
    setOfficeTypeId(String(row.officeTypeId || ''));
    setDepartmentId(row.departmentId ? String(row.departmentId) : '');
    setTitle(row.title || '');
    setIsLockedByAdmin(Boolean(row.isLockedByAdmin));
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
    if (!editingOffice && scopeType === 'COLLEGE' && !collegeId) {
      setFormError('Select a college.');
      return;
    }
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
        await updateAdminOffice(editingOffice.officeId, {
          title: trimmed,
          ...(editingOffice.scopeType === 'COLLEGE'
            ? { departmentId: departmentId ? Number(departmentId) : null }
            : {}),
          isLockedByAdmin,
        });
        setFeedback('Office updated.');
      } else {
        await createAdminOffice({
          scopeType,
          collegeId: scopeType === 'COLLEGE' ? Number(collegeId) : null,
          officeTypeId: Number(officeTypeId),
          departmentId: scopeType === 'COLLEGE' && departmentId ? Number(departmentId) : null,
          title: trimmed,
          isLockedByAdmin: scopeType === 'CROSS_COLLEGE' ? true : isLockedByAdmin,
        });
        setFeedback('Office created.');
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
      await deactivateAdminOffice(deactivateTarget.officeId, reason);
      setDeactivateTarget(null);
      setDeactivateReason('');
      setFeedback('Office deactivated and locked.');
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
      await refetch();
    } catch (err) {
      setDeactivateError(err?.message || 'Unable to deactivate office.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReactivate(officeId) {
    setErrMsg(null);
    setFeedback(null);
    try {
      await reactivateAdminOffice(officeId);
      setFeedback('Office reactivated.');
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
      await refetch();
    } catch (err) {
      setErrMsg(err?.message || 'Unable to reactivate office.');
    }
  }

  async function handleAssignOfficer(e) {
    if (e) e.preventDefault();
    setAssignError(null);
    if (!assignUserId) {
      setAssignError('Select an existing officer account.');
      return;
    }
    setSaving(true);
    try {
      await assignOfficerToAdminOffice(assignOffice.officeId, {
        userId: Number(assignUserId),
        validUntil: assignValidUntil || null,
      });
      setAssignUserId('');
      setAssignValidUntil('');
      setFeedback('Officer assigned to office.');
      const res = await refetch();
      const updated = (res.data || []).find((o) => o.officeId === assignOffice.officeId);
      if (updated) setAssignOffice(updated);
    } catch (err) {
      setAssignError(err?.message || 'Unable to assign officer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAssignment(assignmentId) {
    setAssignError(null);
    setSaving(true);
    try {
      await removeAdminOfficerAssignment(assignmentId);
      setFeedback('Officer assignment removed.');
      const res = await refetch();
      const updated = (res.data || []).find((o) => o.officeId === assignOffice.officeId);
      if (updated) setAssignOffice(updated);
    } catch (err) {
      setAssignError(err?.message || 'Unable to remove officer assignment.');
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Office',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-ink">{r.title}</span>
            {r.isLockedByAdmin && (
              <StatusBadge
                tone="warning"
                label="Locked"
                title="Locked by System Admin — College Admins cannot edit or deactivate."
              />
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-ink-subtle">
            {r.scopeType === 'CROSS_COLLEGE'
              ? 'Cross-college'
              : `${r.collegeCode || 'College'}${r.departmentName ? ` · ${r.departmentName}` : ' · College-wide'}`}
          </p>
        </div>
      ),
    },
    {
      key: 'officeTypeCode',
      label: 'Type',
      render: (r) => <StatusBadge tone="info" label={r.officeTypeCode} />,
    },
    {
      key: 'officerCount',
      label: 'Officers',
      render: (r) => (
        <span className="text-xs font-medium text-ink-muted tabular-nums">
          {r.officerCount} assigned
        </span>
      ),
    },
    {
      key: 'openTasks',
      label: 'Open tasks',
      render: (r) => (
        <span className="text-xs font-medium text-ink-muted tabular-nums">{r.openTasks}</span>
      ),
    },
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
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setAssignOffice(r);
              setAssignUserId('');
              setAssignValidUntil('');
              setAssignError(null);
            }}
          >
            Officers
          </Button>
          <Button variant="secondary" size="sm" onClick={() => openEditDialog(r)}>
            Edit
          </Button>
          {r.status === 'ACTIVE' ? (
            <Button
              variant="danger-outline"
              size="sm"
              onClick={() => {
                setDeactivateTarget(r);
                setDeactivateReason('');
                setDeactivateError(null);
              }}
            >
              Deactivate
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => handleReactivate(r.officeId)}>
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
        title="Offices Management"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Offices' }]}
        subtitle="Create, edit, lock, and deactivate clearing offices across all colleges and assign existing officers."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/users"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Create officer accounts
            </Link>
            <Button variant="primary" onClick={openCreateDialog}>
              Add office
            </Button>
          </div>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <section aria-label="Offices summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
              label="Active Offices"
              value={summary.active}
              hint={`${rows.length} configured`}
              accent="cobalt"
              icon="Building2"
            />
            <KpiCard
              label="Admin-Locked Offices"
              value={summary.locked}
              hint="Protected from college override"
              accent="amber"
              icon="Shield"
            />
            <KpiCard
              label="Assigned Officers"
              value={summary.assigned}
              hint="Active office assignments"
              accent="emerald"
              icon="Users"
            />
            <KpiCard
              label="Open Tasks"
              value={summary.openTasks}
              hint="Pending across listed offices"
              accent="sky"
              icon="Inbox"
            />
          </>
        )}
      </section>

      <Card
        title="All clearing offices"
        subtitle="Filter by college or status, lock offices against college edits, or manage assigned officers."
        actions={
          <div className="min-w-[200px]">
            <Select
              id="admin-offices-college-filter"
              aria-label="Filter by college"
              value={collegeFilter}
              onChange={(e) => setCollegeFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All colleges' },
                { value: 'CROSS_COLLEGE', label: 'Cross-college offices' },
                ...(lookups?.colleges || []).map((c) => ({
                  value: String(c.collegeId),
                  label: `${c.code} — ${c.name}`,
                })),
              ]}
            />
          </div>
        }
      >
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.officeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search office, college, or type…"
          searchAriaLabel="Search offices"
          searchKeys={['title', 'collegeCode', 'collegeName', 'officeTypeCode', 'departmentName']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="title"
          pageSize={10}
          exportFilename="aau-offices.csv"
          emptyTitle="No offices found"
          emptyDescription="Create an office or adjust your college filter."
        />
      </Card>

      <Dialog
        open={formOpen}
        title={editingOffice ? 'Edit office' : 'Create office'}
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
            <>
              <Select
                id="admin-office-scope"
                label="Office scope"
                required
                value={scopeType}
                onChange={(e) => {
                  setScopeType(e.target.value);
                  if (e.target.value === 'CROSS_COLLEGE') {
                    setCollegeId('');
                    setDepartmentId('');
                  }
                }}
                options={[
                  { value: 'COLLEGE', label: 'College office' },
                  { value: 'CROSS_COLLEGE', label: 'University-wide (Cross-college) office' },
                ]}
              />
              {scopeType === 'COLLEGE' && (
                <Select
                  id="admin-office-college"
                  label="College"
                  required
                  value={collegeId}
                  onChange={(e) => {
                    setCollegeId(e.target.value);
                    setDepartmentId('');
                  }}
                  options={[
                    { value: '', label: 'Select college…' },
                    ...(lookups?.colleges || []).map((c) => ({
                      value: String(c.collegeId),
                      label: `${c.code} — ${c.name}`,
                    })),
                  ]}
                />
              )}
              <Select
                id="admin-office-type"
                label="Office type"
                required
                value={officeTypeId}
                onChange={(e) => setOfficeTypeId(e.target.value)}
                options={[
                  { value: '', label: 'Select office type…' },
                  ...(lookups?.officeTypes || []).map((ot) => ({
                    value: String(ot.officeTypeId),
                    label: ot.defaultTitle,
                  })),
                ]}
              />
            </>
          )}
          {((!editingOffice && scopeType === 'COLLEGE') ||
            editingOffice?.scopeType === 'COLLEGE') && (
            <Select
              id="admin-office-dept"
              label="Department (optional)"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              options={[
                { value: '', label: 'College-wide' },
                ...filteredDepts.map((d) => ({
                  value: String(d.departmentId),
                  label: d.name,
                })),
              ]}
            />
          )}
          <Field
            id="admin-office-title"
            label="Display title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. CNCS Campus Police Office"
          />
          <Checkbox
            id="admin-office-locked"
            label="Lock against College Admin edits or deactivation"
            checked={isLockedByAdmin}
            onChange={(e) => setIsLockedByAdmin(e.target.checked)}
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deactivateTarget)}
        title="Deactivate office"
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
            Deactivating <strong className="text-ink">{deactivateTarget?.title}</strong> also locks
            it so a College Administrator cannot reactivate or override it.
          </p>
          <Textarea
            id="admin-deactivate-reason"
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
        open={Boolean(assignOffice)}
        title={assignOffice ? `Officers — ${assignOffice.title}` : 'Office officers'}
        onClose={() => setAssignOffice(null)}
        footer={
          <Button variant="secondary" onClick={() => setAssignOffice(null)}>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          {assignError && <InfoBanner tone="danger">{assignError}</InfoBanner>}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              Currently assigned ({assignOffice?.officers?.length || 0})
            </h3>
            {!assignOffice?.officers?.length ? (
              <p className="text-xs text-ink-muted">No active officers assigned to this office.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {assignOffice.officers.map((off) => (
                  <li
                    key={off.assignmentId}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={off.fullName} photoUrl={off.photoUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink">{off.fullName}</p>
                        <p className="truncate text-[11px] text-ink-subtle">{off.email}</p>
                      </div>
                    </div>
                    <Button
                      variant="danger-outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleRemoveAssignment(off.assignmentId)}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {assignOffice?.status === 'ACTIVE' && (
            <form onSubmit={handleAssignOfficer} className="space-y-3 border-t border-border pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                Assign existing officer
              </h3>
              <Select
                id="admin-assign-officer-user"
                label="Existing officer account"
                required
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                options={[
                  { value: '', label: 'Select an existing officer…' },
                  ...eligibleForAssignOffice.map((u) => ({
                    value: String(u.userId),
                    label: `${u.fullName} (${u.email})`,
                  })),
                ]}
              />
              <Field
                id="admin-assign-valid-until"
                label="Valid until (optional)"
                type="date"
                value={assignValidUntil}
                onChange={(e) => setAssignValidUntil(e.target.value)}
              />
              <div className="flex justify-end">
                <Button type="submit" variant="primary" size="sm" loading={saving}>
                  Assign to office
                </Button>
              </div>
            </form>
          )}
        </div>
      </Dialog>
    </div>
  );
}
