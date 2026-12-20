import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createCollegeProposal,
  getCollegePeopleExportUrl,
} from '../../api/endpoints/college.js';
import { useCollegePeople, useCollegePersonDetail } from '../../hooks/useCollegePeople.js';
import { Icons } from '../../design-system/icons.js';
import {
  Avatar,
  BarChartCard,
  Button,
  Card,
  DataTable,
  Dialog,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const ACCOUNT_STATUS_BADGE = {
  ACTIVE: { tone: 'success', label: 'Active' },
  INVITED: { tone: 'info', label: 'Pending invite' },
  SUSPENDED: { tone: 'warning', label: 'Suspended' },
  INACTIVE: { tone: 'neutral', label: 'Deactivated' },
};

const CLEARANCE_STATE_BADGE = {
  COMPLETED: { tone: 'success', label: 'Cleared' },
  IN_REVIEW: { tone: 'info', label: 'In review' },
  RETURNED: { tone: 'warning', label: 'Returned' },
  NOT_STARTED: { tone: 'neutral', label: 'Not started' },
};

function ClearanceProgressCell({ summary }) {
  const badge = CLEARANCE_STATE_BADGE[summary?.state] || CLEARANCE_STATE_BADGE.NOT_STARTED;
  const pct = summary?.percent ?? 0;
  const hasSteps = (summary?.totalSteps ?? 0) > 0;
  return (
    <div className="min-w-[130px] space-y-1">
      <div className="flex items-center justify-between gap-2">
        <StatusBadge tone={badge.tone} label={badge.label} />
        {hasSteps && (
          <span className="text-[11px] font-semibold text-ink-subtle tabular-nums">
            {summary.clearedSteps}/{summary.totalSteps}
          </span>
        )}
      </div>
      {hasSteps && (
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
          aria-label={`Clearance progress ${pct}%`}
        >
          <div
            className="h-full rounded-full bg-brand transition-all"
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        </div>
      )}
    </div>
  );
}

function PersonDetailDrawer({ userId, onClose }) {
  const { data: person, isLoading, error, refetch } = useCollegePersonDetail(userId);
  const badge = ACCOUNT_STATUS_BADGE[person?.status] || ACCOUNT_STATUS_BADGE.INACTIVE;
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState('WRONG_COLLEGE_OR_DEPARTMENT');
  const [reportReason, setReportReason] = useState('');
  const [reportError, setReportError] = useState(null);
  const [reportSuccess, setReportSuccess] = useState(null);
  const [reporting, setReporting] = useState(false);

  async function handleSubmitReport(e) {
    if (e) e.preventDefault();
    setReportError(null);
    const trimmed = reportReason.trim();
    if (trimmed.length < 10) {
      setReportError('Provide a clear description (at least 10 characters).');
      return;
    }
    setReporting(true);
    try {
      await createCollegeProposal({
        proposalType: 'STUDENT_REPORT',
        targetUserId: person.userId,
        category: reportCategory,
        reason: trimmed,
      });
      setReportOpen(false);
      setReportReason('');
      setReportSuccess('Student report sent to the System Administrator.');
    } catch (err) {
      setReportError(err?.message || 'Unable to submit student report.');
    } finally {
      setReporting(false);
    }
  }

  return (
    <Dialog
      open={Boolean(userId)}
      onClose={onClose}
      title="Person summary"
      description="Read-only college directory profile."
      size="md"
    >
      {isLoading ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      ) : error ? (
        <ErrorState message={error.message} onRetry={refetch} />
      ) : person ? (
        <div className="space-y-5">
          {/* Header summary card */}
          <div className="flex items-center gap-4 rounded-xl border border-border bg-surface-subtle p-4">
            <Avatar name={person.fullName} photoUrl={person.photoUrl} size="lg" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-base font-bold text-ink">{person.fullName}</h3>
                <StatusBadge tone="info" label={person.roleLabel} />
                <StatusBadge tone={badge.tone} label={badge.label} />
              </div>
              <p className="truncate text-xs text-ink-muted">{person.email}</p>
            </div>
          </div>

          {/* Supervision-safe identity & contact tiles */}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface p-3">
              <dt className="text-xs text-ink-subtle">
                {person.personType === 'STUDENT' ? 'Student ID' : 'Staff ID'}
              </dt>
              <dd className="mt-0.5 font-mono text-xs font-semibold text-ink">
                {person.student?.studentNumber || person.staffCode || '—'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-surface p-3">
              <dt className="text-xs text-ink-subtle">Official email</dt>
              <dd className="mt-0.5 truncate text-xs font-semibold text-ink">{person.email}</dd>
            </div>
            {person.personType === 'STAFF' && (
              <div className="rounded-xl border border-border bg-surface p-3">
                <dt className="text-xs text-ink-subtle">Office phone</dt>
                <dd className="mt-0.5 text-xs font-semibold text-ink">
                  {person.officePhone || 'Not listed'}
                </dd>
              </div>
            )}
            <div className="rounded-xl border border-border bg-surface p-3">
              <dt className="text-xs text-ink-subtle">Last sign-in</dt>
              <dd className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                {person.lastSignInAt ? formatDateTime(person.lastSignInAt) : 'Never'}
              </dd>
            </div>
          </dl>

          {/* Student academic summary (no individual clearance request details) */}
          {person.student && (
            <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                  Academic &amp; clearance summary
                </h4>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setReportOpen((v) => !v);
                    setReportError(null);
                  }}
                >
                  {reportOpen ? 'Cancel report' : 'Report student'}
                </Button>
              </div>
              {reportSuccess && <InfoBanner tone="success">{reportSuccess}</InfoBanner>}
              {reportOpen && (
                <form
                  onSubmit={handleSubmitReport}
                  className="space-y-3 rounded-xl border border-border bg-surface-subtle p-3"
                >
                  {reportError && <InfoBanner tone="danger">{reportError}</InfoBanner>}
                  <Select
                    id="student-report-category"
                    label="Report category"
                    required
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value)}
                    options={[
                      { value: 'WRONG_COLLEGE_OR_DEPARTMENT', label: 'Wrong college or department' },
                      { value: 'DUPLICATE_ACCOUNT', label: 'Duplicate account' },
                      { value: 'INVALID_STUDENT_ID', label: 'Invalid student ID' },
                      { value: 'ACADEMIC_STATUS_ISSUE', label: 'Academic status issue' },
                      { value: 'OTHER', label: 'Other' },
                    ]}
                  />
                  <Textarea
                    id="student-report-reason"
                    label="Details for System Administrator"
                    required
                    rows={3}
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="Describe the issue (visible only to College Admin and System Admin)…"
                  />
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" loading={reporting}>
                      Submit report
                    </Button>
                  </div>
                </form>
              )}
              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-ink-subtle">Department</dt>
                  <dd className="mt-0.5 font-semibold text-ink">{person.student.departmentName}</dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Program</dt>
                  <dd className="mt-0.5 font-semibold text-ink">{person.student.programName}</dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Level &amp; Year</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {person.student.level} · {person.student.modality}
                    {person.student.yearClass ? ` · Year ${person.student.yearClass}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Clearance progress</dt>
                  <dd className="mt-1">
                    <ClearanceProgressCell summary={person.student.clearanceSummary} />
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* Staff office assignments (read-only + link to /college/staff) */}
          {person.personType === 'STAFF' && (
            <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
                  Office assignments
                </h4>
                <Link
                  to="/college/staff"
                  onClick={onClose}
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  Manage in Staff &amp; Assignments
                </Link>
              </div>
              {person.assignments.length === 0 ? (
                <p className="text-xs text-ink-subtle">No active office assignments.</p>
              ) : (
                <ul className="divide-y divide-border text-xs">
                  {person.assignments.map((a) => (
                    <li
                      key={a.assignmentId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div>
                        <p className="font-semibold text-ink">{a.officeTitle}</p>
                        <p className="text-ink-muted">
                          {a.roleTitle}
                          {a.departmentName ? ` · ${a.departmentName}` : ''}
                        </p>
                      </div>
                      <StatusBadge
                        tone={a.status === 'ACTIVE' ? 'success' : 'neutral'}
                        label={a.status}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}

/**
 * College Admin read-only roster for their own college (/college/people, BR-007).
 */
export function CollegePeoplePage() {
  const [tab, setTab] = useState('students');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('ALL');
  const [departmentId, setDepartmentId] = useState('ALL');
  const [officeId, setOfficeId] = useState('ALL');
  const [yearClass, setYearClass] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedUserId, setSelectedUserId] = useState(null);

  const queryFilters = useMemo(
    () => ({
      tab,
      q: q || undefined,
      status: status !== 'ALL' ? status : undefined,
      departmentId: tab === 'students' && departmentId !== 'ALL' ? departmentId : undefined,
      yearClass: tab === 'students' && yearClass !== 'ALL' ? yearClass : undefined,
      officeId: tab === 'officers' && officeId !== 'ALL' ? officeId : undefined,
      page,
      pageSize: 15,
    }),
    [tab, q, status, departmentId, officeId, yearClass, page]
  );

  const {
    college,
    kpis,
    counts,
    studentsByDepartment,
    filtersLookup,
    items,
    total,
    pageSize,
    isLoading,
    error,
    refetch,
  } = useCollegePeople(queryFilters);

  const chartData = useMemo(
    () =>
      studentsByDepartment.map((d) => ({
        department: d.department,
        shortName: d.department.length > 14 ? `${d.department.slice(0, 12)}…` : d.department,
        students: d.students,
      })),
    [studentsByDepartment]
  );

  const maxDeptStudents = useMemo(() => {
    const maxVal = chartData.reduce((m, d) => Math.max(m, d.students), 0);
    return Math.max(4, Math.ceil(maxVal / 2) * 2);
  }, [chartData]);

  const deptTicks = useMemo(() => {
    const step = Math.max(1, Math.ceil(maxDeptStudents / 4));
    return [0, step, step * 2, step * 3, step * 4];
  }, [maxDeptStudents]);

  function switchTab(nextTab) {
    setTab(nextTab);
    setQ('');
    setStatus('ALL');
    setDepartmentId('ALL');
    setOfficeId('ALL');
    setYearClass('ALL');
    setPage(1);
  }

  function handleAuditedExport() {
    const url = getCollegePeopleExportUrl({
      tab,
      q: q || undefined,
      status: status !== 'ALL' ? status : undefined,
      departmentId: tab === 'students' && departmentId !== 'ALL' ? departmentId : undefined,
      yearClass: tab === 'students' && yearClass !== 'ALL' ? yearClass : undefined,
      officeId: tab === 'officers' && officeId !== 'ALL' ? officeId : undefined,
    });
    window.open(url, '_blank', 'noopener');
  }

  const hasFilters =
    Boolean(q) ||
    status !== 'ALL' ||
    departmentId !== 'ALL' ||
    officeId !== 'ALL' ||
    yearClass !== 'ALL';

  const studentColumns = [
    {
      key: 'fullName',
      label: 'Student',
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.fullName} photoUrl={r.photoUrl} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.fullName}</p>
            <p className="truncate text-xs text-ink-subtle">{r.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'studentNumber',
      label: 'Student ID',
      render: (r) => <span className="font-mono text-xs font-semibold text-ink">{r.studentNumber}</span>,
    },
    {
      key: 'departmentName',
      label: 'Department',
      render: (r) => <span className="text-xs font-medium text-ink">{r.departmentName}</span>,
    },
    {
      key: 'level',
      label: 'Program level',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-ink">{r.level}</p>
          <p className="text-[11px] text-ink-subtle">{r.programName}</p>
        </div>
      ),
    },
    {
      key: 'yearClass',
      label: 'Year',
      render: (r) => (
        <span className="text-xs font-medium text-ink-muted tabular-nums">
          {r.yearClass ? `Year ${r.yearClass}` : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const b = ACCOUNT_STATUS_BADGE[r.status] || ACCOUNT_STATUS_BADGE.INACTIVE;
        return <StatusBadge tone={b.tone} label={b.label} />;
      },
    },
    {
      key: 'clearanceSummary',
      label: 'Clearance',
      sortable: false,
      render: (r) => <ClearanceProgressCell summary={r.clearanceSummary} />,
    },
  ];

  const officerColumns = [
    {
      key: 'fullName',
      label: 'Officer / Staff',
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.fullName} photoUrl={r.photoUrl} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.fullName}</p>
            <p className="truncate text-xs text-ink-subtle">{r.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'staffCode',
      label: 'Staff ID',
      render: (r) => <span className="font-mono text-xs text-ink-muted">{r.staffCode}</span>,
    },
    {
      key: 'officeTitle',
      label: 'Office',
      render: (r) => <span className="text-xs font-medium text-ink">{r.officeTitle}</span>,
    },
    {
      key: 'roleTitle',
      label: 'Role',
      render: (r) => <StatusBadge tone="info" label={r.roleTitle} />,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const b = ACCOUNT_STATUS_BADGE[r.status] || ACCOUNT_STATUS_BADGE.INACTIVE;
        return <StatusBadge tone={b.tone} label={b.label} />;
      },
    },
    {
      key: 'lastSignInAt',
      label: 'Last active',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-subtle tabular-nums">
          {r.lastSignInAt ? formatDateTime(r.lastSignInAt) : 'Never'}
        </span>
      ),
    },
  ];

  const departmentColumns = [
    {
      key: 'departmentName',
      label: 'Department',
      render: (r) => <span className="font-semibold text-ink">{r.departmentName}</span>,
    },
    {
      key: 'studentsCount',
      label: 'Students',
      render: (r) => <span className="font-semibold text-ink tabular-nums">{r.studentsCount}</span>,
    },
    {
      key: 'officersCount',
      label: 'Active officers',
      render: (r) => <span className="font-semibold text-ink tabular-nums">{r.officersCount}</span>,
    },
    {
      key: 'headName',
      label: 'Department head',
      render: (r) =>
        r.headName ? (
          <span className="text-xs font-medium text-ink">{r.headName}</span>
        ) : (
          <StatusBadge tone="neutral" label="Unassigned" />
        ),
    },
  ];

  const filterSelects = useMemo(() => {
    if (tab === 'students') {
      return [
        {
          id: 'cp-dept',
          ariaLabel: 'Filter by department',
          value: departmentId,
          onChange: (v) => {
            setDepartmentId(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All departments' },
            ...filtersLookup.departments.map((d) => ({
              value: String(d.departmentId),
              label: d.name,
            })),
          ],
        },
        {
          id: 'cp-year',
          ariaLabel: 'Filter by year',
          value: yearClass,
          onChange: (v) => {
            setYearClass(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All years' },
            ...filtersLookup.years.map((y) => ({ value: String(y), label: `Year ${y}` })),
          ],
        },
        {
          id: 'cp-status',
          ariaLabel: 'Filter by status',
          value: status,
          onChange: (v) => {
            setStatus(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All statuses' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INVITED', label: 'Pending invite' },
            { value: 'SUSPENDED', label: 'Suspended' },
            { value: 'INACTIVE', label: 'Deactivated' },
          ],
        },
      ];
    }
    if (tab === 'officers') {
      return [
        {
          id: 'cp-office',
          ariaLabel: 'Filter by office',
          value: officeId,
          onChange: (v) => {
            setOfficeId(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All offices' },
            ...filtersLookup.offices.map((o) => ({ value: String(o.officeId), label: o.title })),
          ],
        },
        {
          id: 'cp-staff-status',
          ariaLabel: 'Filter by status',
          value: status,
          onChange: (v) => {
            setStatus(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All statuses' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INVITED', label: 'Pending invite' },
            { value: 'SUSPENDED', label: 'Suspended' },
            { value: 'INACTIVE', label: 'Deactivated' },
          ],
        },
      ];
    }
    return [];
  }, [tab, departmentId, yearClass, status, officeId, filtersLookup]);

  if (error && !college) {
    return <ErrorState message={error.message} onRetry={refetch} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="College people"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College people' }]}
        subtitle="Students, approving officers, and departments within your college."
        statusPills={
          college ? (
            <>
              <StatusBadge tone="info" label={`${college.code} · ${college.name}`} />
              <StatusBadge tone="neutral" label={college.campus} />
            </>
          ) : null
        }
        actions={
          <Link
            to="/college/staff"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            <Icons.Users aria-hidden="true" className="h-3.5 w-3.5" />
            Manage office assignments
          </Link>
        }
      />

      <InfoBanner
        tone="info"
        title="Read-only college roster"
        details="College Administrators supervise only their own college. Account creation, role changes, and suspension are managed by System Administration; office assignments remain under Staff & Assignments."
      >
        Scoped strictly to {college?.name || 'your college'} — select a student or officer to view details.
      </InfoBanner>

      {/* 4 KPI cards + Students by Department Bar Chart */}
      <section aria-label="College people overview" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
          {isLoading && !kpis ? (
            Array.from({ length: 4 }).map((_, i) => <KpiCardSkeleton key={i} />)
          ) : (
            <>
              <KpiCard
                label="Students"
                value={kpis?.students ?? 0}
                hint="Enrolled in this college"
                accent="cobalt"
                icon="Users"
              />
              <KpiCard
                label="Officers & Staff"
                value={kpis?.officersAndStaff ?? 0}
                hint="College office staff"
                accent="sky"
                icon="Shield"
              />
              <KpiCard
                label="Active"
                value={kpis?.active ?? 0}
                hint="Enabled college accounts"
                accent="emerald"
                icon="CheckCircle2"
              />
              <KpiCard
                label="Offices Covered"
                value={kpis?.officesCovered ?? 0}
                hint={
                  kpis
                    ? `${kpis.officesCovered} of ${kpis.totalActiveOffices} active offices`
                    : 'Active approving offices'
                }
                accent="amber"
                icon="Building2"
              />
            </>
          )}
        </div>

        <div className="lg:col-span-5">
          <BarChartCard
            title="Students by Department"
            titleNote="(count)"
            subtitle="Distribution across active departments"
            data={chartData}
            xKey="shortName"
            yKey="students"
            labelKey="department"
            yUnit=""
            yDomain={[0, maxDeptStudents]}
            yTicks={deptTicks}
            showLegend={false}
            emptyTitle="No department data"
            emptyDescription="No active departments with students in this college."
            isLoading={isLoading && !kpis}
          />
        </div>
      </section>

      {/* Tabs: Students / Officers & staff / Departments */}
      <Card
        title="College directory"
        subtitle="Click any student or officer row to inspect their read-only summary."
      >
        <div className="space-y-4">
          <Tabs
            ariaLabel="College people sections"
            activeKey={tab}
            onChange={switchTab}
            items={[
              { key: 'students', label: 'Students', count: counts.students },
              { key: 'officers', label: 'Officers & staff', count: counts.officers },
              { key: 'departments', label: 'Departments', count: counts.departments },
            ]}
          />

          <FilterBar
            ariaLabel={`Filter ${tab}`}
            searchValue={q}
            onSearchChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            searchPlaceholder={
              tab === 'students'
                ? 'Search student name, email, or ID…'
                : tab === 'officers'
                  ? 'Search officer name, email, or office…'
                  : 'Search department name…'
            }
            selects={filterSelects}
            hasActiveFilters={hasFilters}
            onReset={() => {
              setQ('');
              setStatus('ALL');
              setDepartmentId('ALL');
              setOfficeId('ALL');
              setYearClass('ALL');
              setPage(1);
            }}
            onExport={handleAuditedExport}
            exportLabel="Export CSV"
          />

          <DataTable
            columns={
              tab === 'students'
                ? studentColumns
                : tab === 'officers'
                  ? officerColumns
                  : departmentColumns
            }
            rows={items}
            rowKey={(r) => r.userId || r.departmentId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            sortable
            defaultSortKey={tab === 'departments' ? 'departmentName' : 'fullName'}
            onRowClick={tab === 'departments' ? undefined : (r) => setSelectedUserId(r.userId)}
            emptyTitle={`No ${tab} found`}
            emptyDescription="Try clearing the search or filter criteria."
          />

          {total > pageSize && (
            <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
          )}
        </div>
      </Card>

      <PersonDetailDrawer userId={selectedUserId} onClose={() => setSelectedUserId(null)} />
    </div>
  );
}
