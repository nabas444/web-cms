import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getCollegeAcademicExportUrl } from '../../api/endpoints/academicStructure.js';
import { useCollegeAcademicStructure } from '../../hooks/useCollegeAcademicStructure.js';
import { Icons } from '../../design-system/icons.js';
import {
  BarChartCard,
  Button,
  Card,
  DataTable,
  DonutCard,
  EmptyState,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  Popover,
  Skeleton,
  StatusBadge,
  Tabs,
  Toast,
} from '../../design-system/components/index.js';
import { AcademicEntityDrawer } from '../system-admin/AcademicStructureModals.jsx';

/**
 * College Admin Read-Only Academic Structure (/college/academic-structure).
 * Scoped strictly to the logged-in College Administrator's assigned college.
 * GET endpoints only — zero write actions (BR-007).
 */
export function CollegeAcademicStructurePage() {
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'tree'
  const [activeTab, setActiveTab] = useState('departments'); // 'departments' | 'programs' | 'modalities'
  const [learnMoreOpen, setLearnMoreOpen] = useState(false);

  const [q, setQ] = useState('');
  const [departmentId, setDepartmentId] = useState('ALL');
  const [level, setLevel] = useState('ALL');
  const [modality, setModality] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);

  const [selectedEntity, setSelectedEntity] = useState(null);
  const [toast, setToast] = useState(null);

  const departmentQuery = useMemo(
    () => ({ q, status, page, pageSize: 20 }),
    [q, status, page]
  );
  const programQuery = useMemo(
    () => ({ q, departmentId, level, modality, status, page, pageSize: 20 }),
    [q, departmentId, level, modality, status, page]
  );
  const treeQuery = useMemo(() => ({ q, status }), [q, status]);

  const {
    overview,
    departmentOptions,
    departments,
    programs,
    modalities,
    tree,
    detail,
  } = useCollegeAcademicStructure({
    viewMode,
    activeTab,
    departmentQuery,
    programQuery,
    treeQuery,
    selectedEntity,
  });

  const college = overview.data?.college;
  const kpis = overview.data?.kpis;
  const barData = useMemo(
    () => overview.data?.charts?.studentsByDepartment || [],
    [overview.data?.charts?.studentsByDepartment]
  );
  const barMax = useMemo(() => {
    const maxVal = barData.reduce((m, r) => Math.max(m, r.students || 0), 0);
    return maxVal <= 4 ? 4 : Math.ceil(maxVal / 4) * 4;
  }, [barData]);
  const barTicks = useMemo(
    () => [0, Math.round(barMax * 0.25), Math.round(barMax * 0.5), Math.round(barMax * 0.75), barMax],
    [barMax]
  );

  const donutData = useMemo(() => {
    const raw = overview.data?.charts?.modalitySplit || [];
    return raw.filter((d) => d.value > 0).map((d) => ({ name: d.label, value: d.value }));
  }, [overview.data]);

  function resetFilters() {
    setQ('');
    setDepartmentId('ALL');
    setLevel('ALL');
    setModality('ALL');
    setStatus('ALL');
    setPage(1);
  }

  function triggerExport(tabOverride = null) {
    const tab = tabOverride || activeTab;
    const params = { tab };
    if (q) params.q = q;
    if (status !== 'ALL') params.status = status;
    if (tab === 'programs') {
      if (departmentId !== 'ALL') params.departmentId = departmentId;
      if (level !== 'ALL') params.level = level;
      if (modality !== 'ALL') params.modality = modality;
    }
    const url = getCollegeAcademicExportUrl(params);
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setToast({ tone: 'info', message: 'College structure export started and audited.' });
  }

  const tabItems = [
    { key: 'departments', label: 'Departments', count: kpis?.departmentsTotal },
    { key: 'programs', label: 'Programs', count: kpis?.programsTotal },
    { key: 'modalities', label: 'Modalities', count: 2 },
  ];

  const currentListQuery = activeTab === 'departments' ? departments : activeTab === 'programs' ? programs : null;
  const currentItems = currentListQuery?.data?.items || [];
  const currentPagination = currentListQuery?.data?.pagination;

  const departmentColumns = [
    {
      key: 'name',
      label: 'Department',
      render: (r) => <span className="font-semibold text-ink">{r.name}</span>,
    },
    {
      key: 'departmentOfficer',
      label: 'Department officer',
      render: (r) =>
        r.departmentOfficer ? (
          <span className="text-xs font-medium text-ink">{r.departmentOfficer}</span>
        ) : (
          <span className="text-xs text-ink-subtle">Unassigned</span>
        ),
    },
    {
      key: 'counts',
      label: 'Counts',
      sortable: false,
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {r.programCount} progs · {r.studentCount} stud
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
  ];

  const programColumns = [
    {
      key: 'name',
      label: 'Program',
      render: (r) => (
        <div className="min-w-0">
          <div className="font-semibold text-ink">{r.name}</div>
          <div className="mt-0.5 text-[11px] text-ink-muted">
            {[r.programCode, r.durationYears ? `${r.durationYears} yrs` : null]
              .filter(Boolean)
              .join(' · ') || 'No code'}
          </div>
        </div>
      ),
    },
    {
      key: 'departmentName',
      label: 'Department',
      render: (r) => <span className="text-xs text-ink-muted">{r.departmentName || 'College-level'}</span>,
    },
    {
      key: 'level',
      label: 'Level & Modality',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge
            tone={r.level === 'GRADUATE' ? 'warning' : 'info'}
            label={r.level === 'GRADUATE' ? 'Graduate' : 'UG'}
          />
          <StatusBadge
            tone={r.modality === 'EVENING' ? 'info' : 'neutral'}
            label={r.modality === 'EVENING' ? 'Evening' : 'Regular'}
          />
        </div>
      ),
    },
    {
      key: 'studentCount',
      label: 'Students',
      render: (r) => <span className="font-semibold text-ink tabular-nums">{r.studentCount}</span>,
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
  ];

  const filterSelects = useMemo(() => {
    const selects = [];
    if (viewMode === 'table' && activeTab === 'programs') {
      selects.push({
        id: 'cas-filter-dept',
        ariaLabel: 'Filter by department',
        value: departmentId,
        onChange: (v) => {
          setDepartmentId(v);
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All departments' },
          ...departmentOptions.map((d) => ({ value: String(d.departmentId), label: d.name })),
        ],
      });
      selects.push({
        id: 'cas-filter-level',
        ariaLabel: 'Filter by study level',
        value: level,
        onChange: (v) => {
          setLevel(v);
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All levels' },
          { value: 'UNDERGRADUATE', label: 'Undergraduate' },
          { value: 'GRADUATE', label: 'Graduate' },
        ],
      });
      selects.push({
        id: 'cas-filter-modality',
        ariaLabel: 'Filter by modality',
        value: modality,
        onChange: (v) => {
          setModality(v);
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All modalities' },
          { value: 'REGULAR', label: 'Regular' },
          { value: 'EVENING', label: 'Evening' },
        ],
      });
    }
    if (viewMode === 'tree' || activeTab !== 'modalities') {
      selects.push({
        id: 'cas-filter-status',
        ariaLabel: 'Filter by status',
        value: status,
        onChange: (v) => {
          setStatus(v);
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All statuses' },
          { value: 'ACTIVE', label: 'Active' },
          { value: 'INACTIVE', label: 'Inactive' },
        ],
      });
    }
    return selects;
  }, [viewMode, activeTab, departmentId, departmentOptions, level, modality, status]);

  const hasActiveFilters =
    Boolean(q) || departmentId !== 'ALL' || level !== 'ALL' || modality !== 'ALL' || status !== 'ALL';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic structure"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Academic structure' }]}
        subtitle={
          college
            ? `${college.code} · ${college.name} (${college.campus})`
            : 'Read-only directory of departments, programs, and study modalities in your college.'
        }
        actions={
          <Link
            to="/college/staff"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            <Icons.Users aria-hidden="true" className="h-3.5 w-3.5" />
            Staff &amp; assignments
          </Link>
        }
      />

      {/* Compact Managed-by-System-Admin banner with Learn more popover pointing to /help */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-status-info-border bg-status-info-bg px-4 py-2.5 text-xs text-status-info-text">
        <div className="flex min-w-0 items-center gap-2">
          <Icons.Lock aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="font-semibold">Managed by the System Administrator</span>
          <span className="hidden text-status-info-text/80 sm:inline">
            — Read-only view scoped to your college.
          </span>
        </div>
        <div className="relative">
          <button
            type="button"
            aria-expanded={learnMoreOpen}
            onClick={() => setLearnMoreOpen((v) => !v)}
            className="font-semibold underline underline-offset-2 hover:opacity-80"
          >
            Learn more
          </button>
          <Popover open={learnMoreOpen} onClose={() => setLearnMoreOpen(false)} className="w-72 p-3.5">
            <p className="text-xs font-semibold text-ink">Governance boundary</p>
            <p className="mt-1 text-xs text-ink-muted">
              Colleges, departments, and programs are maintained centrally by the System Administrator.
            </p>
            <div className="mt-2.5">
              <Link
                to="/help"
                onClick={() => setLearnMoreOpen(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-text hover:underline"
              >
                Contact ICT &amp; Help
                <Icons.ArrowRight aria-hidden="true" className="h-3 w-3" />
              </Link>
            </div>
          </Popover>
        </div>
      </div>

      {overview.error && <ErrorState message={overview.error.message} onRetry={overview.refetch} />}

      {/* 4 College-Scoped KPI Cards */}
      <section aria-label="College academic metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overview.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiCardSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Departments"
              value={kpis?.departmentsTotal ?? 0}
              hint={`${kpis?.departmentsActive ?? 0} active in college`}
              accent="cobalt"
              icon="GitBranch"
            />
            <KpiCard
              label="Programs"
              value={kpis?.programsTotal ?? 0}
              hint={`${kpis?.programsActive ?? 0} active programs`}
              accent="emerald"
              icon="GraduationCap"
            />
            <KpiCard
              label="Enrolled Students"
              value={kpis?.studentsTotal ?? 0}
              hint={`${kpis?.regularStudents ?? 0} regular · ${kpis?.eveningStudents ?? 0} evening`}
              accent="sky"
              icon="Users"
            />
            <KpiCard
              label="Active Offices"
              value={kpis?.activeOffices ?? 0}
              hint="Clearance offices in college"
              accent="amber"
              icon="Building2"
            />
          </>
        )}
      </section>

      {/* College-Scoped Charts */}
      <section aria-label="College academic analytics" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <BarChartCard
            title="Students by department"
            titleNote="(active students)"
            subtitle="Top departments in your college by enrolled student accounts."
            data={barData}
            xKey="shortName"
            yKey="students"
            labelKey="name"
            yUnit=""
            yDomain={[0, barMax]}
            yTicks={barTicks}
            isLoading={overview.isLoading}
            emptyTitle="No department enrollment counts"
            emptyDescription="Student distribution appears once students are linked to departments."
          />
        </div>
        <div className="lg:col-span-4">
          <DonutCard
            title="Students by modality"
            subtitle="Active accounts in your college"
            centerValue={String(kpis?.studentsTotal ?? 0)}
            centerLabel="Students"
            valueUnit=""
            data={donutData}
            isLoading={overview.isLoading}
            emptyTitle="No modality data"
            emptyDescription="Modality breakdown appears once students are enrolled."
          />
        </div>
      </section>

      {/* Explorer Card */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0 flex-1">
            {viewMode === 'table' ? (
              <Tabs
                items={tabItems}
                activeKey={activeTab}
                onChange={(t) => {
                  setActiveTab(t);
                  setPage(1);
                }}
                ariaLabel="College academic structure"
              />
            ) : (
              <div className="py-1.5">
                <h2 className="text-sm font-bold text-ink">College hierarchy tree</h2>
                <p className="text-xs text-ink-muted">
                  Departments and programs in your college. Click any node for details.
                </p>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label="View mode"
            className="inline-flex rounded-xl border border-border bg-surface-subtle p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'table'
                  ? 'bg-surface text-brand-text shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              aria-pressed={viewMode === 'tree'}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === 'tree'
                  ? 'bg-surface text-brand-text shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Hierarchy tree
            </button>
          </div>
        </div>

        {(viewMode === 'tree' || activeTab !== 'modalities') && (
          <div className="mt-4">
            <FilterBar
              ariaLabel="Filter college academic structure"
              searchValue={q}
              onSearchChange={(val) => {
                setQ(val);
                setPage(1);
              }}
              searchPlaceholder={
                viewMode === 'tree' ? 'Search departments or programs…' : `Search ${activeTab}…`
              }
              selects={filterSelects}
              hasActiveFilters={hasActiveFilters}
              onReset={resetFilters}
              onExport={viewMode === 'table' ? () => triggerExport(activeTab) : null}
            />
          </div>
        )}

        {/* Tree view */}
        {viewMode === 'tree' && (
          <div className="mt-4 space-y-3">
            {tree.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : tree.error ? (
              <ErrorState message={tree.error.message} onRetry={tree.refetch} />
            ) : (tree.data?.items || []).length === 0 ? (
              <EmptyState title="No matching items" description="Clear filters to see all departments and programs." />
            ) : (
              (tree.data?.items || []).map((col) => (
                <div key={col.collegeId} className="rounded-xl border border-border bg-surface-subtle/30 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedEntity({ entityType: 'college', id: col.collegeId })}
                      className="text-left hover:underline"
                    >
                      <span className="font-mono text-xs font-bold text-brand-text">{col.code}</span>
                      <span className="ml-2 font-bold text-ink">{col.name}</span>
                    </button>
                    <span className="text-xs text-ink-muted tabular-nums">
                      {col.departmentCount} depts · {col.programCount} progs · {col.studentCount} stud
                    </span>
                  </div>
                  <div className="mt-3 space-y-2.5 pl-2">
                    {col.departments.map((dept) => (
                      <div key={dept.departmentId} className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedEntity({ entityType: 'department', id: dept.departmentId })}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-brand-text hover:underline"
                          >
                            <Icons.GitBranch aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                            {dept.name}
                          </button>
                          <span className="text-[11px] text-ink-muted tabular-nums">
                            {dept.programs.length} progs · {dept.studentCount} stud
                          </span>
                        </div>
                        {dept.programs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pl-5 pt-0.5">
                            {dept.programs.slice(0, 12).map((prog) => (
                              <button
                                key={prog.programId}
                                type="button"
                                onClick={() => setSelectedEntity({ entityType: 'program', id: prog.programId })}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:border-brand/40 hover:text-brand-text"
                              >
                                <span>{prog.name}</span>
                                <span className="text-ink-subtle">
                                  ({prog.level === 'GRADUATE' ? 'Grad' : 'UG'})
                                </span>
                              </button>
                            ))}
                            {dept.programs.length > 12 && (
                              <span className="self-center text-[11px] text-ink-subtle">
                                +{dept.programs.length - 12} more
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                    {col.departments.length === 0 && col.directPrograms.length === 0 && (
                      <p className="text-xs text-ink-subtle">No matching departments or programs.</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Table Tabs: Departments & Programs */}
        {viewMode === 'table' && activeTab !== 'modalities' && (
          <div className="mt-4 space-y-3">
            <DataTable
              columns={activeTab === 'departments' ? departmentColumns : programColumns}
              rows={currentItems}
              rowKey={(r) => (activeTab === 'departments' ? r.departmentId : r.programId)}
              loading={Boolean(currentListQuery?.isLoading)}
              error={currentListQuery?.error?.message}
              onRetry={currentListQuery?.refetch}
              sortable
              mobileMode="scroll"
              onRowClick={(r) =>
                setSelectedEntity({
                  entityType: activeTab === 'departments' ? 'department' : 'program',
                  id: activeTab === 'departments' ? r.departmentId : r.programId,
                })
              }
              emptyTitle={`No matching ${activeTab}`}
              emptyDescription="Clear filters to inspect all items in your college."
            />
            {currentPagination && currentPagination.totalPages > 1 && (
              <Pagination
                page={currentPagination.page}
                totalPages={currentPagination.totalPages}
                total={currentPagination.total}
                onPageChange={setPage}
              />
            )}
          </div>
        )}

        {/* Modalities Tab (read-only, college-scoped counts) */}
        {viewMode === 'table' && activeTab === 'modalities' && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <InfoBanner tone="info">
                  Controlled study modalities mapped to clearance forms (BR-021). Counts reflect your college only.
                </InfoBanner>
              </div>
              <Button variant="secondary" size="sm" onClick={() => triggerExport('modalities')}>
                <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </div>

            {modalities.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-36 w-full" />
              </div>
            ) : modalities.error ? (
              <ErrorState message={modalities.error.message} onRetry={modalities.refetch} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {(modalities.data?.workflowModalities || []).map((mod) => (
                  <div
                    key={mod.code}
                    className="rounded-2xl border border-border bg-surface-subtle/40 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-ink">{mod.label}</span>
                        <span className="font-mono text-xs text-ink-subtle">{mod.code}</span>
                      </div>
                      <StatusBadge tone="neutral" label="Read-only" />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-border bg-surface px-3 py-2">
                        <p className="text-[11px] text-ink-muted">College programs</p>
                        <p className="text-lg font-bold text-ink tabular-nums">{mod.programCount}</p>
                      </div>
                      <div className="rounded-xl border border-border bg-surface px-3 py-2">
                        <p className="text-[11px] text-ink-muted">College students</p>
                        <p className="text-lg font-bold text-ink tabular-nums">{mod.studentCount}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Mapped clearance forms (BR-021)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(mod.mappedForms || []).map((f) => (
                          <StatusBadge key={f.typeCode} tone="info" label={f.name} />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Read-only Detail Slide-over Drawer (no Edit / Deactivate actions) */}
      <AcademicEntityDrawer
        open={Boolean(selectedEntity)}
        detailQuery={detail}
        onClose={() => setSelectedEntity(null)}
        readOnly
      />

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}
