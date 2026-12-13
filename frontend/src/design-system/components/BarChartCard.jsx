import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from './ChartCard.jsx';
import { downloadCsv } from '../utils/csvExport.js';

const BAR_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

function DefaultBarTooltip({ active, payload, labelKey, valueKey, yUnit }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;
  return (
    <div
      className="rounded-xl border px-3.5 py-2.5 text-xs shadow-tooltip"
      style={{
        backgroundColor: 'var(--chart-tooltip-bg)',
        borderColor: 'var(--chart-tooltip-border)',
      }}
    >
      <p className="font-bold text-ink">{item[labelKey] || item.name || item.shortName}</p>
      {item.campus && <p className="mt-0.5 text-[11px] text-ink-muted">{item.campus}</p>}
      <div className="mt-2 flex items-center justify-between gap-4 border-t border-border pt-1.5">
        <span className="text-ink-muted">Value</span>
        <span className="font-bold text-brand-text tabular-nums">
          {item[valueKey]}
          {yUnit}
        </span>
      </div>
      {typeof item.completedCount === 'number' && (
        <div className="mt-0.5 flex items-center justify-between gap-4">
          <span className="text-ink-muted">Completed</span>
          <span className="font-semibold text-ink tabular-nums">{item.completedCount}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Shared vertical BarChartCard built on ChartCard + Recharts.
 */
export function BarChartCard({
  title = 'Top Performance',
  titleNote = '(in Percentage %)',
  subtitle = '',
  data = [],
  xKey = 'shortName',
  yKey = 'completionRate',
  labelKey = 'name',
  yUnit = '%',
  yDomain = [0, 100],
  yTicks = [0, 25, 50, 75, 100],
  showLegend = true,
  exportFilename = null,
  exportColumns = null,
  emptyTitle = 'No performance records',
  emptyDescription = 'Adjust the date range or filters to inspect performance.',
  isLoading = false,
}) {
  function handleExport() {
    if (!exportFilename || !exportColumns) return;
    downloadCsv(exportFilename, exportColumns, data);
  }

  const ariaSummary =
    data.length > 0
      ? `${title}: ${data.map((d) => `${d[xKey]} ${d[yKey]}${yUnit}`).join(', ')}`
      : emptyTitle;

  return (
    <ChartCard
      title={title}
      titleNote={titleNote}
      subtitle={subtitle}
      ariaLabel={title}
      onExport={exportFilename && exportColumns ? handleExport : null}
      isLoading={isLoading}
      isEmpty={data.length === 0}
      emptyIcon="Building2"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      skeleton={
        <div className="mt-6 flex h-56 items-end justify-around gap-4 px-4">
          {[78, 92, 65, 84, 58].map((h, i) => (
            <div
              key={i}
              className="w-8 animate-pulse rounded-t-lg bg-surface-subtle"
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      }
      footer={
        showLegend ? (
          <ul
            aria-label={`${title} legend`}
            className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-xs text-ink-muted"
          >
            {data.map((item, idx) => (
              <li key={item.code ?? item[xKey] ?? idx} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }}
                />
                <span className="font-medium text-ink">{item[xKey]}</span>
                <span className="text-ink-subtle tabular-nums">
                  {item[yKey]}
                  {yUnit}
                </span>
              </li>
            ))}
          </ul>
        ) : null
      }
    >
      <figure role="img" aria-label={ariaSummary} className="mt-5 h-56 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 10, left: -16, bottom: 2 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
            <XAxis
              dataKey={xKey}
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--chart-axis)', fontSize: 12, fontWeight: 500 }}
            />
            <YAxis
              domain={yDomain}
              ticks={yTicks}
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
              tickFormatter={(v) => `${v}${yUnit}`}
            />
            <Tooltip
              cursor={{ fill: 'var(--color-surface-subtle)', opacity: 0.65 }}
              content={<DefaultBarTooltip labelKey={labelKey} valueKey={yKey} yUnit={yUnit} />}
            />
            <Bar
              dataKey={yKey}
              name={title}
              barSize={26}
              radius={[8, 8, 4, 4]}
              animationDuration={650}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={entry.code ?? entry[xKey] ?? idx}
                  fill={BAR_COLORS[idx % BAR_COLORS.length]}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </figure>
    </ChartCard>
  );
}
