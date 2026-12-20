import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  assignExistingCollegeOfficer,
  listCollegeOffices,
  listCollegeStaff,
  listEligibleCollegeOfficers,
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
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';

export function CollegeStaffPage() {
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [assignError, setAssignError] = useState(null);

  const [removeTarget, setRemoveTarget] = useState(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeError, setRemoveError] = useState(null);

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
    enabled: assignOpen,
  });
  const { data: eligibleOfficers } = useQuery({
    queryKey: ['college-eligible-officers'],
    queryFn: listEligibleCollegeOfficers,
    enabled: assignOpen,
  });

  function openAssignDialog() {
    setSelectedUserId('');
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
      await removeCollegeOfficerAssignment(
        removeTarget.assignmentId,
        removeReason.trim() || null
      );
      setRemoveTarget(null);
      setRemoveReason('');
      setFeedback('Officer assignment removed.');
      await refetch();
    } catch (err) {
      setRemoveError(err?.message || 'Unable to remove officer assignment.');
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
          <Button
            variant="danger-outline"
            size="sm"
            onClick={() => {
              setRemoveTarget(r);
              setRemoveReason('');
              setRemoveError(null);
            }}
          >
            Remove
          </Button>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & Assignments"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Staff & Assignments' }]}
        subtitle="Assign existing college officers to active offices or remove assignments."
        actions={
          <Button variant="primary" onClick={openAssignDialog}>
            Assign existing officer
          </Button>
        }
      />

      <InfoBanner tone="info">
        Officer accounts are created by the System Administrator. You can assign existing officers of
        your college to offices here.
      </InfoBanner>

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
          <Select
            id="staff-office"
            label="Active office (determines role automatically)"
            required
            value={officeId}
            onChange={(e) => setOfficeId(e.target.value)}
            options={[
              { value: '', label: 'Select an active office…' },
              ...(offices || [])
                .filter((o) => o.status === 'ACTIVE')
                .map((o) => ({ value: String(o.officeId), label: o.title })),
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
    </div>
  );
}
