import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  getAcademicExportUrl,
  listAcademicDepartments,
} from '../../api/endpoints/academicStructure.js';
import { useAcademicStructure } from '../../hooks/useAcademicStructure.js';
import { Icons } from '../../design-system/icons.js';
import {
  BarChartCard,
  Button,
  Card,
  Checkbox,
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
import {
  AcademicEntityDrawer,
  AcademicEntityFormDialog,
  AcademicStatusDialog,
} from './AcademicStructureModals.jsx';

const IMPORT_DATASET_BY_TAB = {
  colleges: 'COLLEGES',
  departments: 'DEPARTMENTS',
  programs: 'PROGRAMS',
  modalities: 'PROGRAMS',
};

const UNIT_TYPE_BADGE = {
  COLLEGE: { tone: 'info', label: 'College' },
  INSTITUTE: { tone: 'warning', label: 'Institute' },
  SCHOOL: { tone: 'success', label: 'School' },
};

function EntityRowActions({ label, status, onView, onEdit, onToggleStatus }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative inline-block"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${label}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border-strong bg-surface text-ink-muted transition hover:border-brand/40 hover:bg-surface-subtle hover:text-ink"
      >
        <Icons.ChevronDown aria-hidden="true" className="h-4 w-4" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="w-44 p-1.5">
        <div role="menu" className="space-y-0.5 text-xs">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onView();
            }}
            className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle"
          >
            <Icons.FileText aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
            View details
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle"
          >
            <Icons.Settings aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onToggleStatus();
            }}
            className={`flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium ${
              status === 'ACTIVE'
                ? 'text-status-danger-text hover:bg-status-danger-bg'
                : 'text-status-success-text hover:bg-status-success-bg'
            }`}
          >
            {status === 'ACTIVE' ? (
              <>
                <Icons.XCircle aria-hidden="true" className="h-3.5 w-3.5" />
                Deactivate
              </>
            ) : (
              <>
                <Icons.CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                Activate
              </>
            )}
          </button>
        </div>
      </Popover>
    </div>
  );
}

function HealthChip({ label, count, active, tone = 'warning', onClick }) {
  const toneActive =
    tone === 'neutral'
      ? 'border-border-strong bg-surface-subtle text-ink ring-1 ring-brand/40'
      : 'border-status-warning-border bg-status-warning-bg text-status-warning-text ring-1 ring-status-warning-border';
  const toneIdle =
    'border-border bg-surface text-ink-muted hover:border-border-strong hover:bg-surface-subtle hover:text-ink';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-[34px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
        active ? toneActive : toneIdle
      }`}
    >
      <span>{label}</span>
      <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
        {count}
      </span>
    </button>
  );
}

/**
 * System Admin Academic Structure Module (/admin/academic-structure).
 * Manages Colleges & Schools, Departments, Programs, and read-only Study Modalities.
 */
export function AdminAcademicStructurePage() {
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'tree'
  const [activeTab, setActiveTab] = useState('colleges'); // 'colleges' | 'departments' | 'programs' | 'modalities'
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  // Shared / per-tab filter state
  const [q, setQ] = useState('');
  const [campus, setCampus] = useState('ALL');
  const [collegeId, setCollegeId] = useState('ALL');
  const [departmentId, setDepartmentId] = useState('ALL');
  const [level, setLevel] = useState('ALL');
  const [modality, setModality] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [health, setHealth] = useState(null);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);

  // Tree expanded colleges
  const [expandedColleges, setExpandedColleges] = useState({});

  // Detail Drawer + Dialogs
  const [selectedEntity, setSelectedEntity] = useState(null);
  const [formDialog, setFormDialog] = useState(null); // { mode, entityType, initial }
  const [statusDialog, setStatusDialog] = useState(null); // { isBulk, entityType, id, ids, name, nextStatus, linkedCounts }
  const [modalError, setModalError] = useState(null);
  const [toast, setToast] = useState(null);

  const collegeQuery = useMemo(
    () => ({ q, campus, status, health: activeTab === 'colleges' ? health : null, page, pageSize: 20 }),
    [q, campus, status, health, activeTab, page]
  );

  const departmentQuery = useMemo(
    () => ({
      q,
      collegeId,
      status,
      health: activeTab === 'departments' ? health : null,
      page,
      pageSize: 20,
    }),
    [q, collegeId, status, health, activeTab, page]
  );

  const programQuery = useMemo(
    () => ({
      q,
      collegeId,
      departmentId,
      level,
      modality,
      status,
      health: activeTab === 'programs' ? health : null,
      page,
      pageSize: 20,
    }),
    [q, collegeId, departmentId, level, modality, status, health, activeTab, page]
  );

  const treeQuery = useMemo(() => ({ q, status }), [q, status]);

  const {
    overview,
    collegeOptions,
    colleges,
    departments,
    programs,
    modalities,
    tree,
    detail,
    mutations,
  } = useAcademicStructure({
    viewMode,
    activeTab,
    collegeQuery,
    departmentQuery,
    programQuery,
    treeQuery,
    selectedEntity,
  });

  // Department dropdown options when filtering Programs by college
  const filterDeptsQuery = useQuery({
    queryKey: ['academic-filter-departments', collegeId],
    queryFn: () => listAcademicDepartments({ collegeId, pageSize: 100 }),
    enabled: activeTab === 'programs' && collegeId !== 'ALL',
  });

  const campusOptions = useMemo(() => {
    const set = new Set();
    collegeOptions.forEach((c) => {
      if (c.campus) set.add(c.campus);
    });
    return [...set].sort();
  }, [collegeOptions]);

  function resetFilters() {
    setQ('');
    setCampus('ALL');
    setCollegeId('ALL');
    setDepartmentId('ALL');
    setLevel('ALL');
    setModality('ALL');
    setStatus('ALL');
    setHealth(null);
    setPage(1);
    setSelectedIds([]);
  }

  function switchTab(nextTab) {
    setActiveTab(nextTab);
    setViewMode('table');
    setHealth(null);
    setPage(1);
    setSelectedIds([]);
  }

  function applyHealthFilter(targetTab, targetHealth, targetStatus = 'ALL') {
    setViewMode('table');
    setActiveTab(targetTab);
    setQ('');
    setCampus('ALL');
    setCollegeId('ALL');
    setDepartmentId('ALL');
    setLevel('ALL');
    setModality('ALL');
    setStatus(targetStatus);
    setHealth(targetHealth);
    setPage(1);
    setSelectedIds([]);
  }

  const kpis = overview.data?.kpis;
  const dataHealth = overview.data?.dataHealth;
  const barData = useMemo(
    () => overview.data?.charts?.studentsByCollege || [],
    [overview.data?.charts?.studentsByCollege]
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
    return raw
      .filter((d) => d.value > 0)
      .map((d) => ({ name: d.label, value: d.value }));
  }, [overview.data]);

  const tabItems = [
    { key: 'colleges', label: 'Colleges', count: kpis?.collegesTotal },
    { key: 'departments', label: 'Departments', count: kpis?.departmentsTotal },
    { key: 'programs', label: 'Programs', count: kpis?.programsTotal },
    { key: 'modalities', label: 'Modalities', count: 2 },
  ];

  // Current active paginated dataset for table + bulk selection
  const currentListQuery =
    activeTab === 'colleges'
      ? colleges
      : activeTab === 'departments'
      ? departments
      : activeTab === 'programs'
      ? programs
      : null;

  const currentItems = currentListQuery?.data?.items || [];
  const currentPagination = currentListQuery?.data?.pagination;
  const currentEntityType =
    activeTab === 'colleges' ? 'college' : activeTab === 'departments' ? 'department' : 'program';

  function getRowId(row) {
    if (activeTab === 'colleges') return row.collegeId;
    if (activeTab === 'departments') return row.departmentId;
    return row.programId;
  }

  function toggleRowSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectPage() {
    const pageIds = currentItems.map(getRowId);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pageIds.slice(0, 100));
    }
  }

  const isMutating =
    mutations.createCollege.isPending ||
    mutations.updateCollege.isPending ||
    mutations.statusCollege.isPending ||
    mutations.createDepartment.isPending ||
    mutations.updateDepartment.isPending ||
    mutations.statusDepartment.isPending ||
    mutations.createProgram.isPending ||
    mutations.updateProgram.isPending ||
    mutations.statusProgram.isPending ||
    mutations.bulkStatus.isPending;

  async function handleFormSubmit(payload) {
    setModalError(null);
    try {
      const { mode, entityType, initial } = formDialog;
      if (entityType === 'college') {
        if (mode === 'create') {
          await mutations.createCollege.mutateAsync(payload);
          setToast({ tone: 'success', message: 'College created.' });
        } else {
          await mutations.updateCollege.mutateAsync({
            collegeId: initial.collegeId ?? initial.id,
            payload,
          });
          setToast({ tone: 'success', message: 'College updated.' });
        }
      } else if (entityType === 'department') {
        if (mode === 'create') {
          await mutations.createDepartment.mutateAsync(payload);
          setToast({ tone: 'success', message: 'Department created.' });
        } else {
          await mutations.updateDepartment.mutateAsync({
            departmentId: initial.departmentId ?? initial.id,
            payload,
          });
          setToast({ tone: 'success', message: 'Department updated.' });
        }
      } else if (entityType === 'program') {
        if (mode === 'create') {
          await mutations.createProgram.mutateAsync(payload);
          setToast({ tone: 'success', message: 'Program created.' });
        } else {
          await mutations.updateProgram.mutateAsync({
            programId: initial.programId ?? initial.id,
            payload,
          });
          setToast({ tone: 'success', message: 'Program updated.' });
        }
      }
      setFormDialog(null);
    } catch (err) {
      setModalError(err.message);
    }
  }

  async function handleStatusConfirm(reason) {
    setModalError(null);
    try {
      const { isBulk, entityType, id, ids, nextStatus } = statusDialog;
      const payload = { status: nextStatus, ...(reason ? { reason } : {}) };
      if (isBulk) {
        const res = await mutations.bulkStatus.mutateAsync({
          entityType,
          ids,
          ...payload,
        });
        setSelectedIds([]);
        setToast({
          tone: 'success',
          message: `Updated ${res.updatedCount} ${entityType}(s) to ${nextStatus}.`,
        });
      } else if (entityType === 'college') {
        await mutations.statusCollege.mutateAsync({ collegeId: id, payload });
        setToast({ tone: 'success', message: `College marked ${nextStatus.toLowerCase()}.` });
      } else if (entityType === 'department') {
        await mutations.statusDepartment.mutateAsync({ departmentId: id, payload });
        setToast({ tone: 'success', message: `Department marked ${nextStatus.toLowerCase()}.` });
      } else {
        await mutations.statusProgram.mutateAsync({ programId: id, payload });
        setToast({ tone: 'success', message: `Program marked ${nextStatus.toLowerCase()}.` });
      }
      setStatusDialog(null);
    } catch (err) {
      setModalError(err.message);
    }
  }

  function triggerExport(tabOverride = null) {
    const tab = tabOverride || activeTab;
    const params = { tab };
    if (tab !== 'full') {
      if (q) params.q = q;
      if (status !== 'ALL') params.status = status;
      if (tab === 'colleges' && campus !== 'ALL') params.campus = campus;
      if ((tab === 'departments' || tab === 'programs') && collegeId !== 'ALL') params.collegeId = collegeId;
      if (tab === 'programs') {
        if (departmentId !== 'ALL') params.departmentId = departmentId;
        if (level !== 'ALL') params.level = level;
        if (modality !== 'ALL') params.modality = modality;
      }
      if (health) params.health = health;
    }
    const url = getAcademicExportUrl(params);
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setToast({ tone: 'info', message: 'Export started and logged to audit trail.' });
  }

  // Table column definitions (max 7 columns per tab)
  const collegeColumns = [
    {
      key: '_select',
      label: '',
      sortable: false,
      render: (r) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            ariaLabel={`Select ${r.name}`}
            checked={selectedIds.includes(r.collegeId)}
            onChange={() => toggleRowSelect(r.collegeId)}
          />
        </div>
      ),
    },
    {
      key: 'name',
      label: 'College / School',
      render: (r) => {
        const typeBadge = UNIT_TYPE_BADGE[r.unitType] || UNIT_TYPE_BADGE.COLLEGE;
        return (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-bold text-brand-text">{r.code}</span>
              <span className="truncate font-semibold text-ink">{r.name}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-ink-muted">{typeBadge.label}</div>
          </div>
        );
      },
    },
    {
      key: 'campus',
      label: 'Campus',
      render: (r) => <span className="text-ink-muted">{r.campus}</span>,
    },
    {
      key: 'collegeAdminName',
      label: 'College admin',
      render: (r) =>
        r.collegeAdminName ? (
          <span className="font-medium text-ink">{r.collegeAdminName}</span>
        ) : (
          <StatusBadge tone="warning" label="Unassigned" />
        ),
    },
    {
      key: 'counts',
      label: 'Structure',
      sortable: false,
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {r.departmentCount} depts · {r.programCount} progs · {r.studentCount} stud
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
    {
      key: 'actions',
      label: 'Actions',
      render: (r) => (
        <EntityRowActions
          label={r.name}
          status={r.status}
          onView={() => setSelectedEntity({ entityType: 'college', id: r.collegeId })}
          onEdit={() => {
            setModalError(null);
            setFormDialog({ mode: 'edit', entityType: 'college', initial: r });
          }}
          onToggleStatus={() => {
            setModalError(null);
            setStatusDialog({
              isBulk: false,
              entityType: 'college',
              id: r.collegeId,
              name: r.name,
              nextStatus: r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
              linkedCounts: {
                departments: r.departmentCount,
                programs: r.programCount,
                students: r.studentCount,
                offices: r.officeCount,
              },
            });
          }}
        />
      ),
    },
  ];

  const departmentColumns = [
    {
      key: '_select',
      label: '',
      sortable: false,
      render: (r) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            ariaLabel={`Select ${r.name}`}
            checked={selectedIds.includes(r.departmentId)}
            onChange={() => toggleRowSelect(r.departmentId)}
          />
        </div>
      ),
    },
    {
      key: 'name',
      label: 'Department',
      render: (r) => <span className="font-semibold text-ink">{r.name}</span>,
    },
    {
      key: 'collegeName',
      label: 'College',
      render: (r) => (
        <div className="min-w-0">
          <span className="font-mono text-xs font-semibold text-brand-text">{r.collegeCode}</span>
          <span className="ml-1.5 text-xs text-ink-muted">{r.collegeName}</span>
        </div>
      ),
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
    {
      key: 'actions',
      label: 'Actions',
      render: (r) => (
        <EntityRowActions
          label={r.name}
          status={r.status}
          onView={() => setSelectedEntity({ entityType: 'department', id: r.departmentId })}
          onEdit={() => {
            setModalError(null);
            setFormDialog({ mode: 'edit', entityType: 'department', initial: r });
          }}
          onToggleStatus={() => {
            setModalError(null);
            setStatusDialog({
              isBulk: false,
              entityType: 'department',
              id: r.departmentId,
              name: r.name,
              nextStatus: r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
              linkedCounts: {
                programs: r.programCount,
                students: r.studentCount,
                offices: r.officeCount,
              },
            });
          }}
        />
      ),
    },
  ];

  const programColumns = [
    {
      key: '_select',
      label: '',
      sortable: false,
      render: (r) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            ariaLabel={`Select ${r.name}`}
            checked={selectedIds.includes(r.programId)}
            onChange={() => toggleRowSelect(r.programId)}
          />
        </div>
      ),
    },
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
      key: 'collegeName',
      label: 'College / Dept',
      render: (r) => (
        <div className="min-w-0">
          <span className="font-mono text-xs font-semibold text-brand-text">{r.collegeCode}</span>
          {r.departmentName && (
            <div className="truncate text-xs text-ink-muted">{r.departmentName}</div>
          )}
        </div>
      ),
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
    {
      key: 'actions',
      label: 'Actions',
      render: (r) => (
        <EntityRowActions
          label={r.name}
          status={r.status}
          onView={() => setSelectedEntity({ entityType: 'program', id: r.programId })}
          onEdit={() => {
            setModalError(null);
            setFormDialog({ mode: 'edit', entityType: 'program', initial: r });
          }}
          onToggleStatus={() => {
            setModalError(null);
            setStatusDialog({
              isBulk: false,
              entityType: 'program',
              id: r.programId,
              name: r.name,
              nextStatus: r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
              linkedCounts: { students: r.studentCount },
            });
          }}
        />
      ),
    },
  ];

  // Dynamic FilterBar selects per active tab
  const filterSelects = useMemo(() => {
    const selects = [];
    if (viewMode === 'table' && activeTab === 'colleges') {
      selects.push({
        id: 'as-filter-campus',
        ariaLabel: 'Filter by campus',
        value: campus,
        onChange: (v) => {
          setCampus(v);
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All campuses' },
          ...campusOptions.map((c) => ({ value: c, label: c })),
        ],
      });
    }
    if (viewMode === 'table' && (activeTab === 'departments' || activeTab === 'programs')) {
      selects.push({
        id: 'as-filter-college',
        ariaLabel: 'Filter by college',
        value: collegeId,
        onChange: (v) => {
          setCollegeId(v);
          setDepartmentId('ALL');
          setPage(1);
        },
        options: [
          { value: 'ALL', label: 'All colleges' },
          ...collegeOptions.map((c) => ({ value: String(c.collegeId), label: c.code })),
        ],
      });
    }
    if (viewMode === 'table' && activeTab === 'programs') {
      if (collegeId !== 'ALL') {
        selects.push({
          id: 'as-filter-dept',
          ariaLabel: 'Filter by department',
          value: departmentId,
          onChange: (v) => {
            setDepartmentId(v);
            setPage(1);
          },
          options: [
            { value: 'ALL', label: 'All departments' },
            ...(filterDeptsQuery.data?.items || []).map((d) => ({
              value: String(d.departmentId),
              label: d.name,
            })),
          ],
        });
      }
      selects.push({
        id: 'as-filter-level',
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
        id: 'as-filter-modality',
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
        id: 'as-filter-status',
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
  }, [
    viewMode,
    activeTab,
    campus,
    campusOptions,
    collegeId,
    collegeOptions,
    departmentId,
    filterDeptsQuery.data,
    level,
    modality,
    status,
  ]);

  const hasActiveFilters =
    Boolean(q) ||
    campus !== 'ALL' ||
    collegeId !== 'ALL' ||
    departmentId !== 'ALL' ||
    level !== 'ALL' ||
    modality !== 'ALL' ||
    status !== 'ALL' ||
    Boolean(health);

  const importDataset = IMPORT_DATASET_BY_TAB[activeTab] || 'COLLEGES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic structure"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Academic structure' }]}
        subtitle="Manage colleges, departments, programs, and controlled study modalities."
        actions={
          <>
            <Link
              to="/admin/colleges"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              <Icons.Building2 aria-hidden="true" className="h-3.5 w-3.5" />
              Colleges view
            </Link>
            <Button variant="secondary" size="sm" onClick={() => triggerExport('full')}>
              <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
              Export full
            </Button>
            <Link
              to={`/admin/import?dataset=${importDataset}`}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              <Icons.Upload aria-hidden="true" className="h-3.5 w-3.5" />
              Import
            </Link>
            <div className="relative">
              <Button
                variant="primary"
                size="sm"
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                onClick={() => setAddMenuOpen((v) => !v)}
              >
                <Icons.PlusCircle aria-hidden="true" className="h-3.5 w-3.5" />
                Add
                <Icons.ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              </Button>
              <Popover open={addMenuOpen} onClose={() => setAddMenuOpen(false)} className="w-48 p-1.5">
                <div role="menu" className="space-y-0.5 text-xs">
                  {[
                    { type: 'college', label: 'Add college / school', icon: Icons.Building2 },
                    { type: 'department', label: 'Add department', icon: Icons.GitBranch },
                    { type: 'program', label: 'Add program', icon: Icons.GraduationCap },
                  ].map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={item.type}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAddMenuOpen(false);
                          setModalError(null);
                          setFormDialog({ mode: 'create', entityType: item.type, initial: null });
                        }}
                        className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle"
                      >
                        <ItemIcon aria-hidden="true" className="h-3.5 w-3.5 text-brand-text" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </Popover>
            </div>
          </>
        }
      />

      {overview.error && (
        <ErrorState message={overview.error.message} onRetry={overview.refetch} />
      )}

      {/* Row 1: 4 KPI Cards */}
      <section aria-label="Academic structure metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overview.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiCardSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Colleges & Schools"
              value={kpis?.collegesTotal ?? 0}
              hint={`${kpis?.collegesActive ?? 0} active units`}
              accent="cobalt"
              icon="Building2"
            />
            <KpiCard
              label="Departments"
              value={kpis?.departmentsTotal ?? 0}
              hint={`${kpis?.departmentsActive ?? 0} active departments`}
              accent="sky"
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
              label="Active Students"
              value={kpis?.studentsTotal ?? 0}
              hint={`${kpis?.regularStudents ?? 0} regular · ${kpis?.eveningStudents ?? 0} evening`}
              accent="amber"
              icon="Users"
            />
          </>
        )}
      </section>

      {/* Row 2: Students by College Bar + Modality Split Donut */}
      <section aria-label="Academic structure analytics" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <BarChartCard
            title="Students by college"
            titleNote="(active students)"
            subtitle="Top active academic units by enrolled student accounts."
            data={barData}
            xKey="code"
            yKey="students"
            labelKey="name"
            yUnit=""
            yDomain={[0, barMax]}
            yTicks={barTicks}
            isLoading={overview.isLoading}
            emptyTitle="No student enrollment counts"
            emptyDescription="Student distribution appears once students are linked to colleges."
          />
        </div>
        <div className="lg:col-span-4">
          <DonutCard
            title="Students by modality"
            subtitle="Active accounts by workflow modality"
            centerValue={String(kpis?.studentsTotal ?? 0)}
            centerLabel="Students"
            valueUnit=""
            data={donutData}
            isLoading={overview.isLoading}
            emptyTitle="No student modality data"
            emptyDescription="Modality split appears once students are assigned."
          />
        </div>
      </section>

      {/* Row 3: Data Health Strip */}
      {dataHealth && (
        <section
          aria-label="Academic structure data health"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-3 shadow-card"
        >
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
            <Icons.ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-brand-text" />
            Data health
          </span>
          <HealthChip
            label="Colleges without admin"
            count={dataHealth.collegesWithoutAdmin}
            active={activeTab === 'colleges' && health === 'NO_ADMIN'}
            onClick={() => applyHealthFilter('colleges', 'NO_ADMIN')}
          />
          <HealthChip
            label="Departments with no programs"
            count={dataHealth.departmentsWithoutPrograms}
            active={activeTab === 'departments' && health === 'NO_PROGRAMS'}
            onClick={() => applyHealthFilter('departments', 'NO_PROGRAMS')}
          />
          <HealthChip
            label="Programs with no students"
            count={dataHealth.programsWithoutStudents}
            active={activeTab === 'programs' && health === 'NO_STUDENTS'}
            onClick={() => applyHealthFilter('programs', 'NO_STUDENTS')}
          />
          <HealthChip
            label="Inactive items"
            count={dataHealth.inactiveTotal}
            tone="neutral"
            active={status === 'INACTIVE' && !health}
            onClick={() =>
              applyHealthFilter(activeTab === 'modalities' ? 'colleges' : activeTab, null, 'INACTIVE')
            }
          />
          {(health || status === 'INACTIVE') && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto text-xs font-semibold text-brand-text hover:underline"
            >
              Clear filter
            </button>
          )}
        </section>
      )}

      {/* Row 4: Main Explorer Card (Tabs + Table / Hierarchy Tree Toggle) */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0 flex-1">
            {viewMode === 'table' ? (
              <Tabs
                items={tabItems}
                activeKey={activeTab}
                onChange={switchTab}
                ariaLabel="Academic structure entities"
              />
            ) : (
              <div className="py-1.5">
                <h2 className="text-sm font-bold text-ink">Hierarchy tree</h2>
                <p className="text-xs text-ink-muted">
                  College → Departments → Programs. Click any node for details.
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

        {/* FilterBar (for Table tabs except Modalities, and for Hierarchy Tree) */}
        {(viewMode === 'tree' || activeTab !== 'modalities') && (
          <div className="mt-4">
            <FilterBar
              ariaLabel="Filter academic structure"
              searchValue={q}
              onSearchChange={(val) => {
                setQ(val);
                setPage(1);
              }}
              searchPlaceholder={
                viewMode === 'tree'
                  ? 'Search colleges, departments, or programs…'
                  : `Search ${activeTab}…`
              }
              selects={filterSelects}
              hasActiveFilters={hasActiveFilters}
              onReset={resetFilters}
              onExport={viewMode === 'table' ? () => triggerExport(activeTab) : null}
            />
          </div>
        )}

        {/* Bulk action bar */}
        {viewMode === 'table' && activeTab !== 'modalities' && selectedIds.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand-soft px-4 py-2.5 text-xs">
            <span className="font-bold text-brand-text">
              {selectedIds.length} {currentEntityType}(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setModalError(null);
                  setStatusDialog({
                    isBulk: true,
                    entityType: currentEntityType,
                    ids: selectedIds,
                    nextStatus: 'ACTIVE',
                  });
                }}
              >
                Activate
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setModalError(null);
                  setStatusDialog({
                    isBulk: true,
                    entityType: currentEntityType,
                    ids: selectedIds,
                    nextStatus: 'INACTIVE',
                  });
                }}
              >
                Deactivate
              </Button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2 font-semibold text-ink-muted hover:text-ink"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* CONTENT: HIERARCHY TREE VIEW */}
        {viewMode === 'tree' && (
          <div className="mt-4 space-y-2.5">
            {tree.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : tree.error ? (
              <ErrorState message={tree.error.message} onRetry={tree.refetch} />
            ) : (tree.data?.items || []).length === 0 ? (
              <EmptyState
                title="No matching hierarchy nodes"
                description="Clear filters or register a new college."
              />
            ) : (
              (tree.data?.items || []).map((col) => {
                const expanded = Boolean(expandedColleges[col.collegeId]);
                return (
                  <div
                    key={col.collegeId}
                    className="rounded-xl border border-border bg-surface-subtle/30"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${col.name}`}
                          onClick={() =>
                            setExpandedColleges((prev) => ({
                              ...prev,
                              [col.collegeId]: !prev[col.collegeId],
                            }))
                          }
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink"
                        >
                          {expanded ? (
                            <Icons.ChevronDown aria-hidden="true" className="h-4 w-4" />
                          ) : (
                            <Icons.ChevronRight aria-hidden="true" className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedEntity({ entityType: 'college', id: col.collegeId })}
                          className="min-w-0 text-left hover:underline"
                        >
                          <span className="font-mono text-xs font-bold text-brand-text">{col.code}</span>
                          <span className="ml-2 font-semibold text-ink">{col.name}</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted tabular-nums">
                        <span>{col.departmentCount} depts</span>
                        <span>·</span>
                        <span>{col.programCount} progs</span>
                        <span>·</span>
                        <span>{col.studentCount} stud</span>
                        <StatusBadge
                          tone={col.status === 'ACTIVE' ? 'success' : 'neutral'}
                          label={col.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                        />
                      </div>
                    </div>

                    {expanded && (
                      <div className="space-y-2 border-t border-border px-4 py-3 pl-9">
                        {col.departments.map((dept) => (
                          <div key={dept.departmentId} className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedEntity({ entityType: 'department', id: dept.departmentId })
                                }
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
                                    onClick={() =>
                                      setSelectedEntity({ entityType: 'program', id: prog.programId })
                                    }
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
                        {col.directPrograms.length > 0 && (
                          <div className="space-y-1 pt-1">
                            <p className="text-[11px] font-semibold text-ink-muted">College-level programs</p>
                            <div className="flex flex-wrap gap-1.5">
                              {col.directPrograms.slice(0, 12).map((prog) => (
                                <button
                                  key={prog.programId}
                                  type="button"
                                  onClick={() =>
                                    setSelectedEntity({ entityType: 'program', id: prog.programId })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:border-brand/40 hover:text-brand-text"
                                >
                                  <span>{prog.name}</span>
                                  <span className="text-ink-subtle">
                                    ({prog.level === 'GRADUATE' ? 'Grad' : 'UG'})
                                  </span>
                                </button>
                              ))}
                              {col.directPrograms.length > 12 && (
                                <span className="self-center text-[11px] text-ink-subtle">
                                  +{col.directPrograms.length - 12} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                        {col.departments.length === 0 && col.directPrograms.length === 0 && (
                          <p className="text-xs text-ink-subtle">No departments or programs yet.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* CONTENT: ENTITY TABLE TABS (COLLEGES / DEPARTMENTS / PROGRAMS) */}
        {viewMode === 'table' && activeTab !== 'modalities' && (
          <div className="mt-4 space-y-3">
            {currentItems.length > 0 && (
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>
                  Showing <strong className="text-ink tabular-nums">{currentItems.length}</strong> of{' '}
                  <strong className="text-ink tabular-nums">{currentPagination?.total ?? 0}</strong>{' '}
                  {activeTab}
                </span>
                <button
                  type="button"
                  onClick={toggleSelectPage}
                  className="font-semibold text-brand-text hover:underline"
                >
                  {selectedIds.length === currentItems.length ? 'Deselect page' : 'Select page'}
                </button>
              </div>
            )}

            <DataTable
              columns={
                activeTab === 'colleges'
                  ? collegeColumns
                  : activeTab === 'departments'
                  ? departmentColumns
                  : programColumns
              }
              rows={currentItems}
              rowKey={getRowId}
              loading={Boolean(currentListQuery?.isLoading)}
              error={currentListQuery?.error?.message}
              onRetry={currentListQuery?.refetch}
              sortable
              mobileMode="scroll"
              onRowClick={(r) => setSelectedEntity({ entityType: currentEntityType, id: getRowId(r) })}
              emptyTitle={`No matching ${activeTab}`}
              emptyDescription="Clear filters or add a new record above."
            />

            {currentPagination && currentPagination.totalPages > 1 && (
              <Pagination
                page={currentPagination.page}
                totalPages={currentPagination.totalPages}
                total={currentPagination.total}
                onPageChange={(next) => {
                  setPage(next);
                  setSelectedIds([]);
                }}
              />
            )}
          </div>
        )}

        {/* CONTENT: TAB 4 — MODALITIES (STRICTLY READ-ONLY CONTROLLED REFERENCE DATA) */}
        {viewMode === 'table' && activeTab === 'modalities' && (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <InfoBanner tone="info">
                  Controlled university reference data mapped to clearance forms (BR-021). Read-only.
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
              <>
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
                          <p className="text-[11px] text-ink-muted">Active programs</p>
                          <p className="text-lg font-bold text-ink tabular-nums">{mod.programCount}</p>
                        </div>
                        <div className="rounded-xl border border-border bg-surface px-3 py-2">
                          <p className="text-[11px] text-ink-muted">Enrolled students</p>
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

                {(modalities.data?.deliveryModalities || []).length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      Verified AAU delivery modalities
                    </h3>
                    <DataTable
                      columns={[
                        {
                          key: 'label',
                          label: 'Delivery modality',
                          render: (r) => (
                            <div>
                              <span className="font-semibold text-ink">{r.label}</span>
                              <span className="ml-2 font-mono text-[11px] text-ink-subtle">{r.code}</span>
                            </div>
                          ),
                        },
                        {
                          key: 'legacyModality',
                          label: 'Clearance routing',
                          render: (r) => (
                            <StatusBadge
                              tone={r.legacyModality === 'EVENING' ? 'info' : 'neutral'}
                              label={r.legacyModality === 'EVENING' ? 'Evening' : 'Regular'}
                            />
                          ),
                        },
                        {
                          key: 'programCount',
                          label: 'Active offerings',
                          render: (r) => <span className="font-semibold text-ink tabular-nums">{r.programCount}</span>,
                        },
                        {
                          key: 'studentCount',
                          label: 'Tagged students',
                          render: (r) => <span className="text-ink-muted tabular-nums">{r.studentCount}</span>,
                        },
                        {
                          key: 'verificationStatus',
                          label: 'Source status',
                          render: (r) => (
                            <StatusBadge
                              tone={
                                r.verificationStatus === 'OFFICIALLY_VERIFIED' ||
                                r.verificationStatus === 'VERIFIED'
                                  ? 'success'
                                  : 'warning'
                              }
                              label={
                                r.verificationStatus === 'OFFICIALLY_VERIFIED'
                                  ? 'Verified'
                                  : r.verificationStatus || 'Verified'
                              }
                            />
                          ),
                        },
                      ]}
                      rows={modalities.data.deliveryModalities}
                      rowKey={(r) => r.code}
                      mobileMode="scroll"
                      emptyTitle="No delivery modalities recorded"
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Card>

      {/* Detail Slide-over Drawer */}
      <AcademicEntityDrawer
        open={Boolean(selectedEntity)}
        detailQuery={detail}
        onClose={() => setSelectedEntity(null)}
        onEdit={(entity) => {
          setModalError(null);
          setFormDialog({
            mode: 'edit',
            entityType: entity.entityType,
            initial: entity,
          });
        }}
        onToggleStatus={(entity) => {
          setModalError(null);
          setStatusDialog({
            isBulk: false,
            entityType: entity.entityType,
            id: entity.id,
            name: entity.name,
            nextStatus: entity.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
            linkedCounts: entity.counts,
          });
        }}
      />

      {/* Create / Edit Dialog */}
      <AcademicEntityFormDialog
        open={Boolean(formDialog)}
        mode={formDialog?.mode}
        entityType={formDialog?.entityType}
        initial={formDialog?.initial}
        colleges={collegeOptions}
        saving={isMutating}
        error={modalError}
        onClose={() => setFormDialog(null)}
        onSubmit={handleFormSubmit}
      />

      {/* Activate / Deactivate Dialog (Single & Bulk) */}
      <AcademicStatusDialog
        open={Boolean(statusDialog)}
        isBulk={Boolean(statusDialog?.isBulk)}
        entityType={statusDialog?.entityType}
        targetName={statusDialog?.name}
        count={statusDialog?.ids?.length || 1}
        linkedCounts={statusDialog?.linkedCounts}
        nextStatus={statusDialog?.nextStatus}
        saving={isMutating}
        error={modalError}
        onClose={() => setStatusDialog(null)}
        onConfirm={handleStatusConfirm}
      />

      <Toast
        message={toast?.message}
        tone={toast?.tone}
        onClose={() => setToast(null)}
      />
    </div>
  );
}
