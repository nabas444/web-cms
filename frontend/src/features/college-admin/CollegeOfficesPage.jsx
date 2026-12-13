import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  createCollegeOffice,
  deactivateCollegeOffice,
  listCollegeDepartments,
  listCollegeOffices,
  listOfficeTypesLookup,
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
} from '../../design-system/components/index.js';

export function CollegeOfficesPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [officeTypeId, setOfficeTypeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [title, setTitle] = useState('');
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
    enabled: createOpen,
  });
  const { data: departments } = useQuery({
    queryKey: ['college-departments'],
    queryFn: listCollegeDepartments,
    enabled: createOpen,
  });

  const rows = useMemo(() => offices || [], [offices]);
  const summary = useMemo(() => {
    const active = rows.filter((o) => o.status === 'ACTIVE').length;
    const officers = rows.reduce((s, o) => s + Number(o.officerCount || 0), 0);
    const openTasks = rows.reduce((s, o) => s + Number(o.openTasks || 0), 0);
    return { active, officers, openTasks };
  }, [rows]);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    try {
      await createCollegeOffice({
        officeTypeId: Number(officeTypeId),
        departmentId: departmentId ? Number(departmentId) : null,
        title: title.trim(),
      });
      setCreateOpen(false);
      setTitle('');
      setOfficeTypeId('');
      setDepartmentId('');
      setFeedback('College office created.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(officeId) {
    setErrMsg(null);
    setFeedback(null);
    try {
      await deactivateCollegeOffice(officeId);
      setFeedback('Office deactivated.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Office title',
      render: (r) => <span className="font-semibold text-ink">{r.title}</span>,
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
        r.status === 'ACTIVE' ? (
          <Button variant="danger-outline" size="sm" onClick={() => handleDeactivate(r.officeId)}>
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
        title="College Offices"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College Offices' }]}
        subtitle="Manage all clearing offices owned by your college (DC-12)."
        actions={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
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
        open={createOpen}
        title="Create college office"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleCreate}>
              Create office
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-3">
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
            placeholder="e.g. CNCS Library Office"
          />
        </form>
      </Dialog>
    </div>
  );
}
