import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listColleges } from '../../api/endpoints/admin.js';
import {
  getGlobalAuditDetail,
  getGlobalAuditExportUrl,
  getGlobalAuditOverview,
  listGlobalAudit,
} from '../../api/endpoints/audit.js';
import { Icons } from '../../design-system/icons.js';
import {
  Card,
  DataTable,
  Drawer,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  Pagination,
  Skeleton,
  StatusBadge,
  Tabs,
  Toast,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const ROLE_OPTIONS = [
  { value: 'ALL', label: 'All roles' },
  { value: 'ROLE_SYSTEM_ADMIN', label: 'System Admin' },
  { value: 'ROLE_COLLEGE_ADMIN', label: 'College Admin' },
  { value: 'ROLE_STUDENT', label: 'Student' },
  { value: 'ROLE_REGISTRAR_OFFICER', label: 'Registrar Officer' },
  { value: 'ROLE_LIBRARY_OFFICER', label: 'Library Officer' },
  { value: 'ROLE_DEPARTMENT_OFFICER', label: 'Department Officer' },
  { value: 'ROLE_FINANCE_OFFICER', label: 'Finance Officer' },
  { value: 'ROLE_CAMPUS_POLICE_OFFICER', label: 'Campus Police' },
];

const OUTCOME_OPTIONS = [
  { value: 'ALL', label: 'All outcomes' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'FAILED', label: 'Failed' },
];

const AUDIT_TABS = [
  { key: 'global', label: 'Global activity' },
  { key: 'signins', label: 'Sign-ins' },
  { key: 'changes', label: 'Changes' },
  { key: 'mine', label: 'My activity' },
];

const DATE_PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'custom', label: 'Custom' },
];

function JsonBlock({ title, data }) {
  if (!data || (typeof data === 'object' && Object.keys(data).length === 0)) return null;
  return (
    <div>
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">{title}</h3>
      <pre className="max-h-48 overflow-auto rounded-xl border border-border bg-surface-subtle p-3 font-mono text-[11px] text-ink">
        {JSON.stringify(data, null, 2)}
      </pre>
    </div>
  );
}

/**
 * System Admin Global Audit Log (/admin/audit).
 * Append-only & read-only. Logs GLOBAL_AUDIT_VIEWED once per session and GLOBAL_AUDIT_EXPORTED on every export.
 */
export function AdminAuditPage() {
  const [activeTab, setActiveTab] = useState('global');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('ALL');
  const [collegeId, setCollegeId] = useState('ALL');
  const [outcome, setOutcome] = useState('ALL');
  const [dateRange, setDateRange] = useState('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [page, setPage] = useState(1);
  const [selectedAuditId, setSelectedAuditId] = useState(null);
  const [toast, setToast] = useState(null);

  const overviewQuery = useQuery({
    queryKey: ['admin-audit-overview'],
    queryFn: getGlobalAuditOverview,
  });

  const collegesQuery = useQuery({
    queryKey: ['admin-colleges'],
    queryFn: listColleges,
  });

  const listParams = useMemo(
    () => ({
      tab: activeTab,
      q,
      role,
      collegeId,
      outcome,
      dateRange: dateRange === 'custom' ? undefined : dateRange,
      from: dateRange === 'custom' ? customStart : undefined,
      to: dateRange === 'custom' ? customEnd : undefined,
      page,
      pageSize: 25,
    }),
    [activeTab, q, role, collegeId, outcome, dateRange, customStart, customEnd, page]
  );

  const listQuery = useQuery({
    queryKey: ['admin-audit-list', listParams],
    queryFn: () => listGlobalAudit(listParams),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-audit-detail', selectedAuditId],
    queryFn: () => getGlobalAuditDetail(selectedAuditId),
    enabled: Boolean(selectedAuditId),
  });

  const kpis = overviewQuery.data?.kpis;
  const series = useMemo(
    () => overviewQuery.data?.charts?.signInsOverTime || [],
    [overviewQuery.data?.charts?.signInsOverTime]
  );
  const chartMax = useMemo(() => {
    const m = series.reduce((acc, r) => Math.max(acc, r.signIns || 0, r.failedSignIns || 0), 0);
    return m <= 4 ? 4 : Math.ceil(m / 2) * 2;
  }, [series]);
  const chartTicks = useMemo(() => [0, Math.round(chartMax / 2), chartMax], [chartMax]);

  const items = listQuery.data?.items || [];
  const pagination = listQuery.data?.pagination;
  const colleges = collegesQuery.data || [];

  function resetFilters() {
    setQ('');
    setRole('ALL');
    setCollegeId('ALL');
    setOutcome('ALL');
    setDateRange('30d');
    setCustomStart('');
    setCustomEnd('');
    setPage(1);
  }

  function handleExport() {
    const url = getGlobalAuditExportUrl({
      tab: activeTab,
      q,
      role,
      collegeId,
      outcome,
      dateRange: dateRange === 'custom' ? undefined : dateRange,
      from: dateRange === 'custom' ? customStart : undefined,
      to: dateRange === 'custom' ? customEnd : undefined,
    });
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setToast({ tone: 'info', message: 'Audit export started and recorded in the ledger.' });
  }

  const columns = [
    {
      key: 'occurredAt',
      label: 'Time',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.occurredAt)}
        </span>
      ),
    },
    {
      key: 'actorName',
      label: 'Actor',
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate font-semibold text-ink">{r.actorName}</div>
          <div className="text-[11px] text-ink-subtle">
            {r.collegeCode}
            {r.maskedIp ? ` · ${r.maskedIp}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'label',
      label: 'Event',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={r.tone || 'info'} label={r.label} />
          {r.outcome === 'FAILED' && <StatusBadge tone="danger" label="Failed" />}
        </div>
      ),
    },
    {
      key: 'browserSummary',
      label: 'Device / Scope',
      sortable: false,
      render: (r) => (
        <span className="text-xs text-ink-muted">
          {r.browserSummary || r.entityType}
        </span>
      ),
    },
    {
      key: 'summary',
      label: 'Summary',
      sortable: false,
      render: (r) => (
        <span className="block max-w-xs truncate text-xs text-ink-muted" title={r.summary || ''}>
          {r.summary || r.auditRef}
        </span>
      ),
    },
  ];

  const hasFilters =
    Boolean(q) || role !== 'ALL' || collegeId !== 'ALL' || outcome !== 'ALL' || dateRange !== '30d';

  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Global audit log"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Audit log' }]}
        subtitle="University-wide sign-ins, administrative changes, and clearance events."
        statusPills={<StatusBadge tone="info" label="Permanent append-only ledger" />}
      />

      <InfoBanner tone="info">
        Permanent append-only ledger — audit records cannot be edited or deleted.
      </InfoBanner>

      {overviewQuery.error && (
        <ErrorState message={overviewQuery.error.message} onRetry={overviewQuery.refetch} />
      )}

      {/* Row 1: 4 KPI Cards */}
      <section aria-label="Audit overview metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {overviewQuery.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <KpiCardSkeleton key={i} />)
        ) : (
          <>
            <KpiCard
              label="Sign-ins today"
              value={kpis?.signInsToday ?? 0}
              hint="Successful AAU sessions"
              accent="cobalt"
              icon="ShieldCheck"
            />
            <KpiCard
              label="Failed sign-ins"
              value={kpis?.failedSignInsToday ?? 0}
              hint="Blocked or rejected today"
              accent={kpis?.failedSignInsToday > 0 ? 'amber' : 'sky'}
              icon="AlertTriangle"
            />
            <KpiCard
              label="Active users"
              value={kpis?.activeUsersToday ?? 0}
              hint="Distinct accounts today"
              accent="emerald"
              icon="Users"
            />
            <KpiCard
              label="Changes today"
              value={kpis?.changesToday ?? 0}
              hint="Creates, edits, status & exports"
              accent="indigo"
              icon="BookOpen"
            />
          </>
        )}
      </section>

      {/* Row 2: Sign-ins Over Time Chart */}
      <LineChartCard
        title="Sign-ins over time"
        subtitle="Daily successful and failed sign-in attempts (last 14 days)."
        data={series}
        xKey="label"
        yKey="signIns"
        yLabel="Sign-ins"
        yUnit=""
        yDomain={[0, chartMax]}
        yTicks={chartTicks}
        secondaryMetrics={[{ key: 'failedSignIns', label: 'Failed attempts' }]}
        isLoading={overviewQuery.isLoading}
        emptyTitle="No sign-in events yet"
        emptyDescription="Authentication activity will chart here automatically."
      />

      {/* Row 3: Tabs + Server-Side FilterBar + Audit Table */}
      <Card>
        <Tabs
          items={AUDIT_TABS}
          activeKey={activeTab}
          onChange={(next) => {
            setActiveTab(next);
            setPage(1);
          }}
          ariaLabel="Global audit sections"
        />

        <div className="mt-4">
          <FilterBar
            ariaLabel="Filter global audit log"
            dateRange={dateRange}
            datePresets={DATE_PRESETS}
            onDateRangeChange={(v) => {
              setDateRange(v);
              setPage(1);
            }}
            customStart={customStart}
            customEnd={customEnd}
            onCustomStartChange={(v) => {
              setCustomStart(v);
              setPage(1);
            }}
            onCustomEndChange={(v) => {
              setCustomEnd(v);
              setPage(1);
            }}
            searchValue={q}
            onSearchChange={(val) => {
              setQ(val);
              setPage(1);
            }}
            searchPlaceholder="Search actor name, email, or ref…"
            selects={[
              {
                id: 'audit-filter-role',
                ariaLabel: 'Filter by role',
                value: role,
                onChange: (v) => {
                  setRole(v);
                  setPage(1);
                },
                options: ROLE_OPTIONS,
              },
              {
                id: 'audit-filter-college',
                ariaLabel: 'Filter by college',
                value: collegeId,
                onChange: (v) => {
                  setCollegeId(v);
                  setPage(1);
                },
                options: [
                  { value: 'ALL', label: 'All scopes' },
                  ...colleges.map((c) => ({ value: String(c.collegeId), label: c.code })),
                ],
              },
              {
                id: 'audit-filter-outcome',
                ariaLabel: 'Filter by outcome',
                value: outcome,
                onChange: (v) => {
                  setOutcome(v);
                  setPage(1);
                },
                options: OUTCOME_OPTIONS,
              },
            ]}
            hasActiveFilters={hasFilters}
            onReset={resetFilters}
            onExport={handleExport}
            exportLabel="Export CSV"
          />
        </div>

        <div className="mt-4 space-y-3">
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(r) => r.auditId}
            loading={listQuery.isLoading}
            error={listQuery.error?.message}
            onRetry={listQuery.refetch}
            sortable
            mobileMode="scroll"
            onRowClick={(r) => setSelectedAuditId(r.auditId)}
            emptyTitle="No matching audit events"
            emptyDescription="Adjust filters or date range to inspect ledger entries."
          />

          {pagination && pagination.totalPages > 1 && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              onPageChange={setPage}
            />
          )}
        </div>
      </Card>

      {/* Read-Only Event Detail Slide-Over Drawer */}
      <Drawer
        open={Boolean(selectedAuditId)}
        title={detail?.label || 'Audit event details'}
        subtitle={detail?.auditRef || null}
        onClose={() => setSelectedAuditId(null)}
      >
        {detailQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : detailQuery.error ? (
          <ErrorState message={detailQuery.error.message} onRetry={detailQuery.refetch} />
        ) : detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={detail.tone || 'info'} label={detail.label} />
              <StatusBadge
                tone={detail.outcome === 'FAILED' ? 'danger' : 'success'}
                label={detail.outcome === 'FAILED' ? 'Failed' : 'Success'}
              />
              <StatusBadge tone="neutral" label={detail.collegeCode} />
            </div>

            <dl className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-surface-subtle/50 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-ink-subtle">Actor</dt>
                <dd className="mt-0.5 font-semibold text-ink break-words">{detail.actorName}</dd>
                {detail.actorEmail && <dd className="text-ink-muted break-all">{detail.actorEmail}</dd>}
              </div>
              <div>
                <dt className="text-ink-subtle">Timestamp</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {formatDateTime(detail.occurredAt)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Role</dt>
                <dd className="mt-0.5 font-medium text-ink">{detail.actorRoleCode || '—'}</dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Target</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {detail.entityType}
                  {detail.referenceNo ? ` · ${detail.referenceNo}` : detail.entityId ? ` #${detail.entityId}` : ''}
                </dd>
              </div>
              {detail.browserSummary && (
                <div>
                  <dt className="text-ink-subtle">Device / Browser</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-ink">
                    <Icons.Monitor aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                    {detail.browserSummary}
                  </dd>
                </div>
              )}
              {detail.maskedIp && (
                <div>
                  <dt className="text-ink-subtle">Masked IP</dt>
                  <dd className="mt-0.5 font-mono font-medium text-ink">{detail.maskedIp}</dd>
                </div>
              )}
            </dl>

            {detail.reason && (
              <div className="rounded-xl border border-border bg-surface-subtle/40 px-3.5 py-2.5 text-xs">
                <p className="font-semibold text-ink">Reason / Result</p>
                <p className="mt-0.5 text-ink-muted">{detail.reason}</p>
              </div>
            )}

            <JsonBlock title="Before" data={detail.before} />
            <JsonBlock title="After" data={detail.after} />
            {!detail.before && !detail.after && <JsonBlock title="Event details" data={detail.detail} />}
          </div>
        ) : null}
      </Drawer>

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}
