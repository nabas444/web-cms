import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icons } from '../../design-system/icons.js';
import {
  BarChartCard,
  CalendarWidget,
  Card,
  DataTable,
  DonutCard,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  StatusBadge,
  downloadCsv,
} from '../../design-system/components/index.js';
import { CAMPUS_OPTIONS, useDashboardData } from '../../hooks/useDashboardData.js';

function getDefaultCustomDates() {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 14);
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  return { customStart: fmt(start), customEnd: fmt(end) };
}

const DEFAULT_FILTERS = {
  dateRange: '30d',
  ...getDefaultCustomDates(),
  campus: 'ALL',
  college: 'ALL',
};

const STATUS_PRIORITY = {
  Pending: 0,
  Approved: 1,
  Rejected: 2,
};

const STATUS_SELECT_STYLES = {
  Pending: 'border-status-warning-border bg-status-warning-bg text-status-warning-text',
  Approved: 'border-status-success-border bg-status-success-bg text-status-success-text',
  Rejected: 'border-status-danger-border bg-status-danger-bg text-status-danger-text',
};

export function AdminDashboardPage() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const {
    kpis,
    topColleges,
    overallApprovalRate,
    approvalSplit,
    usageSeries,
    usageDeltaPct,
    approvals,
    health,
    calendarEvents,
    availableColleges,
    isLoading,
    error,
    refetch,
    updateApprovalStatus,
  } = useDashboardData(filters);

  const pendingCount = useMemo(
    () => approvals.filter((r) => r.status === 'Pending').length,
    [approvals]
  );

  const hasActiveFilters =
    filters.dateRange !== '30d' || filters.campus !== 'ALL' || filters.college !== 'ALL';

  function handleResetFilters() {
    setFilters(DEFAULT_FILTERS);
  }

  function handleExportSummary() {
    downloadCsv(
      'aau-admin-overview-summary.csv',
      [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
        { key: 'trend', label: 'Trend' },
        { key: 'scope', label: 'Filter Scope' },
      ],
      kpis.map((k) => ({
        metric: k.label,
        value: k.value,
        trend: `${k.trendDirection === 'up' ? '+' : '-'}${k.trendPct}% ${k.trendLabel}`,
        scope: `${filters.dateRange} | ${filters.campus} | ${filters.college}`,
      }))
    );
  }

  const approvalColumns = useMemo(
    () => [
      {
        key: 'serial',
        label: 'S.No',
        sortable: false,
        render: (_, idx) => (
          <span className="font-semibold text-ink-muted tabular-nums">
            {String(idx + 1).padStart(2, '0')}
          </span>
        ),
      },
      {
        key: 'username',
        label: 'Username',
        render: (row) => (
          <div>
            <p className="font-semibold text-ink">{row.username}</p>
            <p className="text-[11px] text-ink-subtle">{row.roleRequested}</p>
          </div>
        ),
      },
      {
        key: 'userId',
        label: 'User ID',
        render: (row) => (
          <span className="font-mono text-[11.5px] font-medium text-ink-muted">{row.userId}</span>
        ),
      },
      {
        key: 'campus',
        label: 'Campus',
        render: (row) => <span className="text-ink-muted">{row.campus}</span>,
      },
      {
        key: 'college',
        label: 'College',
        render: (row) => (
          <span className="block max-w-[160px] truncate text-ink" title={row.college}>
            {row.collegeCode}
          </span>
        ),
      },
      {
        key: 'status',
        label: 'Status',
        render: (row) => (
          <select
            aria-label={`Change approval status for ${row.username}`}
            value={row.status}
            onChange={(e) => updateApprovalStatus(row.id, e.target.value)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-brand/40 ${
              STATUS_SELECT_STYLES[row.status] || STATUS_SELECT_STYLES.Pending
            }`}
          >
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        ),
      },
      {
        key: 'actions',
        label: 'Actions',
        align: 'right',
        sortable: false,
        render: (row) => (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => updateApprovalStatus(row.id, 'Approved')}
              disabled={row.status === 'Approved'}
              aria-label={`Approve ${row.username}`}
              title="Approve request"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-strong bg-surface text-status-success-text transition hover:border-status-success-border hover:bg-status-success-bg disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-disabled disabled:text-ink-disabled"
            >
              <Icons.Check aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => updateApprovalStatus(row.id, 'Rejected')}
              disabled={row.status === 'Rejected'}
              aria-label={`Reject ${row.username}`}
              title="Reject request"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border-strong bg-surface text-status-danger-text transition hover:border-status-danger-border hover:bg-status-danger-bg disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-disabled disabled:text-ink-disabled"
            >
              <Icons.X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [updateApprovalStatus]
  );

  if (error) {
    return <ErrorState message={error.message} onRetry={refetch} />;
  }

  return (
    <div className="space-y-6">
      {/* Unified PageHeader: Title + Breadcrumb + Live Platform Health Pills */}
      <PageHeader
        title="Overview"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Overview' }]}
        statusPills={
          health && (
            <div
              aria-label="Platform service health"
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-ink-muted shadow-sm">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-success" />
                <span>DB:</span>
                <strong className="font-semibold text-ink">{health.database}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-ink-muted shadow-sm">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-brand" />
                <span>Email:</span>
                <strong className="font-semibold text-ink">{health.emailAdapter}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-ink-muted shadow-sm">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    health.aiConfigured ? 'bg-status-success' : 'bg-status-neutral'
                  }`}
                />
                <span>AI Search:</span>
                <strong className="font-semibold text-ink">
                  {health.aiConfigured ? 'Ready' : 'Standby'}
                </strong>
              </span>
            </div>
          )
        }
      />

      {/* Unified FilterBar */}
      <FilterBar
        ariaLabel="Dashboard analytics filters"
        dateRange={filters.dateRange}
        onDateRangeChange={(dateRange) => setFilters({ ...filters, dateRange })}
        customStart={filters.customStart}
        customEnd={filters.customEnd}
        onCustomStartChange={(customStart) => setFilters({ ...filters, customStart })}
        onCustomEndChange={(customEnd) => setFilters({ ...filters, customEnd })}
        selects={[
          {
            id: 'dashboard-campus-filter',
            ariaLabel: 'Filter by Campus',
            value: filters.campus,
            onChange: (campus) => setFilters({ ...filters, campus, college: 'ALL' }),
            options: [
              { value: 'ALL', label: 'All Campuses' },
              ...CAMPUS_OPTIONS.map((c) => ({ value: c, label: c })),
            ],
          },
          {
            id: 'dashboard-college-filter',
            ariaLabel: 'Filter by College',
            value: filters.college,
            onChange: (college) => setFilters({ ...filters, college }),
            options: [
              { value: 'ALL', label: 'All Colleges' },
              ...availableColleges.map((c) => ({
                value: c.code,
                label: `${c.shortName} — ${c.campus}`,
              })),
            ],
          },
        ]}
        hasActiveFilters={hasActiveFilters}
        onReset={handleResetFilters}
        onExport={handleExportSummary}
      />

      {/* Row 1: 4 KPI Cards */}
      <section aria-label="Key performance indicators">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => <KpiCardSkeleton key={idx} />)
            : kpis.map((kpi) => (
                <KpiCard
                  key={kpi.id}
                  label={kpi.label}
                  value={kpi.value}
                  trendPct={kpi.trendPct}
                  trendDirection={kpi.trendDirection}
                  trendLabel={kpi.trendLabel}
                  accent={kpi.accent}
                  icon={kpi.icon}
                />
              ))}
        </div>
      </section>

      {/* Row 2: 3 Shared Charts (6 + 3 + 3) */}
      <section
        aria-label="Clearance analytics charts"
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-6">
          <BarChartCard
            title="Top 5 College Performance"
            titleNote="(in Percentage %)"
            subtitle="On-time sequential clearance completion across AAU colleges"
            data={topColleges}
            xKey="shortName"
            yKey="completionRate"
            labelKey="name"
            exportFilename="aau-top-college-performance.csv"
            exportColumns={[
              { key: 'code', label: 'College Code' },
              { key: 'name', label: 'College' },
              { key: 'campus', label: 'Campus' },
              { key: 'completionRate', label: 'Completion Rate (%)' },
              { key: 'completedCount', label: 'Completed Clearances' },
            ]}
            emptyTitle="No college performance records"
            emptyDescription="Adjust the date range or campus filter to inspect college completion percentages."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <DonutCard
            title="Overall Clearance Rate"
            subtitle="Regular vs Evening & Grad"
            centerValue={`${overallApprovalRate}%`}
            centerLabel="Cleared"
            data={approvalSplit}
            exportFilename="aau-overall-clearance-rate.csv"
            exportColumns={[
              { key: 'name', label: 'Modality' },
              { key: 'value', label: 'Share (%)' },
            ]}
            emptyTitle="No modality data"
            emptyDescription="Select a valid date window to view breakdown."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <LineChartCard
            title="Portal & AI Usage"
            subtitle="Workflow & assistant demand"
            badgeText={`↑ ${usageDeltaPct}% higher than last month`}
            data={usageSeries}
            xKey="label"
            yKey="usagePct"
            yLabel="Activity Index"
            secondaryMetrics={[
              { key: 'clearanceVolume', label: 'Clearances' },
              { key: 'aiQueries', label: 'AI Queries' },
            ]}
            exportFilename="aau-portal-usage-trend.csv"
            exportColumns={[
              { key: 'label', label: 'Period' },
              { key: 'usagePct', label: 'Portal Activity (%)' },
              { key: 'clearanceVolume', label: 'Clearance Requests' },
              { key: 'aiQueries', label: 'AI Assistant Queries' },
            ]}
            emptyTitle="No usage activity"
            emptyDescription="Widen your date window to view activity."
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* Row 3: Pending Admin Approval (Shared DataTable) + Shared CalendarWidget */}
      <section aria-label="Approvals and schedule" className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <Card
            title="Pending Admin Approval"
            action={<StatusBadge tone="warning" label={`${pendingCount} pending`} />}
            className="h-full hover:shadow-card-hover"
          >
            <DataTable
              columns={approvalColumns}
              rows={approvals}
              rowKey={(r) => r.id}
              loading={isLoading}
              searchable
              searchPlaceholder="Search admin or ID…"
              searchAriaLabel="Search pending admin approvals"
              searchKeys={['username', 'userId', 'campus', 'college', 'roleRequested', 'status']}
              statusFilterKey="status"
              statusAriaLabel="Filter approvals by status"
              statusOptions={[
                { value: 'Pending', label: 'Pending' },
                { value: 'Approved', label: 'Approved' },
                { value: 'Rejected', label: 'Rejected' },
              ]}
              sortable
              defaultSortKey="status"
              defaultSortDir="asc"
              sortComparator={(a, b, key, dir) => {
                if (key !== 'status') return null;
                const aRank = STATUS_PRIORITY[a.status] ?? 99;
                const bRank = STATUS_PRIORITY[b.status] ?? 99;
                if (aRank !== bRank) return dir === 'asc' ? aRank - bRank : bRank - aRank;
                return a.id - b.id;
              }}
              pageSize={5}
              mobileMode="scroll"
              exportFilename="aau-pending-admin-approvals.csv"
              exportColumns={[
                { key: 'userId', label: 'User ID' },
                { key: 'username', label: 'Username' },
                { key: 'roleRequested', label: 'Requested Role' },
                { key: 'campus', label: 'Campus' },
                { key: 'college', label: 'College' },
                { key: 'status', label: 'Status' },
              ]}
              emptyTitle="No matching admin requests"
              emptyDescription="Try clearing your search query or status filter."
            />
          </Card>
        </div>

        <div className="xl:col-span-4">
          <CalendarWidget
            title="Calendar"
            badge="AAU Cycle"
            events={calendarEvents}
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* Governance Boundary & Quick System Admin Actions (FR-017, DC-24) */}
      <InfoBanner
        tone="info"
        title="System Governance Boundary (FR-017)"
        details="System Administrators configure colleges, roles, workflows, settings, imports, and AI knowledge documents using aggregate metrics only — never viewing or deciding individual student clearance requests."
        actions={
          <>
            <Link
              to="/admin/colleges"
              className="inline-flex min-h-[34px] items-center rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              Manage colleges
            </Link>
            <Link
              to="/admin/workflows"
              className="inline-flex min-h-[34px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Form workflows
            </Link>
            <Link
              to="/admin/ai-knowledge"
              className="inline-flex min-h-[34px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              AI Knowledge Docs
            </Link>
          </>
        }
      >
        Aggregate-only configuration view — individual student requests are never visible.
      </InfoBanner>
    </div>
  );
}
