import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { ChartCard } from './ChartCard.jsx';
import { downloadCsv } from '../utils/csvExport.js';

const DEFAULT_DONUT_COLORS = [
  'var(--chart-1)',
  'var(--chart-3)',
  'var(--chart-2)',
  'var(--chart-4)',
];

function DefaultDonutTooltip({ active, payload, valueUnit }) {
  if (!active || !payload || !payload.length) return null;
  const entry = payload[0];
  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-tooltip"
      style={{
        backgroundColor: 'var(--chart-tooltip-bg)',
        borderColor: 'var(--chart-tooltip-border)',
      }}
    >
      <p className="font-bold text-ink">{entry.name}</p>
      <p className="mt-0.5 font-semibold text-brand-text tabular-nums">
        {entry.value}
        {valueUnit}
      </p>
    </div>
  );
}

/**
 * Shared DonutCard built on ChartCard + Recharts.
 * Used for Overall Clearance Rate (Admin), Decision Breakdown (Officer), and Progress Ring (Student).
 */
export function DonutCard({
  title = 'Overall Rate',
  subtitle = '',
  centerValue = '0%',
  centerLabel = 'Cleared',
  data = [],
  colors = DEFAULT_DONUT_COLORS,
  valueUnit = '%',
  showLegend = true,
  exportFilename = null,
  exportColumns = null,
  emptyTitle = 'No data available',
  emptyDescription = 'Select a valid date window to view breakdown.',
  isLoading = false,
}) {
  function handleExport() {
    if (!exportFilename || !exportColumns) return;
    downloadCsv(exportFilename, exportColumns, data);
  }

  const ariaSummary =
    data.length > 0
      ? `${title}: ${centerValue} ${centerLabel}. Breakdown: ${data
          .map((d) => `${d.name} ${d.value}${valueUnit}`)
          .join(', ')}`
      : emptyTitle;

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      ariaLabel={title}
      onExport={exportFilename && exportColumns ? handleExport : null}
      exportCompact
      isLoading={isLoading}
      isEmpty={data.length === 0}
      emptyIcon="CheckCircle2"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      skeleton={
        <div className="mt-6 flex h-56 items-center justify-center">
          <div className="h-40 w-40 animate-pulse rounded-full border-[18px] border-surface-subtle" />
        </div>
      }
      footer={
        showLegend ? (
          <ul
            aria-label={`${title} legend`}
            className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-xs text-ink-muted"
          >
            {data.map((entry, idx) => (
              <li key={entry.name} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: colors[idx % colors.length] }}
                />
                <span className="font-medium text-ink">{entry.name}</span>
                <span className="text-ink-subtle tabular-nums">
                  {entry.value}
                  {valueUnit}
                </span>
              </li>
            ))}
          </ul>
        ) : null
      }
    >
      <figure role="img" aria-label={ariaSummary} className="relative mt-3 h-52 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="62%"
              outerRadius="86%"
              startAngle={90}
              endAngle={-270}
              paddingAngle={data.length > 1 ? 3 : 0}
              cornerRadius={6}
              stroke="none"
              animationDuration={700}
            >
              {data.map((entry, idx) => (
                <Cell key={entry.name} fill={colors[idx % colors.length]} />
              ))}
            </Pie>
            <Tooltip content={<DefaultDonutTooltip valueUnit={valueUnit} />} />
          </PieChart>
        </ResponsiveContainer>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-extrabold tracking-tight text-ink tabular-nums">
            {centerValue}
          </span>
          {centerLabel && <span className="text-[11px] font-medium text-ink-muted">{centerLabel}</span>}
        </div>
      </figure>
    </ChartCard>
  );
}
