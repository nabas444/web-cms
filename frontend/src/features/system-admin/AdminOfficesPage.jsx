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
  const [officeTypeFilter, setOfficeTypeFilter] = useState('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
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
  const [officerSearch, setOfficerSearch] = useState('');
  const [officerAvailability, setOfficerAvailability] = useState('ALL');
  const [assignUserId, setAssignUserId] = useState('');
  const [assignMode, setAssignMode] = useState('ADD');
  const [assignReason, setAssignReason] = useState('');
  const [assignValidUntil, setAssignValidUntil] = useState('');
  const [assignError, setAssignError] = useState(null);

  const [removingAssignmentId, setRemovingAssignmentId] = useState(null);
  const [removeReplacementId, setRemoveReplacementId] = useState('');
  const [removeReason, setRemoveReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const { data: offices, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-offices', collegeFilter, officeTypeFilter, departmentFilter],
    queryFn: () =>
      listAdminOffices({
        collegeId: collegeFilter === 'ALL' ? undefined : collegeFilter,
        officeTypeId: officeTypeFilter === 'ALL' ? undefined : officeTypeFilter,
        departmentId: departmentFilter === 'ALL' ? undefined : departmentFilter,
      }),
  });
  const { data: lookups, refetch: refetchLookups } = useQuery({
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

  const filterBarDepts = useMemo(() => {
    if (collegeFilter === 'ALL' || collegeFilter === 'CROSS_COLLEGE') return [];
    return (lookups?.departments || []).filter((d) => String(d.collegeId) === String(collegeFilter));
  }, [lookups, collegeFilter]);

  const selectedOfficeType = useMemo(
    () =>
      (lookups?.officeTypes || []).find((ot) => String(ot.officeTypeId) === String(officeTypeId)) ||
      null,
    [lookups, officeTypeId]
  );
  const isLibraryOfficeType = selectedOfficeType?.typeCode === 'LIBRARY';

  const filteredDepts = useMemo(() => {
    const cid = scopeType === 'COLLEGE' ? Number(collegeId) : 0;
    if (!cid) return [];
    return (lookups?.departments || []).filter((d) => d.collegeId === cid);
  }, [lookups, collegeId, scopeType]);

  const currentAssignedIds = useMemo(
    () => new Set((assignOffice?.officers || []).map((o) => Number(o.userId))),
    [assignOffice]
  );

  const eligibleForAssignOffice = useMemo(() => {
    if (!assignOffice) return [];
    const q = officerSearch.trim().toLowerCase();
    return (lookups?.eligibleOfficers || [])
      .filter((u) => !currentAssignedIds.has(Number(u.userId)))
      .filter((u) => {
        const otherAssignments = u.activeAssignments || [];
        if (officerAvailability === 'UNASSIGNED') return otherAssignments.length === 0;
        if (officerAvailability === 'ASSIGNED_ELSEWHERE') return otherAssignments.length > 0;
        if (officerAvailability === 'THIS_COLLEGE') {
          if (assignOffice.scopeType === 'CROSS_COLLEGE' || !assignOffice.collegeId) return true;
          return !u.collegeId || Number(u.collegeId) === Number(assignOffice.collegeId);
        }
        return true;
      })
      .filter((u) => {
        if (!q) return true;
        const asgnText = (u.activeAssignments || [])
          .map((a) => `${a.collegeCode || ''} ${a.officeTitle || ''} ${a.roleTitle || ''}`)
          .join(' ')
          .toLowerCase();
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.collegeCode || '').toLowerCase().includes(q) ||
          asgnText.includes(q)
        );
      });
  }, [lookups, assignOffice, currentAssignedIds, officerSearch, officerAvailability]);

  const selectedOfficerToAssign = useMemo(
    () =>
      (lookups?.eligibleOfficers || []).find((u) => String(u.userId) === String(assignUserId)) ||
      null,
    [lookups, assignUserId]
  );

  const selectedOfficerOtherAssignments = useMemo(
    () =>
      (selectedOfficerToAssign?.activeAssignments || []).filter(
        (a) => Number(a.officeId) !== Number(assignOffice?.officeId)
      ),
    [selectedOfficerToAssign, assignOffice]
  );

  const hasCrossCollegeConflict = useMemo(() => {
    if (!assignOffice || assignOffice.scopeType === 'CROSS_COLLEGE' || !assignOffice.collegeId) {
      return false;
    }
    return selectedOfficerOtherAssignments.some(
      (a) => a.collegeId && Number(a.collegeId) !== Number(assignOffice.collegeId)
    );
  }, [assignOffice, selectedOfficerOtherAssignments]);

  const hasAdminRegistrarConflict = useMemo(() => {
    if (!selectedOfficerToAssign || !assignOffice) return false;
    return selectedOfficerToAssign.isCollegeAdmin && assignOffice.officeTypeCode === 'REGISTRAR';
  }, [selectedOfficerToAssign, assignOffice]);

  function openCreateDialog() {
    setEditingOffice(null);
    setScopeType(collegeFilter === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'COLLEGE');
    setCollegeId(collegeFilter !== 'ALL' && collegeFilter !== 'CROSS_COLLEGE' ? collegeFilter : '');
    setOfficeTypeId(officeTypeFilter !== 'ALL' ? officeTypeFilter : '');
    setDepartmentId(
      departmentFilter !== 'ALL' && departmentFilter !== 'COLLEGE_WIDE' ? departmentFilter : ''
    );
    setTitle('');
    setIsLockedByAdmin(true);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditDialog(row) {
    setEditingOffice(row);
    setScopeType(row.scopeType || 'COLLEGE');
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
    if (scopeType === 'COLLEGE' && !collegeId) {
      setFormError('Select a college.');
      return;
    }
    if (!officeTypeId) {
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
        const hasOpenTasks = Number(editingOffice.openTasks || 0) > 0;
        await updateAdminOffice(editingOffice.officeId, {
          ...(hasOpenTasks
            ? {}
            : {
                scopeType,
                collegeId: scopeType === 'COLLEGE' ? Number(collegeId) : null,
                officeTypeId: Number(officeTypeId),
              }),
          title: trimmed,
          departmentId:
            scopeType === 'COLLEGE' && departmentId ? Number(departmentId) : null,
          isLockedByAdmin: scopeType === 'CROSS_COLLEGE' ? true : isLockedByAdmin,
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
    const effectiveMode =
      selectedOfficerOtherAssignments.length > 0 && hasCrossCollegeConflict
        ? 'TRANSFER'
        : selectedOfficerOtherAssignments.length > 0
          ? assignMode
          : 'ADD';
    setSaving(true);
    try {
      await assignOfficerToAdminOffice(assignOffice.officeId, {
        userId: Number(assignUserId),
        validUntil: assignValidUntil || null,
        assignmentMode: effectiveMode,
        reason: assignReason.trim() || null,
      });
      setAssignUserId('');
      setAssignMode('ADD');
      setAssignReason('');
      setAssignValidUntil('');
      setFeedback(
        effectiveMode === 'TRANSFER'
          ? 'Officer transferred to this office.'
          : 'Officer assigned to office.'
      );
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      const [res] = await Promise.all([refetch(), refetchLookups()]);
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
      await removeAdminOfficerAssignment(assignmentId, {
        reason: removeReason.trim() || null,
        replacementUserId: removeReplacementId ? Number(removeReplacementId) : null,
      });
      setRemovingAssignmentId(null);
      setRemoveReplacementId('');
      setRemoveReason('');
      setFeedback('Officer assignment removed.');
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      const [res] = await Promise.all([refetch(), refetchLookups()]);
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
              setOfficerSearch('');
              setOfficerAvailability('ALL');
              setAssignUserId('');
              setAssignMode('ADD');
              setAssignReason('');
              setAssignValidUntil('');
              setAssignError(null);
              setRemovingAssignmentId(null);
              setRemoveReplacementId('');
              setRemoveReason('');
              refetchLookups();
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
        subtitle="Filter live database offices by college, office type, or department, edit settings, or manage officers."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[180px]">
              <Select
                id="admin-offices-college-filter"
                aria-label="Filter by college"
                value={collegeFilter}
                onChange={(e) => {
                  setCollegeFilter(e.target.value);
                  setDepartmentFilter('ALL');
                }}
                options={[
                  { value: 'ALL', label: 'All colleges & scopes' },
                  { value: 'CROSS_COLLEGE', label: 'University-wide (Cross-college)' },
                  ...(lookups?.colleges || []).map((c) => ({
                    value: String(c.collegeId),
                    label: `${c.code} — ${c.name}`,
                  })),
                ]}
              />
            </div>
            <div className="min-w-[170px]">
              <Select
                id="admin-offices-type-filter"
                aria-label="Filter by office type"
                value={officeTypeFilter}
                onChange={(e) => setOfficeTypeFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All office types' },
                  ...(lookups?.officeTypes || []).map((ot) => ({
                    value: String(ot.officeTypeId),
                    label: ot.defaultTitle,
                  })),
                ]}
              />
            </div>
            {collegeFilter !== 'ALL' && collegeFilter !== 'CROSS_COLLEGE' && (
              <div className="min-w-[180px]">
                <Select
                  id="admin-offices-dept-filter"
                  aria-label="Filter by department"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  options={[
                    { value: 'ALL', label: 'All departments' },
                    { value: 'COLLEGE_WIDE', label: 'College-wide only' },
                    ...filterBarDepts.map((d) => ({
                      value: String(d.departmentId),
                      label: d.name,
                    })),
                  ]}
                />
              </div>
            )}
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
          {editingOffice && Number(editingOffice.openTasks || 0) > 0 && (
            <InfoBanner tone="info">
              This office has {editingOffice.openTasks} open clearance task
              {Number(editingOffice.openTasks) === 1 ? '' : 's'}. Scope, college, and office type
              cannot be changed until those tasks complete.
            </InfoBanner>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              id="admin-office-scope"
              label={isLibraryOfficeType ? 'Library kind' : 'Office scope'}
              required
              disabled={Boolean(editingOffice && Number(editingOffice.openTasks || 0) > 0)}
              value={scopeType}
              onChange={(e) => {
                setScopeType(e.target.value);
                if (e.target.value === 'CROSS_COLLEGE') {
                  setCollegeId('');
                  setDepartmentId('');
                  setIsLockedByAdmin(true);
                  if (isLibraryOfficeType && !editingOffice && !title.trim()) {
                    setTitle('Library Chief of Circulation (Kennedy Library)');
                  }
                }
              }}
              options={
                isLibraryOfficeType
                  ? [
                      { value: 'COLLEGE', label: 'College-level Library (own college only)' },
                      {
                        value: 'CROSS_COLLEGE',
                        label: 'Cross-college / University-wide Library (Kennedy · Library Chief of Circulation)',
                      },
                    ]
                  : [
                      { value: 'COLLEGE', label: 'College office' },
                      { value: 'CROSS_COLLEGE', label: 'University-wide (Cross-college)' },
                    ]
              }
            />
            <Select
              id="admin-office-type"
              label="Office type"
              required
              disabled={Boolean(editingOffice && Number(editingOffice.openTasks || 0) > 0)}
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
          </div>
          {isLibraryOfficeType && (
            <InfoBanner tone="info">
              {scopeType === 'CROSS_COLLEGE'
                ? 'Cross-college Library (located at 6 Kilo) serves students from all colleges for Lost Student ID and Graduate clearance, and 6 Kilo colleges for Undergraduate and Evening clearance.'
                : 'College-level Library serves only students in the selected college for Undergraduate and Evening clearance. Lost Student ID and Graduate requests always route to the cross-college Library Chief of Circulation.'}
            </InfoBanner>
          )}
          {scopeType === 'COLLEGE' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                id="admin-office-college"
                label="College / Unit"
                required
                disabled={Boolean(editingOffice && Number(editingOffice.openTasks || 0) > 0)}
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
              <Select
                id="admin-office-dept"
                label="Department (optional)"
                disabled={!collegeId}
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                options={[
                  { value: '', label: collegeId ? 'College-wide' : 'Select college first…' },
                  ...filteredDepts.map((d) => ({
                    value: String(d.departmentId),
                    label: d.name,
                  })),
                ]}
              />
            </div>
          )}
          <Field
            id="admin-office-title"
            label="Display title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              isLibraryOfficeType && scopeType === 'CROSS_COLLEGE'
                ? 'e.g. Library Chief of Circulation (Kennedy Library)'
                : isLibraryOfficeType
                  ? 'e.g. CNCS College Library'
                  : 'e.g. CNCS Dean of Students Office'
            }
          />
          <Checkbox
            id="admin-office-locked"
            label="Lock against College Admin edits or deactivation"
            disabled={scopeType === 'CROSS_COLLEGE'}
            checked={scopeType === 'CROSS_COLLEGE' ? true : isLockedByAdmin}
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
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setAssignOffice(null)}>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          {assignError && <InfoBanner tone="danger">{assignError}</InfoBanner>}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                Currently assigned ({assignOffice?.officers?.length || 0})
              </h3>
              {assignOffice && (
                <span className="text-xs text-ink-muted">
                  {assignOffice.scopeType === 'CROSS_COLLEGE'
                    ? 'University-wide'
                    : assignOffice.collegeCode || 'College'}{' '}
                  · {assignOffice.officeTypeCode}
                  {Number(assignOffice.openTasks || 0) > 0
                    ? ` · ${assignOffice.openTasks} open tasks`
                    : ''}
                </span>
              )}
            </div>
            {!assignOffice?.officers?.length ? (
              <p className="text-xs text-ink-muted">No active officers assigned to this office.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {assignOffice.officers.map((off) => {
                  const isRemoving = removingAssignmentId === off.assignmentId;
                  return (
                    <li key={off.assignmentId} className="space-y-2.5 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={off.fullName} photoUrl={off.photoUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-ink">{off.fullName}</p>
                            <p className="truncate text-[11px] text-ink-subtle">
                              {off.email}
                              {off.validUntil ? ` · Until ${off.validUntil}` : ''}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant={isRemoving ? 'secondary' : 'danger-outline'}
                          size="sm"
                          disabled={saving}
                          onClick={() => {
                            if (isRemoving) {
                              setRemovingAssignmentId(null);
                            } else {
                              setRemovingAssignmentId(off.assignmentId);
                              setRemoveReplacementId('');
                              setRemoveReason('');
                              setAssignError(null);
                            }
                          }}
                        >
                          {isRemoving ? 'Cancel' : 'Remove'}
                        </Button>
                      </div>
                      {isRemoving && (
                        <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle p-3">
                          {Number(assignOffice.openTasks || 0) > 0 &&
                            assignOffice.officers.length === 1 && (
                              <Select
                                id={`remove-rep-${off.assignmentId}`}
                                label="Replacement officer (required — sole officer with open tasks)"
                                value={removeReplacementId}
                                onChange={(e) => setRemoveReplacementId(e.target.value)}
                                options={[
                                  { value: '', label: 'Select replacement officer…' },
                                  ...(lookups?.eligibleOfficers || [])
                                    .filter((u) => Number(u.userId) !== Number(off.userId))
                                    .map((u) => ({
                                      value: String(u.userId),
                                      label: `${u.fullName} (${u.email})`,
                                    })),
                                ]}
                              />
                            )}
                          <Field
                            id={`remove-reason-${off.assignmentId}`}
                            label="Reason (optional)"
                            value={removeReason}
                            onChange={(e) => setRemoveReason(e.target.value)}
                            placeholder="Optional note for audit log…"
                          />
                          <div className="flex justify-end">
                            <Button
                              variant="danger"
                              size="sm"
                              loading={saving}
                              onClick={() => handleRemoveAssignment(off.assignmentId)}
                            >
                              Confirm remove
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {assignOffice?.status === 'ACTIVE' && (
            <form onSubmit={handleAssignOfficer} className="space-y-3 border-t border-border pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                Assign or transfer existing officer
              </h3>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  id="admin-assign-officer-search"
                  label="Search officers"
                  value={officerSearch}
                  onChange={(e) => setOfficerSearch(e.target.value)}
                  placeholder="Name, email, college, or office…"
                />
                <Select
                  id="admin-assign-officer-filter"
                  label="Filter officers"
                  value={officerAvailability}
                  onChange={(e) => {
                    setOfficerAvailability(e.target.value);
                    setAssignUserId('');
                  }}
                  options={[
                    { value: 'ALL', label: 'All eligible officers' },
                    { value: 'THIS_COLLEGE', label: 'Same college or unassigned' },
                    { value: 'UNASSIGNED', label: 'Unassigned only' },
                    { value: 'ASSIGNED_ELSEWHERE', label: 'Assigned to another office' },
                  ]}
                />
              </div>

              <Select
                id="admin-assign-officer-user"
                label={`Existing officer account (${eligibleForAssignOffice.length} matching)`}
                required
                value={assignUserId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setAssignUserId(nextId);
                  setAssignError(null);
                  const picked = (lookups?.eligibleOfficers || []).find(
                    (u) => String(u.userId) === String(nextId)
                  );
                  const others = (picked?.activeAssignments || []).filter(
                    (a) => Number(a.officeId) !== Number(assignOffice?.officeId)
                  );
                  const crossConflict =
                    assignOffice?.scopeType === 'COLLEGE' &&
                    assignOffice?.collegeId &&
                    others.some(
                      (a) => a.collegeId && Number(a.collegeId) !== Number(assignOffice.collegeId)
                    );
                  setAssignMode(crossConflict ? 'TRANSFER' : others.length > 0 ? 'TRANSFER' : 'ADD');
                }}
                options={[
                  {
                    value: '',
                    label:
                      eligibleForAssignOffice.length === 0
                        ? 'No matching officers found'
                        : 'Select an existing officer…',
                  },
                  ...eligibleForAssignOffice.map((u) => {
                    const currentTag =
                      (u.activeAssignments || []).length > 0
                        ? `Currently: ${u.activeAssignments
                            .map((a) =>
                              a.collegeCode ? `${a.collegeCode} · ${a.officeTitle}` : a.officeTitle
                            )
                            .join(', ')}`
                        : u.isCollegeAdmin
                          ? `College Admin (${u.collegeCode || 'College'})`
                          : 'Unassigned';
                    return {
                      value: String(u.userId),
                      label: `${u.fullName} (${u.email}) — ${currentTag}`,
                    };
                  }),
                ]}
              />

              {hasAdminRegistrarConflict && (
                <InfoBanner tone="danger">
                  This user is an active College Administrator and cannot be combined with a
                  Registrar Officer assignment.
                </InfoBanner>
              )}

              {selectedOfficerOtherAssignments.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle p-3">
                  <p className="text-xs font-semibold text-ink">
                    Already assigned to {selectedOfficerOtherAssignments.length} other office
                    {selectedOfficerOtherAssignments.length === 1 ? '' : 's'}:
                  </p>
                  <ul className="space-y-1 text-xs text-ink-muted">
                    {selectedOfficerOtherAssignments.map((a) => (
                      <li key={a.assignmentId} className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone="info" label={a.collegeCode || 'University-wide'} />
                        <span className="font-medium text-ink">{a.officeTitle}</span>
                        <span>({a.roleTitle})</span>
                      </li>
                    ))}
                  </ul>
                  <Select
                    id="admin-assign-mode"
                    label="How should this assignment be handled?"
                    value={hasCrossCollegeConflict ? 'TRANSFER' : assignMode}
                    onChange={(e) => setAssignMode(e.target.value)}
                    options={[
                      {
                        value: 'TRANSFER',
                        label: 'Transfer from current office(s) to this office (recommended)',
                      },
                      ...(!hasCrossCollegeConflict
                        ? [
                            {
                              value: 'ADD',
                              label: 'Keep current office(s) and add this office as an additional assignment',
                            },
                          ]
                        : []),
                    ]}
                  />
                  {hasCrossCollegeConflict && (
                    <p className="text-[11px] text-ink-subtle">
                      Cross-college dual assignment is not allowed — transferring will unassign
                      their other college office atomically and release any claimed open tasks to
                      that office pool.
                    </p>
                  )}
                  <Field
                    id="admin-assign-reason"
                    label="Transfer / assignment note (optional)"
                    value={assignReason}
                    onChange={(e) => setAssignReason(e.target.value)}
                    placeholder="Optional note recorded in the audit log…"
                  />
                </div>
              )}

              <Field
                id="admin-assign-valid-until"
                label="Valid until (optional)"
                type="date"
                value={assignValidUntil}
                onChange={(e) => setAssignValidUntil(e.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={hasAdminRegistrarConflict}
                  loading={saving}
                >
                  {selectedOfficerOtherAssignments.length > 0 &&
                  (hasCrossCollegeConflict || assignMode === 'TRANSFER')
                    ? 'Transfer to office'
                    : 'Assign to office'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Dialog>
    </div>
  );
}
