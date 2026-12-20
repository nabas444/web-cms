import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getAdminClearanceSummary } from '../../api/endpoints/admin.js';
import {
  DASHBOARD_DATE_PRESETS,
  useDashboardFilters,
} from '../../hooks/useDashboardFilters.js';
import { Icons } from '../../design-system/icons.js';
import {
  ActiveFilterChips,
  BarChartCard,
  Button,
  Card,
  DataTable,
  DonutCard,
  EmptyState,
  ErrorState,
  FilterBar,
  KpiCard,
  KpiCardSkeleton,
  LineChartCard,
  PageHeader,
  StatusBadge,
} from '../../design-system/components/index.js';

function formatPeriodChipLabel(apiParams) {
  const dr = apiParams.dateRange || '30d';
  if (dr === '7d') return 'Period: Last 7 days';
  if (dr === '30d') return 'Period: Last 30 days';
  if (dr === 'custom' && apiParams.from && apiParams.to) {
    return `Period: ${apiParams.from} to ${apiParams.to}`;
  }
  return null;
}

/**
 * Aggregate-only completed clearances summary for System Admin.
 * Shows counts grouped by college, form type, and month — never student PII or individual requests.
 */
export function AdminClearanceSummaryPage() {
  const filters = useDashboardFilters({ includeScope: true });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-clearance-summary', filters.apiParams],
    queryFn: ({ signal }) => getAdminClearanceSummary(filters.apiParams, { signal }),
    staleTime: 30_000,
    retry: 1,
  });

  const filterOptions = data?.filterOptions || { campuses: [], colleges: [] };
  const visibleColleges = useMemo(() => {
    if (filters.campus === 'ALL') return filterOptions.colleges;
    return filterOptions.colleges.filter((c) => c.campus === filters.campus);
  }, [filterOptions.colleges, filters.campus]);

  const totalCompleted = Number(data?.totalCompleted ?? 0);
  const byCollege = useMemo(() => data?.byCollege || [], [data?.byCollege]);
  const byFormType = useMemo(() => data?.byFormType || [], [data?.byFormType]);
  const byMonth = useMemo(() => data?.byMonth || [], [data?.byMonth]);

  const activeChips = useMemo(() => {
    const chips = [];
    const periodLabel = formatPeriodChipLabel(filters.apiParams);
    if (periodLabel) {
      chips.push({
        key: 'dateRange',
        label: periodLabel,
        onRemove: () => filters.setDateRange('all'),
      });
    }
    if (filters.campus !== 'ALL') {
      chips.push({
        key: 'campus',
        label: `Campus: ${filters.campus}`,
        onRemove: () => filters.setCampus('ALL'),
      });
    }
    if (filters.collegeId !== 'ALL') {
      const col = filterOptions.colleges.find(
        (c) => String(c.collegeId) === String(filters.collegeId)
      );
      chips.push({
        key: 'collegeId',
        label: `College: ${col ? col.code : filters.collegeId}`,
        onRemove: () => filters.setCollegeId('ALL'),
      });
    }
    return chips;
  }, [filters, filterOptions.colleges]);

  const collegeChartData = useMemo(
    () =>
      byCollege.map((c) => ({
        shortName: c.code,
        name: c.name,
        campus: c.campus,
        completedCount: c.completedCount,
        sharePct: c.sharePct,
      })),
    [byCollege]
  );

  const formDonutData = useMemo(
    () =>
      byFormType.map((f) => ({
        name: f.name,
        value: f.completedCount,
      })),
    [byFormType]
  );

  const monthLineData = useMemo(
    () =>
      byMonth.map((m) => ({
        label: m.label,
        completed: m.completedCount,
        month: m.month,
      })),
    [byMonth]
  );

  const collegeColumns = [
    {
      key: 'code',
      label: 'College',
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.name}</p>
          <p className="text-xs text-ink-muted">{r.code}</p>
        </div>
      ),
    },
    {
      key: 'campus',
      label: 'Campus',
      sortable: true,
      render: (r) => <StatusBadge tone="neutral" label={r.campus || '—'} />,
    },
    {
      key: 'completedCount',
      label: 'Completed',
      sortable: true,
      align: 'right',
      render: (r) => (
        <span className="font-bold text-ink tabular-nums">{r.completedCount}</span>
      ),
    },
    {
      key: 'sharePct',
      label: 'Share',
      sortable: true,
      align: 'right',
      render: (r) => (
        <span className="text-ink-muted tabular-nums">{r.sharePct}%</span>
      ),
    },
  ];

  const handleClearAll = () => {
    filters.setDateRange('all');
    filters.setCampus('ALL');
    filters.setCollegeId('ALL');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Completed Clearances Summary"
        breadcrumbs={[
          { label: 'Home', to: '/admin' },
          { label: 'Overview', to: '/admin' },
          { label: 'Completed Clearances Summary' },
        ]}
        subtitle="Counts only. Individual student records are not shown."
        actions={
          <Link
            to="/admin"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <Icons.ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to overview
          </Link>
        }
      />

      <FilterBar
        ariaLabel="Completed clearances summary filters"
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
            id: 'summary-campus-filter',
            ariaLabel: 'Filter by Campus',
            value: filters.campus,
            onChange: filters.setCampus,
            options: [
              { value: 'ALL', label: 'All Campuses' },
              ...filterOptions.campuses.map((c) => ({ value: c, label: c })),
            ],
          },
          {
            id: 'summary-college-filter',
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
      />

      <ActiveFilterChips chips={activeChips} onClearAll={handleClearAll} />

      {isError && (
        <ErrorState
          title="Could not load clearance summary"
          description={error?.message || 'Unable to load aggregate clearance counts.'}
          onRetry={refetch}
        />
      )}

      {/* Summary KPI Row */}
      <section aria-label="Completed clearance totals">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {isLoading ? (
            <>
              <KpiCardSkeleton />
              <KpiCardSkeleton />
              <KpiCardSkeleton />
            </>
          ) : (
            <>
              <KpiCard
                label="Completed Clearances"
                value={totalCompleted}
                hint="Total completed in selected scope"
                accent="success"
                icon={Icons.CheckCircle}
              />
              <KpiCard
                label="Colleges Represented"
                value={byCollege.length}
                hint="Colleges with completed records"
                accent="brand"
                icon={Icons.Building}
              />
              <KpiCard
                label="Form Types"
                value={byFormType.length}
                hint="Clearance forms represented"
                accent="teal"
                icon={Icons.FileText}
              />
            </>
          )}
        </div>
      </section>

      {!isLoading && !isError && totalCompleted === 0 ? (
        <Card>
          <EmptyState
            icon={Icons.CheckCircle}
            title="No completed clearances in this window"
            description="No clearances were completed matching the selected period and college filters."
            action={
              activeChips.length > 0 ? (
                <Button variant="secondary" onClick={handleClearAll}>
                  Show all time and campuses
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <>
          {/* Aggregate Breakdown Charts */}
          <section
            aria-label="Aggregate clearance breakdowns"
            className="grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            <div className="lg:col-span-5">
              <BarChartCard
                title="By College"
                subtitle="Completed clearance counts by college"
                data={collegeChartData}
                xKey="shortName"
                yKey="completedCount"
                labelKey="name"
                yUnit=""
                exportFilename="aau-completed-by-college.csv"
                exportColumns={[
                  { key: 'shortName', label: 'College Code' },
                  { key: 'name', label: 'College' },
                  { key: 'campus', label: 'Campus' },
                  { key: 'completedCount', label: 'Completed Clearances' },
                  { key: 'sharePct', label: 'Share (%)' },
                ]}
                emptyTitle="No college totals"
                emptyDescription="No completed clearances in this period."
                isLoading={isLoading}
              />
            </div>

            <div className="lg:col-span-3">
              <DonutCard
                title="By Form Type"
                subtitle="Share across clearance forms"
                centerValue={String(totalCompleted)}
                centerLabel="Total"
                valueUnit=""
                data={formDonutData}
                exportFilename="aau-completed-by-form.csv"
                exportColumns={[
                  { key: 'name', label: 'Form Type' },
                  { key: 'value', label: 'Completed Clearances' },
                ]}
                emptyTitle="No form totals"
                emptyDescription="No completed clearances in this period."
                isLoading={isLoading}
              />
            </div>

            <div className="lg:col-span-4">
              <LineChartCard
                title="By Month"
                subtitle="Monthly completions (Addis Ababa time)"
                data={monthLineData}
                xKey="label"
                yKey="completed"
                yLabel="Completed"
                exportFilename="aau-completed-by-month.csv"
                exportColumns={[
                  { key: 'month', label: 'Month' },
                  { key: 'label', label: 'Label' },
                  { key: 'completed', label: 'Completed Clearances' },
                ]}
                emptyTitle="No monthly totals"
                emptyDescription="No completed clearances in this period."
                isLoading={isLoading}
              />
            </div>
          </section>

          {/* Aggregate Counts by College Table */}
          <Card
            title="Counts by College"
            subtitle="Aggregate completed totals per college. No student data is included."
            padding="none"
          >
            <DataTable
              columns={collegeColumns}
              rows={byCollege}
              rowKey={(r) => String(r.collegeId)}
              loading={isLoading}
              pageSize={10}
              searchKeys={['code', 'name', 'campus']}
              searchPlaceholder="Filter colleges..."
              emptyTitle="No college counts"
              emptyDescription="No completed clearances found for the selected filters."
            />
          </Card>

          {/* Aggregate Breakdown Lists: Form Type & Month */}
          <section
            aria-label="Form type and monthly count tables"
            className="grid grid-cols-1 gap-4 lg:grid-cols-2"
          >
            <Card title="Counts by Form Type" subtitle="Completed totals per clearance form">
              <div className="divide-y divide-border">
                {byFormType.map((f) => (
                  <div
                    key={f.formTypeId}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{f.name}</p>
                      <p className="text-xs text-ink-muted">{f.officialFormNo}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-xs text-ink-muted tabular-nums">{f.sharePct}%</span>
                      <StatusBadge tone="info" label={String(f.completedCount)} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Counts by Month" subtitle="Completed totals by calendar month">
              <div className="divide-y divide-border">
                {byMonth.map((m) => (
                  <div
                    key={m.month}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <span className="font-medium text-ink">{m.label}</span>
                    <StatusBadge tone="success" label={String(m.completedCount)} />
                  </div>
                ))}
              </div>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
