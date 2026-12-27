import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  assignExistingCollegeOfficer,
  createCollegeProposal,
  listCollegeOffices,
  listCollegeStaff,
  listEligibleCollegeOfficers,
  moveCollegeOfficerAssignment,
  removeCollegeOfficerAssignment,
} from '../../api/endpoints/college.js';
import {
  Avatar,
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  InfoBanner,
  InfoIcon,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';

export function CollegeStaffPage() {
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [assignOfficeTypeFilter, setAssignOfficeTypeFilter] = useState('');
  const [assignDeptFilter, setAssignDeptFilter] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [assignError, setAssignError] = useState(null);

  const [removeTarget, setRemoveTarget] = useState(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeReplacementId, setRemoveReplacementId] = useState('');
  const [removeError, setRemoveError] = useState(null);

  const [moveTarget, setMoveTarget] = useState(null);
  const [moveOfficeId, setMoveOfficeId] = useState('');
  const [moveReplacementId, setMoveReplacementId] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [moveError, setMoveError] = useState(null);

  const [proposeTarget, setProposeTarget] = useState(null);
  const [proposeReason, setProposeReason] = useState('');
  const [proposeError, setProposeError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const { data: staff, isLoading, error, refetch } = useQuery({
    queryKey: ['college-staff'],
    queryFn: listCollegeStaff,
  });
  const { data: offices } = useQuery({
    queryKey: ['college-offices'],
    queryFn: listCollegeOffices,
    enabled: assignOpen || Boolean(moveTarget),
  });
  const { data: eligibleOfficers } = useQuery({
    queryKey: ['college-eligible-officers'],
    queryFn: listEligibleCollegeOfficers,
    enabled: assignOpen || Boolean(removeTarget) || Boolean(moveTarget),
  });

  const activeOffices = useMemo(
    () => (offices || []).filter((o) => o.status === 'ACTIVE'),
    [offices]
  );

  const collegeOfficeTypeOptions = useMemo(() => {
    const seen = new Map();
    for (const o of activeOffices) {
      const key = String(o.officeTypeId || o.officeTypeCode);
      if (key && !seen.has(key)) {
        seen.set(key, { value: key, label: o.officeTypeCode });
      }
    }
    return [...seen.values()];
  }, [activeOffices]);

  const collegeDepartmentOptions = useMemo(() => {
    const seen = new Map();
    for (const o of activeOffices) {
      if (o.departmentId && o.departmentName && !seen.has(String(o.departmentId))) {
        seen.set(String(o.departmentId), {
          value: String(o.departmentId),
          label: o.departmentName,
        });
      }
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [activeOffices]);

  const filteredAssignOffices = useMemo(() => {
    return activeOffices.filter((o) => {
      if (
        assignOfficeTypeFilter &&
        String(o.officeTypeId || o.officeTypeCode) !== assignOfficeTypeFilter
      ) {
        return false;
      }
      if (assignDeptFilter === '__COLLEGE_WIDE__' && o.departmentId) return false;
      if (
        assignDeptFilter &&
        assignDeptFilter !== '__COLLEGE_WIDE__' &&
        String(o.departmentId) !== assignDeptFilter
      ) {
        return false;
      }
      return true;
    });
  }, [activeOffices, assignOfficeTypeFilter, assignDeptFilter]);

  function openAssignDialog() {
    setSelectedUserId('');
    setAssignOfficeTypeFilter('');
    setAssignDeptFilter('');
    setOfficeId('');
    setValidUntil('');
    setAssignError(null);
    setAssignOpen(true);
  }

  async function handleAssign(e) {
    if (e) e.preventDefault();
    setAssignError(null);
    if (!selectedUserId) {
      setAssignError('Select an existing college officer.');
      return;
    }
    if (!officeId) {
      setAssignError('Select an active office.');
      return;
    }

    setSaving(true);
    setErrMsg(null);
    try {
      await assignExistingCollegeOfficer({
        userId: Number(selectedUserId),
        officeId: Number(officeId),
        validUntil: validUntil || null,
      });
      setAssignOpen(false);
      setFeedback('Officer assigned to office.');
      await refetch();
    } catch (err) {
      setAssignError(err?.message || 'Unable to assign officer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmRemove(e) {
    if (e) e.preventDefault();
    setRemoveError(null);
    setSaving(true);
    setErrMsg(null);
    try {
      await removeCollegeOfficerAssignment(removeTarget.assignmentId, {
        reason: removeReason.trim() || null,
        replacementUserId: removeReplacementId ? Number(removeReplacementId) : null,
      });
      setRemoveTarget(null);
      setRemoveReason('');
      setRemoveReplacementId('');
      setFeedback('Officer assignment removed.');
      await refetch();
    } catch (err) {
      setRemoveError(err?.message || 'Unable to remove officer assignment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmMove(e) {
    if (e) e.preventDefault();
    setMoveError(null);
    if (!moveOfficeId) {
      setMoveError('Select a target office of the same type.');
      return;
    }
    setSaving(true);
    setErrMsg(null);
    try {
      await moveCollegeOfficerAssignment(moveTarget.assignmentId, {
        targetOfficeId: Number(moveOfficeId),
        replacementUserId: moveReplacementId ? Number(moveReplacementId) : null,
        reason: moveReason.trim() || null,
      });
      setMoveTarget(null);
      setMoveOfficeId('');
      setMoveReplacementId('');
      setMoveReason('');
      setFeedback('Officer moved to the selected office.');
      await refetch();
    } catch (err) {
      setMoveError(err?.message || 'Unable to move officer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleProposeDeactivation(e) {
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
        proposalType: 'USER_DEACTIVATION',
        targetUserId: proposeTarget.userId,
        reason,
      });
      setProposeTarget(null);
      setProposeReason('');
      setFeedback('Account deactivation proposal sent to the System Administrator.');
    } catch (err) {
      setProposeError(err?.message || 'Unable to submit proposal.');
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'fullName',
      label: 'Officer',
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={r.fullName} photoUrl={r.photoUrl} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.fullName}</p>
            <p className="truncate text-xs text-ink-subtle">{r.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'officeTitle', label: 'Office' },
    {
      key: 'roleTitle',
      label: 'Role',
      render: (r) => <span className="text-ink-muted">{r.roleTitle}</span>,
    },
    {
      key: 'validUntil',
      label: 'Valid until',
      render: (r) => (
        <span className="text-xs text-ink-muted tabular-nums">{r.validUntil || 'No expiry'}</span>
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
      render: (r) =>
        r.status === 'ACTIVE' ? (
          <div className="inline-flex flex-wrap justify-end gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMoveTarget(r);
                setMoveOfficeId('');
                setMoveReplacementId('');
                setMoveReason('');
                setMoveError(null);
              }}
            >
              Move
            </Button>
            <Button
              variant="danger-outline"
              size="sm"
              onClick={() => {
                setRemoveTarget(r);
                setRemoveReason('');
                setRemoveReplacementId('');
                setRemoveError(null);
              }}
            >
              Remove
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setProposeTarget(r);
                setProposeReason('');
                setProposeError(null);
              }}
            >
              Propose deactivation
            </Button>
          </div>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-1.5">
            Staff &amp; Assignments
            <InfoIcon
              label="About officer accounts"
              text="Officer accounts are created by the System Administrator and assigned to offices here."
            />
          </span>
        }
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Staff & Assignments' }]}
        actions={
          <Button variant="primary" onClick={openAssignDialog}>
            Assign officer
          </Button>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <Card title="College office assignments">
        <DataTable
          columns={columns}
          rows={staff || []}
          rowKey={(r) => r.assignmentId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search officer, email, or office…"
          searchAriaLabel="Search college staff"
          searchKeys={['fullName', 'email', 'officeTitle', 'roleTitle']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="fullName"
          pageSize={10}
          exportFilename="college-staff.csv"
          emptyTitle="No staff assigned"
          emptyDescription="Assign an existing college officer above."
        />
      </Card>

      <Dialog
        open={assignOpen}
        title="Assign existing officer"
        onClose={() => setAssignOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleAssign}>
              Assign officer
            </Button>
          </>
        }
      >
        <form onSubmit={handleAssign} className="space-y-3">
          {assignError && <InfoBanner tone="danger">{assignError}</InfoBanner>}
          <Select
            id="staff-existing-officer"
            label="Existing officer (your college)"
            required
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            options={[
              { value: '', label: 'Select an existing officer…' },
              ...(eligibleOfficers || []).map((u) => ({
                value: String(u.userId),
                label: `${u.fullName} (${u.email})`,
              })),
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              id="staff-office-type-filter"
              label="Filter by office type"
              value={assignOfficeTypeFilter}
              onChange={(e) => {
                setAssignOfficeTypeFilter(e.target.value);
                setOfficeId('');
              }}
              options={[
                { value: '', label: 'All office types' },
                ...collegeOfficeTypeOptions,
              ]}
            />
            <Select
              id="staff-office-dept-filter"
              label="Filter by department"
              value={assignDeptFilter}
              onChange={(e) => {
                setAssignDeptFilter(e.target.value);
                setOfficeId('');
              }}
              options={[
                { value: '', label: 'All offices in college' },
                { value: '__COLLEGE_WIDE__', label: 'College-wide offices only' },
                ...collegeDepartmentOptions,
              ]}
            />
          </div>
          <Select
            id="staff-office"
            label={`Active office (${filteredAssignOffices.length} available — determines role automatically)`}
            required
            value={officeId}
            disabled={filteredAssignOffices.length === 0}
            onChange={(e) => setOfficeId(e.target.value)}
            options={[
              {
                value: '',
                label:
                  filteredAssignOffices.length === 0
                    ? 'No offices match the selected filters'
                    : 'Select an active office…',
              },
              ...filteredAssignOffices.map((o) => ({
                value: String(o.officeId),
                label: o.departmentName ? `${o.title} · ${o.departmentName}` : o.title,
              })),
            ]}
          />
          <Field
            id="staff-until"
            label="Valid until (optional)"
            type="date"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(removeTarget)}
        title="Remove officer assignment"
        onClose={() => setRemoveTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={handleConfirmRemove}>
              Remove assignment
            </Button>
          </>
        }
      >
        <form onSubmit={handleConfirmRemove} className="space-y-3">
          {removeError && <InfoBanner tone="danger">{removeError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Remove <strong className="text-ink">{removeTarget?.fullName}</strong> from{' '}
            <strong className="text-ink">{removeTarget?.officeTitle}</strong>? Their user account
            remains intact.
          </p>
          <Select
            id="remove-replacement-officer"
            label="Replacement officer (optional — required if office has open tasks and no other officer)"
            value={removeReplacementId}
            onChange={(e) => setRemoveReplacementId(e.target.value)}
            options={[
              { value: '', label: 'None' },
              ...(eligibleOfficers || [])
                .filter((u) => u.userId !== removeTarget?.userId)
                .map((u) => ({
                  value: String(u.userId),
                  label: `${u.fullName} (${u.email})`,
                })),
            ]}
          />
          <Textarea
            id="remove-assignment-reason"
            label="Reason (optional)"
            rows={2}
            value={removeReason}
            onChange={(e) => setRemoveReason(e.target.value)}
            placeholder="Optional note for the audit log…"
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(moveTarget)}
        title="Move officer to another office"
        onClose={() => setMoveTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMoveTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleConfirmMove}>
              Move officer
            </Button>
          </>
        }
      >
        <form onSubmit={handleConfirmMove} className="space-y-3">
          {moveError && <InfoBanner tone="danger">{moveError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Move <strong className="text-ink">{moveTarget?.fullName}</strong> from{' '}
            <strong className="text-ink">{moveTarget?.officeTitle}</strong> to another active office
            matching their role ({moveTarget?.officeTypeCode || moveTarget?.roleTitle}).
          </p>
          <Select
            id="move-target-office"
            label="Target office (matching role type)"
            required
            value={moveOfficeId}
            onChange={(e) => setMoveOfficeId(e.target.value)}
            options={[
              { value: '', label: 'Select target office…' },
              ...(offices || [])
                .filter(
                  (o) =>
                    o.status === 'ACTIVE' &&
                    o.officeId !== moveTarget?.officeId &&
                    (!moveTarget?.officeTypeId || o.officeTypeId === moveTarget.officeTypeId)
                )
                .map((o) => ({ value: String(o.officeId), label: o.title })),
            ]}
          />
          <Select
            id="move-replacement-officer"
            label="Replacement for source office (optional)"
            value={moveReplacementId}
            onChange={(e) => setMoveReplacementId(e.target.value)}
            options={[
              { value: '', label: 'None' },
              ...(eligibleOfficers || [])
                .filter((u) => u.userId !== moveTarget?.userId)
                .map((u) => ({
                  value: String(u.userId),
                  label: `${u.fullName} (${u.email})`,
                })),
            ]}
          />
          <Textarea
            id="move-officer-reason"
            label="Reason (optional)"
            rows={2}
            value={moveReason}
            onChange={(e) => setMoveReason(e.target.value)}
            placeholder="Optional note for the audit log…"
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(proposeTarget)}
        title="Propose account deactivation"
        onClose={() => setProposeTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setProposeTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleProposeDeactivation}>
              Submit proposal
            </Button>
          </>
        }
      >
        <form onSubmit={handleProposeDeactivation} className="space-y-3">
          {proposeError && <InfoBanner tone="danger">{proposeError}</InfoBanner>}
          <p className="text-sm text-ink-muted">
            Request that the System Administrator deactivate{' '}
            <strong className="text-ink">{proposeTarget?.fullName}</strong> ({proposeTarget?.email}
            ). The account stays active until approved.
          </p>
          <Textarea
            id="propose-user-deact-reason"
            label="Reason"
            required
            rows={3}
            value={proposeReason}
            onChange={(e) => setProposeReason(e.target.value)}
            placeholder="Explain why this account should be deactivated (at least 10 characters)…"
          />
        </form>
      </Dialog>
    </div>
  );
}
