import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createCollege,
  createCollegeAdministrator,
  listColleges,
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
  KpiCardSkeleton,
  PageHeader,
  Select,
  StatusBadge,
} from '../../design-system/components/index.js';

const UNIT_TYPE_BADGE = {
  COLLEGE: { tone: 'info', label: 'College' },
  INSTITUTE: { tone: 'warning', label: 'Institute' },
  SCHOOL: { tone: 'success', label: 'School' },
};

export function AdminCollegesPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [adminTarget, setAdminTarget] = useState(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [campus, setCampus] = useState('');
  const [unitType, setUnitType] = useState('COLLEGE');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = searchParams.get('status') || '';
  const campusFilter = searchParams.get('campus') || '';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-colleges', statusFilter, campusFilter],
    queryFn: () =>
      listColleges({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(campusFilter ? { campus: campusFilter } : {}),
      }),
  });

  const activeChips = useMemo(() => {
    const list = [];
    if (statusFilter) {
      list.push({
        key: 'status',
        label: `Status: ${statusFilter}`,
        onRemove: () => {
          const next = new URLSearchParams(searchParams);
          next.delete('status');
          setSearchParams(next, { replace: true });
        },
      });
    }
    if (campusFilter) {
      list.push({
        key: 'campus',
        label: `Campus: ${campusFilter}`,
        onRemove: () => {
          const next = new URLSearchParams(searchParams);
          next.delete('campus');
          setSearchParams(next, { replace: true });
        },
      });
    }
    return list;
  }, [statusFilter, campusFilter, searchParams, setSearchParams]);

  const rows = useMemo(() => data || [], [data]);
  const summary = useMemo(() => {
    const active = rows.filter((c) => c.status === 'ACTIVE').length;
    const assigned = rows.filter((c) => Boolean(c.collegeAdminName)).length;
    const totalPrograms = rows.reduce((sum, c) => sum + Number(c.programCount || 0), 0);
    const totalDepts = rows.reduce((sum, c) => sum + Number(c.departmentCount || 0), 0);
    return {
      total: rows.length,
      active,
      assigned,
      totalPrograms,
      totalDepts,
    };
  }, [rows]);

  async function handleCreateCollege(e) {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    try {
      await createCollege({ code, name, campus, unitType });
      setCreateOpen(false);
      setCode('');
      setName('');
      setCampus('');
      setUnitType('COLLEGE');
      setFeedback('Academic unit registered.');
      qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
      qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateAdmin(e) {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    try {
      await createCollegeAdministrator(adminTarget.collegeId, {
        email: adminEmail,
        fullName: adminName,
      });
      setAdminTarget(null);
      setAdminEmail('');
      setAdminName('');
      setFeedback('College Administrator assigned.');
      await refetch();
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'code',
      label: 'Code',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.code}</span>,
    },
    {
      key: 'name',
      label: 'College / Institute / School',
      render: (r) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{r.name}</div>
          <div className="mt-0.5 text-xs text-ink-muted">
            {r.schoolCount > 0 ? `${r.schoolCount} schools · ` : ''}
            {r.departmentCount || 0} depts · {r.programCount || 0} programs
          </div>
        </div>
      ),
    },
    {
      key: 'unitType',
      label: 'Type',
      render: (r) => {
        const badge = UNIT_TYPE_BADGE[r.unitType] || UNIT_TYPE_BADGE.COLLEGE;
        return <StatusBadge tone={badge.tone} label={badge.label} />;
      },
    },
    {
      key: 'campus',
      label: 'Campus',
      render: (r) => <span className="text-ink-muted">{r.campus}</span>,
    },
    {
      key: 'collegeAdminName',
      label: 'College Administrator',
      render: (r) =>
        r.collegeAdminName ? (
          <span className="font-medium text-ink">{r.collegeAdminName}</span>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setAdminTarget(r)}>
            Assign admin
          </Button>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'} label={r.status} />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Colleges & Schools"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Colleges & Schools' }]}
        subtitle="Register AAU colleges and assign one active College Administrator per college (FR-010, DC-13)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/academic-structure"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Academic structure
            </Link>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              Register college
            </Button>
          </div>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}
      <ActiveFilterChips
        chips={activeChips}
        onClearAll={() => setSearchParams({}, { replace: true })}
      />

      <section aria-label="College summary metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Academic Units"
              value={summary.total}
              hint={`${summary.active} active`}
              accent="cobalt"
              icon="Building2"
            />
            <KpiCard
              label="Departments & Centers"
              value={summary.totalDepts}
              hint={`${summary.assigned} units with assigned admin`}
              accent="emerald"
              icon="ShieldCheck"
            />
            <KpiCard
              label="Verified Programs"
              value={summary.totalPrograms}
              hint="Normalized across all modalities"
              accent="sky"
              icon="GraduationCap"
            />
          </>
        )}
      </section>

      <Card title="University colleges directory" subtitle="Search, sort, filter by status, or export the college registry.">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.collegeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search code, name, or campus…"
          searchAriaLabel="Search colleges"
          searchKeys={['code', 'name', 'campus', 'collegeAdminName']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="code"
          pageSize={10}
          exportFilename="aau-colleges.csv"
          exportColumns={[
            { key: 'code', label: 'Code' },
            { key: 'name', label: 'College / School' },
            { key: 'campus', label: 'Campus' },
            { key: 'collegeAdminName', label: 'College Administrator' },
            { key: 'status', label: 'Status' },
          ]}
          emptyTitle="No colleges registered"
          emptyDescription="Register the first AAU college using the button above."
        />
      </Card>

      <Dialog
        open={createOpen}
        title="Register college"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleCreateCollege}>
              Save college
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateCollege} className="space-y-3">
          <Field
            id="col-code"
            label="Short code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. CBE"
          />
          <Field
            id="col-name"
            label="Official college name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. College of Business & Economics"
          />
          <Select
            id="col-unit-type"
            label="Unit type"
            value={unitType}
            onChange={(e) => setUnitType(e.target.value)}
            options={[
              { value: 'COLLEGE', label: 'College' },
              { value: 'INSTITUTE', label: 'Institute (direct to University)' },
              { value: 'SCHOOL', label: 'Independent School (direct to University)' },
            ]}
          />
          <Field
            id="col-campus"
            label="Campus (drives 6 Kilo Kennedy rule, DC-13)"
            required
            value={campus}
            onChange={(e) => setCampus(e.target.value)}
            placeholder="e.g. 6 Kilo or Arat Kilo"
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(adminTarget)}
        title={`Create College Administrator — ${adminTarget?.code || ''}`}
        onClose={() => setAdminTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdminTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleCreateAdmin}>
              Assign administrator
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateAdmin} className="space-y-3">
          <Field
            id="ca-email"
            label="AAU email (@aau.edu.et)"
            type="email"
            required
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
            placeholder="name@aau.edu.et"
          />
          <Field
            id="ca-name"
            label="Full name"
            required
            value={adminName}
            onChange={(e) => setAdminName(e.target.value)}
            placeholder="Dr. Full Name"
          />
        </form>
      </Dialog>
    </div>
  );
}
