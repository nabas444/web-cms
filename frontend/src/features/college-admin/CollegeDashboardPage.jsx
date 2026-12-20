import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChartCard,
  CalendarWidget,
  Card,
  DataTable,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  StatusBadge,
  Tabs,
} from '../../design-system/components/index.js';
import { useCollegeDashboardData } from '../../hooks/useCollegeDashboardData.js';
import { DASHBOARD_DATE_PRESETS, useDashboardFilters } from '../../hooks/useDashboardFilters.js';
import { formatDateTime } from '../shared/formatters.js';

/**
 * College Administrator Console (UI-03, BR-007, FR-017).
 * Strictly scoped to the administrator's own college. Never displays other colleges,
 * System Admin platform health panels, or Approve/Return controls.
 */
export function CollegeDashboardPage() {
  const [activeTab, setActiveTab] = useState('offices');
  const filters = useDashboardFilters();
  const {
    college,
    counts,
    kpis,
    officeProgressChart,
    officePerformance,
    recentRecords,
    requestTrend,
    calendarEvents,
    isLoading,
    error,
    refetch,
  } = useCollegeDashboardData(filters.apiParams);

  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const officeColumns = [
    {
      key: 'title',
      label: 'College Office',
      render: (r) => <span className="font-semibold text-ink">{r.title}</span>,
    },
    {
      key: 'pending',
      label: 'Pending',
      render: (r) => (
        <StatusBadge tone={r.pending > 0 ? 'warning' : 'neutral'} label={String(r.pending)} />
      ),
    },
    {
      key: 'overdue',
      label: 'Overdue',
      render: (r) => (
        <StatusBadge tone={r.overdue > 0 ? 'danger' : 'neutral'} label={String(r.overdue)} />
      ),
    },
    {
      key: 'approved',
      label: 'Approved',
      render: (r) => (
        <StatusBadge tone={r.approved > 0 ? 'success' : 'neutral'} label={String(r.approved)} />
      ),
    },
    {
      key: 'actions',
      label: 'Follow-up',
      align: 'right',
      render: (r) =>
        r.overdue > 0 ? (
          <Link
            to="/college/overdue"
            className="text-xs font-semibold text-brand-text hover:underline"
          >
            Review overdue
          </Link>
        ) : (
          <Link
            to="/college/requests"
            className="text-xs font-medium text-ink-muted hover:text-brand-text hover:underline"
          >
            Monitor queue
          </Link>
        ),
    },
  ];

  const recordColumns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/college/records/${r.recordId}`}
          className="font-mono text-xs font-semibold text-brand-text hover:underline"
        >
          {r.referenceNo}
        </Link>
      ),
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => <span className="font-medium text-ink">{r.studentName}</span>,
    },
    { key: 'formName', label: 'Form' },
    {
      key: 'recordState',
      label: 'Filing State',
      render: (r) => (
        <StatusBadge
          tone={r.recordState === 'FILED' ? 'success' : 'info'}
          label={r.recordState}
        />
      ),
    },
    {
      key: 'createdAt',
      label: 'Received',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={college ? `${college.name} (${college.code})` : 'College Console'}
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'College Console' }]}
        subtitle="College-scoped monitoring, escalation, and record filing."
        statusPills={
          college ? <StatusBadge tone="info" label={`${college.campus} Campus`} /> : null
        }
        actions={
          <>
            <Link
              to="/college/overdue"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Overdue tasks ({counts?.overdueTasks ?? 0})
            </Link>
            <Link
              to="/college/requests"
              className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              Monitor requests
            </Link>
          </>
        }
      />

      <InfoBanner
        tone="info"
        title="Supervisor role boundary (BR-007, FR-017)"
        details="College Administrators monitor requests, manage college offices and staff, send reminders, reassign stalled college tasks, and file completed records. You never approve or return clearance requests."
      >
        Monitor, remind, reassign, and file — never approve or return.
      </InfoBanner>

      <FilterBar
        ariaLabel="College dashboard period filter"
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
        hasActiveFilters={filters.hasActiveFilters}
        onReset={filters.resetFilters}
      />

      {/* Row 1: 4 Scoped College KPIs */}
      <section aria-label="College key metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => <KpiCardSkeleton key={idx} />)
            : kpis.map((kpi) => {
                let linkProps = {};
                if (kpi.id === 'in-review') {
                  linkProps = {
                    to: '/college/requests',
                    query: { tab: 'IN_REVIEW' },
                    ariaLabel: `View students in clearance (${kpi.value})`,
                  };
                } else if (kpi.id === 'overdue') {
                  linkProps = {
                    to: '/college/overdue',
                    ariaLabel: `View overdue tasks (${kpi.value})`,
                  };
                } else if (kpi.id === 'completed') {
                  linkProps = {
                    to: '/college/requests',
                    query: { tab: 'COMPLETED', ...filters.apiParams },
                    ariaLabel: `View completed clearances (${kpi.value})`,
                  };
                } else if (kpi.id === 'returned') {
                  linkProps = {
                    to: '/college/requests',
                    query: { tab: 'RETURNED' },
                    ariaLabel: `View returned requests (${kpi.value})`,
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

      {/* Row 2: 2 College-Focused Charts (7 cols + 5 cols) */}
      <section
        aria-label="College clearance analytics"
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-7">
          <BarChartCard
            title="Clearance Progress by Office"
            titleNote="(Approval %)"
            subtitle="Completion share across active offices in your college"
            data={officeProgressChart}
            xKey="shortName"
            yKey="completionRate"
            labelKey="name"
            exportFilename="college-office-progress.csv"
            exportColumns={[
              { key: 'name', label: 'Office' },
              { key: 'completionRate', label: 'Completion Rate (%)' },
              { key: 'completedCount', label: 'Approved' },
              { key: 'pending', label: 'Pending' },
              { key: 'overdue', label: 'Overdue' },
            ]}
            emptyTitle="No active college offices"
            emptyDescription="Create offices under College Offices to track completion rates."
            isLoading={isLoading}
          />
        </div>

        <div className="lg:col-span-5">
          <LineChartCard
            title="College Requests Over Time"
            subtitle="Submitted and completed requests in your college"
            badgeText={
              counts?.overdueTasks > 0
                ? `${counts.overdueTasks} overdue task(s) need follow-up`
                : 'All college offices within SLA'
            }
            data={requestTrend}
            xKey="label"
            yKey="completed"
            yLabel="Completed"
            yUnit=""
            yDomain={[0, 'auto']}
            yTicks={null}
            secondaryMetrics={[{ key: 'submitted', label: 'Submitted' }]}
            exportFilename="college-requests-trend.csv"
            exportColumns={[
              { key: 'label', label: 'Period' },
              { key: 'submitted', label: 'Submitted' },
              { key: 'completed', label: 'Completed' },
            ]}
            emptyTitle="No college request activity"
            emptyDescription="No requests were submitted or completed in the selected window."
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* Row 3: Primary Tabbed Supervision & Filing Queue (8 cols) + College Deadlines Calendar (4 cols) */}
      <section
        aria-label="Office queues, filing records, and deadlines"
        className="grid grid-cols-1 gap-4 xl:grid-cols-12"
      >
        <div className="xl:col-span-8">
          <Card
            title="College Supervision & Filing Queue"
            subtitle="Monitor office bottlenecks and file completed Registrar records."
            action={
              <Link
                to={activeTab === 'offices' ? '/college/offices' : '/college/records'}
                className="text-xs font-semibold text-brand-text hover:underline"
              >
                {activeTab === 'offices' ? 'Manage offices' : 'All completed records'}
              </Link>
            }
            className="h-full hover:shadow-card-hover"
          >
            <div className="space-y-4">
              <Tabs
                ariaLabel="Supervision queue views"
                activeKey={activeTab}
                onChange={setActiveTab}
                items={[
                  {
                    key: 'offices',
                    label: 'Office Queues',
                    count: officePerformance.length,
                  },
                  {
                    key: 'records',
                    label: 'New Records to File',
                    count: recentRecords.length,
                  },
                ]}
              />

              {activeTab === 'offices' ? (
                <DataTable
                  columns={officeColumns}
                  rows={officePerformance}
                  rowKey={(r) => r.officeId}
                  loading={isLoading}
                  searchable
                  searchPlaceholder="Search office name…"
                  searchAriaLabel="Search college offices"
                  searchKeys={['title']}
                  sortable
                  defaultSortKey="overdue"
                  defaultSortDir="desc"
                  pageSize={6}
                  exportFilename="college-office-queues.csv"
                  exportColumns={[
                    { key: 'title', label: 'Office' },
                    { key: 'pending', label: 'Pending' },
                    { key: 'overdue', label: 'Overdue' },
                    { key: 'approved', label: 'Approved' },
                  ]}
                  emptyTitle="No active offices"
                  emptyDescription="Create college offices from the Offices screen."
                />
              ) : (
                <DataTable
                  columns={recordColumns}
                  rows={recentRecords}
                  rowKey={(r) => r.recordId}
                  loading={isLoading}
                  searchable
                  searchPlaceholder="Search reference or student…"
                  searchAriaLabel="Search unfiled records"
                  searchKeys={['referenceNo', 'studentName', 'formName', 'recordState']}
                  sortable
                  defaultSortKey="createdAt"
                  defaultSortDir="desc"
                  pageSize={6}
                  exportFilename="college-new-records.csv"
                  emptyTitle="No unfiled records"
                  emptyDescription="Completed clearances from the Registrar will appear here for filing."
                />
              )}
            </div>
          </Card>
        </div>

        <div className="xl:col-span-4">
          <CalendarWidget
            title="College Deadlines"
            badge={college?.code || 'College'}
            ariaLabel="College clearance deadlines calendar"
            events={calendarEvents}
            emptyText="Select a highlighted date to inspect college filing and handover deadlines."
            isLoading={isLoading}
          />
        </div>
      </section>
    </div>
  );
}
