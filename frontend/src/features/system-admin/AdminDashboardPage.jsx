import { Link } from 'react-router-dom';
import {
  BarChartCard,
  CalendarWidget,
  DonutCard,
  ErrorState,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  downloadCsv,
} from '../../design-system/components/index.js';
import { Icons } from '../../design-system/icons.js';
import { useDashboardData } from '../../hooks/useDashboardData.js';

export function AdminDashboardPage() {
  const {
    kpis,
    topColleges,
    overallApprovalRate,
    approvalSplit,
    usageSeries,
    usageDeltaPct,
    health,
    calendarEvents,
    isLoading,
    error,
    refetch,
  } = useDashboardData();

  function handleExportSummary() {
    downloadCsv(
      'aau-admin-overview-summary.csv',
      [
        { key: 'metric', label: 'Metric' },
        { key: 'value', label: 'Value' },
        { key: 'note', label: 'Description' },
      ],
      kpis.map((k) => ({
        metric: k.label,
        value: k.value,
        note: k.hint || '',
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
        actions={
          <button
            type="button"
            onClick={handleExportSummary}
            disabled={isLoading || kpis.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        }
      />

      {/* Row 1: 4 Live DB-Backed KPI Cards */}
      <section aria-label="Key performance indicators">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => <KpiCardSkeleton key={idx} />)
            : kpis.map((kpi) => (
                <KpiCard
                  key={kpi.id}
                  label={kpi.label}
                  value={kpi.value}
                  hint={kpi.hint}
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
            subtitle="Sequential clearance completion across AAU colleges"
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
            emptyDescription="Completed clearance aggregates will appear here once requests finish."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <DonutCard
            title="Overall Clearance Rate"
            subtitle="Regular vs Evening & Grad"
            centerValue={overallApprovalRate !== null ? `${overallApprovalRate}%` : '—'}
            centerLabel="Cleared"
            data={approvalSplit}
            exportFilename="aau-overall-clearance-rate.csv"
            exportColumns={[
              { key: 'name', label: 'Modality' },
              { key: 'value', label: 'Share (%)' },
            ]}
            emptyTitle="No modality data"
            emptyDescription="Modality breakdown appears once clearance requests exist."
            isLoading={isLoading}
          />
        </div>
        <div className="lg:col-span-3">
          <LineChartCard
            title="Portal & AI Usage"
            subtitle="Workflow & assistant demand"
            badgeText={
              usageDeltaPct !== null
                ? `${usageDeltaPct >= 0 ? '↑' : '↓'} ${Math.abs(usageDeltaPct)}% vs previous period`
                : undefined
            }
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
            emptyDescription="Activity trends appear once clearance and assistant records are logged."
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* Row 3: Governance Boundary (FR-017) + Schedule Calendar */}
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
            emptyText="No scheduled events for the selected date."
            isLoading={isLoading}
          />
        </div>
      </section>
    </div>
  );
}
