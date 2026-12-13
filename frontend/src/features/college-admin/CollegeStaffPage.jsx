import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  createCollegeOfficer,
  deactivateCollegeOfficer,
  listCollegeOffices,
  listCollegeStaff,
} from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  InfoBanner,
  PageHeader,
  Select,
  StatusBadge,
} from '../../design-system/components/index.js';

export function CollegeStaffPage() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [officeId, setOfficeId] = useState('');
  const [validUntil, setValidUntil] = useState('');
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
    enabled: open,
  });

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    try {
      await createCollegeOfficer({
        email: email.trim(),
        fullName: fullName.trim(),
        officeId: Number(officeId),
        validUntil: validUntil || null,
      });
      setOpen(false);
      setEmail('');
      setFullName('');
      setOfficeId('');
      setValidUntil('');
      setFeedback('Officer assigned to office.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(userId) {
    setErrMsg(null);
    try {
      await deactivateCollegeOfficer(userId);
      setFeedback('Officer assignment deactivated.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    }
  }

  const columns = [
    {
      key: 'fullName',
      label: 'Officer',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.fullName}</p>
          <p className="text-xs text-ink-subtle">{r.email}</p>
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
      render: (r) => <span className="text-xs text-ink-muted">{r.validUntil || 'No expiry'}</span>,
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
          <Button variant="danger-outline" size="sm" onClick={() => handleDeactivate(r.userId)}>
            Deactivate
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
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Staff Assignments' }]}
        subtitle="Assign @aau.edu.et officers and substitute approvers to your college offices (FR-035, FR-042)."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            Add officer
          </Button>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <Card title="Assigned college officers">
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
          emptyDescription="Add college officers above."
        />
      </Card>

      <Dialog
        open={open}
        title="Add college officer"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleCreate}>
              Assign officer
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-3">
          {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}
          <Field
            id="staff-email"
            label="AAU institutional email (@aau.edu.et)"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@aau.edu.et"
          />
          <Field
            id="staff-name"
            label="Full name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Officer full name"
          />
          <Select
            id="staff-office"
            label="Office (determines role automatically)"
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
    </div>
  );
}
