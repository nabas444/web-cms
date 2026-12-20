import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChartCard,
  CalendarWidget,
  DonutCard,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  downloadCsv,
} from '../../design-system/components/index.js';
import { useDashboardData } from '../../hooks/useDashboardData.js';
import { DASHBOARD_DATE_PRESETS, useDashboardFilters } from '../../hooks/useDashboardFilters.js';

function formatUsageBadge(trend) {
  if (!trend || !trend.trendLabel || trend.trendState === 'none') return undefined;
  if (trend.trendState === 'new') return `New ${trend.trendLabel}`;
  if (trend.trendState === 'flat') return `No change ${trend.trendLabel}`;
  if (typeof trend.trendPct === 'number') {
    const arrow = trend.trendDirection === 'down' ? '↓' : '↑';
    return `${arrow} ${trend.trendPct}% ${trend.trendLabel}`;
  }
  return undefined;
}

export function AdminDashboardPage() {
  const filters = useDashboardFilters({ includeScope: true });
  const {
    period,
    filterOptions,
    kpis,
    topColleges,
    overallApprovalRate,
    approvalSplit,
    usageSeries,
    usageTrend,
    health,
    calendarEvents,
    isLoading,
    error,
    refetch,
  } = useDashboardData(filters.apiParams);

  const visibleColleges = useMemo(() => {
    if (filters.campus === 'ALL') return filterOptions.colleges;
    return filterOptions.colleges.filter((c) => c.campus === filters.campus);
  }, [filterOptions.colleges, filters.campus]);

  function handleExportSummary() {
    downloadCsv(
      'aau-admin-overview-summary.csv',
      [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
        { key: 'period', label: 'Period' },
        { key: 'scope', label: 'Scope' },
      ],
      kpis.map((k) => ({
        metric: k.label,
        value: k.value,
        period: period?.from && period?.to ? `${period.from} to ${period.to}` : period?.dateRange || '30d',
        scope: `${filters.campus} | ${filters.collegeId}`,
      }))
    );
  }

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

      {/* Server-Backed FilterBar (URL-synced, validated custom Apply, live Campus & College options) */}
      <FilterBar
        ariaLabel="Dashboard analytics filters"
        dateRange={filters.uiRange}
        datePresets={DASHBOARD_DATE_PRESETS}
        onDateRangeChange={filters.setDateRange}
        customStart={filters.draftFrom}
        customEnd={filters.draftTo}
        onCustomStartChange={filters.setDraftFrom}
        onCustomEndChange={filters.setDraftTo}
        onApplyCustom={filters.applyCustomRange}
        customApplyDisabled={filters.customApplyDisabled}
        customError={filters.customError}
        selects={[
          {
            id: 'dashboard-campus-filter',
            ariaLabel: 'Filter by Campus',
            value: filters.campus,
            onChange: filters.setCampus,
            options: [
              { value: 'ALL', label: 'All Campuses' },
              ...filterOptions.campuses.map((c) => ({ value: c, label: c })),
            ],
          },
          {
            id: 'dashboard-college-filter',
            ariaLabel: 'Filter by College',
            value: filters.collegeId,
            onChange: filters.setCollegeId,
            options: [
              { value: 'ALL', label: 'All Colleges' },
              ...visibleColleges.map((c) => ({
                value: String(c.collegeId),
                label: `${c.code} — ${c.campus}`,
              })),
            ],
          },
        ]}
        hasActiveFilters={filters.hasActiveFilters}
        onReset={filters.resetFilters}
        onExport={handleExportSummary}
      />

      {/* Row 1: 4 Live DB-Backed KPI Cards (FR-017: Completed Clearances stays non-clickable) */}
      <section aria-label="Key performance indicators">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => <KpiCardSkeleton key={idx} />)
            : kpis.map((kpi) => {
                let linkProps = {};
                if (kpi.id === 'colleges') {
                  linkProps = {
                    to: '/admin/colleges',
                    query: { status: 'ACTIVE', campus: filters.campus },
                    ariaLabel: `View all active colleges (${kpi.value})`,
                  };
                } else if (kpi.id === 'ai-docs') {
                  linkProps = {
                    to: '/admin/ai-knowledge',
                    query: { indexingStatus: 'INDEXED' },
                    ariaLabel: `View indexed AI knowledge documents (${kpi.value})`,
                  };
                } else if (kpi.id === 'completed-clearances') {
                  linkProps = {
                    to: '/admin/clearance-summary',
                    query: {
                      ...filters.apiParams,
                      campus: filters.campus,
                      collegeId: filters.collegeId,
                    },
                    ariaLabel: `View completed clearances summary (${kpi.value})`,
                  };
                } else if (kpi.id === 'admins-officers') {
                  linkProps = {
                    to: '/admin/users',
                    query: {
                      scope: 'staff',
                      status: 'ACTIVE',
                      campus: filters.campus,
                      collegeId: filters.collegeId,
                    },
                    ariaLabel: `View active admins and officers (${kpi.value})`,
                  };
                }
                return (
                  <KpiCard
                    key={kpi.id}
                    label={kpi.label}
                    value={kpi.value}
                    hint={kpi.hint}
                    trendPct={kpi.trendPct}
                    trendDirection={kpi.trendDirection}
                    trendState={kpi.trendState}
                    trendLabel={kpi.trendLabel}
                    accent={kpi.accent}
                    icon={kpi.icon}
                    {...linkProps}
                  />
                );
              })}
        </div>
      </section>

      {/* Row 2: 3 Live DB-Driven Charts (6 + 3 + 3) */}
      <section
        aria-label="Clearance analytics charts"
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-6">
          <BarChartCard
            title="Top 5 College Performance"
            titleNote="(in Percentage %)"
            subtitle="Sequential clearance completion across active colleges"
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
              { key: 'submittedCount', label: 'Submitted Clearances' },
            ]}
            emptyTitle="No college performance records"
            emptyDescription="No clearance requests were submitted or completed in the selected window."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <DonutCard
            title="Overall Clearance Rate"
            subtitle="Requests by clearance form"
            centerValue={overallApprovalRate !== null ? `${overallApprovalRate}%` : '—'}
            centerLabel="Cleared"
            valueUnit=""
            data={approvalSplit}
            exportFilename="aau-overall-clearance-rate.csv"
            exportColumns={[
              { key: 'name', label: 'Clearance Form' },
              { key: 'value', label: 'Requests' },
            ]}
            emptyTitle="No modality data"
            emptyDescription="No requests found in the selected period."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <LineChartCard
            title="Portal & AI Usage"
            subtitle="Submitted requests & AI queries"
            badgeText={formatUsageBadge(usageTrend)}
            data={usageSeries}
            xKey="label"
            yKey="totalActivity"
            yLabel="Total Activity"
            yUnit=""
            yDomain={[0, 'auto']}
            yTicks={null}
            secondaryMetrics={[
              { key: 'clearanceVolume', label: 'Clearances' },
              { key: 'aiQueries', label: 'AI Queries' },
            ]}
            exportFilename="aau-portal-usage-trend.csv"
            exportColumns={[
              { key: 'label', label: 'Period' },
              { key: 'totalActivity', label: 'Total Activity' },
              { key: 'clearanceVolume', label: 'Clearance Requests' },
              { key: 'aiQueries', label: 'AI Assistant Queries' },
            ]}
            emptyTitle="No usage activity"
            emptyDescription="No requests or AI queries recorded in this date window."
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* Row 3: Governance Boundary (FR-017) + Real Schedule Calendar */}
      <section
        aria-label="Governance and schedule"
        className="grid grid-cols-1 gap-4 xl:grid-cols-12"
      >
        <div className="xl:col-span-8">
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
                  to="/admin/users"
                  className="inline-flex min-h-[34px] items-center rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
                >
                  User management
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

        <div className="xl:col-span-4">
          <CalendarWidget
            title="Calendar"
            badge="AAU Cycle"
            events={calendarEvents}
            emptyText="No scheduled university deadlines or announcements on this date."
            isLoading={isLoading}
          />
        </div>
      </section>
    </div>
  );
}
