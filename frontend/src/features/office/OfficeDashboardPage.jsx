import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bar,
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
} from '../../design-system/components/index.js';
import { useOfficeDashboardData } from '../../hooks/useOfficeDashboardData.js';
import { DASHBOARD_DATE_PRESETS, useDashboardFilters } from '../../hooks/useDashboardFilters.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

/**
 * Work-queue-first Approving Officer Dashboard (UI-04 / UI-05 / UI-06).
 * Primary focus: "Clearance requests awaiting action" at the top, tailored to the
 * officer's office type and strictly respecting sequential gating (BR-028, BR-050).
 */
export function OfficeDashboardPage() {
  const { t } = useTranslation();
  const filters = useDashboardFilters();
  const {
    office,
    profile,
    isRegistrar,
    isCampusPolice,
    counts,
    kpis,
    queueTasks,
    scopeBreakdown,
    workloadSeries,
    calendarEvents,
    isLoading,
    error,
    refetch,
  } = useOfficeDashboardData(filters.apiParams);

  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  const queueColumns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/office/tasks/${r.taskId}`}
          className="font-mono text-xs font-semibold text-brand-text hover:underline"
        >
          {r.referenceNo}
        </Link>
      ),
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.studentName}</p>
          <p className="text-xs text-ink-subtle">{r.studentNumber}</p>
        </div>
      ),
    },
    { key: 'formName', label: 'Form' },
    {
      key: 'displayState',
      label: 'Status',
      render: (r) => (
        <StatusBadge
          tone={statusTone(r.displayState)}
          label={t(`status.${r.displayState}`, r.displayState)}
        />
      ),
    },
    {
      key: 'activatedAt',
      label: 'In queue since',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.activatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Action',
      align: 'right',
      render: (r) =>
        r.isGated ? (
          <Link
            to={`/office/tasks/${r.taskId}`}
            className="inline-flex min-h-[34px] items-center rounded-xl border border-border-strong bg-surface-subtle px-3 py-1 text-xs font-semibold text-ink-muted transition hover:text-ink"
          >
            Inspect (waiting)
          </Link>
        ) : (
          <Link
            to={`/office/tasks/${r.taskId}`}
            className="inline-flex min-h-[34px] items-center rounded-xl bg-brand px-3 py-1 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            Review &amp; decide
          </Link>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={office?.title || 'Office Dashboard'}
        breadcrumbs={[{ label: 'Home', to: '/office' }, { label: 'Work Queue' }]}
        subtitle={profile.subtitle}
        statusPills={
          office ? (
            <StatusBadge
              tone={office.scopeType === 'CROSS_COLLEGE' ? 'info' : 'neutral'}
              label={
                office.scopeType === 'CROSS_COLLEGE'
                  ? 'Cross-college clearing office'
                  : 'College clearing office'
              }
            />
          ) : null
        }
        actions={
          <>
            {isRegistrar && (
              <Link
                to="/office/records"
                className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
              >
                Completed records
              </Link>
            )}
            {isCampusPolice && (
              <Link
                to="/office/access-log"
                className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
              >
                My access log
              </Link>
            )}
            <Link
              to="/office/tasks"
              className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              Open full queue
            </Link>
          </>
        }
      />

      {/* PRIMARY ELEMENT (FIRST & LARGEST): Clearance requests awaiting action */}
      <Card
        title={profile.queueTitle}
        subtitle={profile.queueSubtitle}
        action={
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={(counts?.pending ?? 0) > 0 ? 'warning' : 'success'}
              label={`${counts?.pending ?? 0} awaiting action`}
            />
            <Link to="/office/tasks" className="text-xs font-semibold text-brand-text hover:underline">
              View all tasks
            </Link>
          </div>
        }
        className="hover:shadow-card-hover"
      >
        {isRegistrar && (counts?.waiting ?? 0) > 0 && (
          <div className="mb-4">
            <InfoBanner
              compact
              tone="info"
              title="Sequential gating active (BR-028, BR-050)"
              details={`${counts.waiting} request(s) are still waiting on earlier offices and cannot be approved until every mandatory preceding stage clears.`}
            >
              {counts.waiting} request(s) waiting on earlier offices before approval.
            </InfoBanner>
          </div>
        )}

        <DataTable
          columns={queueColumns}
          rows={queueTasks}
          rowKey={(r) => r.taskId}
          loading={isLoading}
          searchable
          searchPlaceholder="Search reference, student, or form…"
          searchAriaLabel="Search awaiting clearance requests"
          searchKeys={['referenceNo', 'studentName', 'studentNumber', 'formName', 'displayState']}
          sortable
          defaultSortKey="activatedAt"
          pageSize={6}
          mobileMode="scroll"
          emptyTitle="Queue is clear"
          emptyDescription="There are no pending clearance tasks awaiting your review right now."
        />
      </Card>

      {/* SECONDARY ROW 1: Period Filter + 4 Office-Tailored KPIs */}
      <FilterBar
        ariaLabel="Office workload period filter"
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

      <section aria-label="Office queue metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => <KpiCardSkeleton key={idx} />)
            : kpis.map((kpi) => {
                let linkProps = {};
                if (kpi.id === 'pending') {
                  linkProps = {
                    to: '/office/tasks',
                    query: { tab: 'PENDING' },
                    ariaLabel: `View ${kpi.label} (${kpi.value})`,
                  };
                } else if (kpi.id === 'overdue') {
                  linkProps = {
                    to: '/office/tasks',
                    query: { tab: 'OVERDUE' },
                    ariaLabel: `View ${kpi.label} (${kpi.value})`,
                  };
                } else if (kpi.id === 'resubmitted') {
                  linkProps = {
                    to: '/office/tasks',
                    query: { tab: 'RESUBMITTED' },
                    ariaLabel: `View ${kpi.label} (${kpi.value})`,
                  };
                } else if (kpi.id === 'waiting') {
                  linkProps = {
                    to: '/office/tasks',
                    query: { tab: 'WAITING' },
                    ariaLabel: `View ${kpi.label} (${kpi.value})`,
                  };
                } else if (kpi.id === 'decided') {
                  linkProps = {
                    to: '/office/tasks',
                    query: { tab: 'DECIDED', ...filters.apiParams },
                    ariaLabel: `View ${kpi.label} (${kpi.value})`,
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

      {/* SECONDARY ROW 2: Workload Trend (+ Kennedy Dual-Scope KEN-01) & Office Deadlines */}
      <section
        aria-label="Office workload and deadlines"
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        <div className="space-y-4 lg:col-span-7">
          {scopeBreakdown && (
            <Card
              title="Dual-scope queue breakdown (KEN-01)"
              subtitle="Local 6 Kilo vs. cross-college queues (FR-047, FR-048)."
            >
              <div className="space-y-3">
                <Bar
                  label="Local (6 Kilo — UG & Evening)"
                  value={scopeBreakdown.local}
                  max={Math.max(counts?.pending || 1, 1)}
                  tone="primary"
                />
                <Bar
                  label="Cross-college (All AAU — Grad & Lost ID)"
                  value={scopeBreakdown.crossCollege}
                  max={Math.max(counts?.pending || 1, 1)}
                  tone="warning"
                />
              </div>
            </Card>
          )}

          <LineChartCard
            title="Office Workload Over Time"
            subtitle={`Received vs. decided tasks · ${office?.title || 'Office'}`}
            badgeText={
              (counts?.overdue ?? 0) > 0
                ? `${counts.overdue} overdue task(s) in queue`
                : 'Queue turnaround on track'
            }
            data={workloadSeries}
            xKey="label"
            yKey="cleared"
            yLabel="Decided"
            yUnit=""
            yDomain={[0, 'auto']}
            yTicks={null}
            secondaryMetrics={[{ key: 'received', label: 'Received' }]}
            emptyTitle="No workload activity"
            emptyDescription="No tasks were received or decided by this office in the selected window."
            isLoading={isLoading}
          />
        </div>

        <div className="lg:col-span-5">
          <CalendarWidget
            title="Office Deadlines"
            badge={profile.deadlineBadge}
            ariaLabel="Office deadlines calendar"
            events={calendarEvents}
            emptyText="Select a highlighted date to inspect office deadlines."
            isLoading={isLoading}
          />
        </div>
      </section>
    </div>
  );
}
