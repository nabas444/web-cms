import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard } from './ChartCard.jsx';
import { downloadCsv } from '../utils/csvExport.js';

function DefaultAreaTooltip({ active, payload, label, yKey, yLabel, yUnit, secondaryMetrics }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div
      className="rounded-xl border px-3.5 py-2.5 text-xs shadow-tooltip"
      style={{
        backgroundColor: 'var(--chart-tooltip-bg)',
        borderColor: 'var(--chart-tooltip-border)',
      }}
    >
      <p className="font-bold text-ink">{label}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-ink-muted">{yLabel}</span>
          <span className="font-bold text-brand-text tabular-nums">
            {row[yKey]}
            {yUnit}
          </span>
        </div>
        {(secondaryMetrics || []).map((m) => (
          <div key={m.key} className="flex items-center justify-between gap-4">
            <span className="text-ink-muted">{m.label}</span>
            <span className="font-semibold text-ink tabular-nums">{row[m.key]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Shared smooth curved Line/Area chart built on ChartCard + Recharts.
 */
export function LineChartCard({
  title = 'Usage Trend',
  subtitle = '',
  badgeText = null,
  data = [],
  xKey = 'label',
  yKey = 'usagePct',
  yLabel = 'Activity Index',
  yUnit = '%',
  yDomain = [0, 100],
  yTicks = [0, 50, 100],
  secondaryMetrics = [],
  exportFilename = null,
  exportColumns = null,
  emptyTitle = 'No usage activity',
  emptyDescription = 'Widen your date window to view trend activity.',
  isLoading = false,
}) {
  const gradientId = useId().replace(/:/g, '');

  function handleExport() {
    if (!exportFilename || !exportColumns) return;
    downloadCsv(exportFilename, exportColumns, data);
  }

  const ariaSummary =
    data.length > 0
      ? `${title}${badgeText ? `: ${badgeText}` : ''} across ${data.length} intervals`
      : emptyTitle;

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      ariaLabel={title}
      badge={
        badgeText ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-status-info-border bg-status-info-bg px-2.5 py-1 text-[11px] font-semibold text-status-info-text">
            {badgeText}
          </span>
        ) : null
      }
      onExport={exportFilename && exportColumns ? handleExport : null}
      exportCompact
      isLoading={isLoading}
      isEmpty={data.length === 0}
      emptyIcon="TrendingUp"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      skeleton={
        <div>
          <div className="mt-3 h-5 w-44 animate-pulse rounded-full bg-surface-subtle" />
          <div className="mt-5 h-44 w-full animate-pulse rounded-xl bg-surface-subtle" />
        </div>
      }
    >
      <figure role="img" aria-label={ariaSummary} className="mt-4 h-48 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
            <XAxis
              dataKey={xKey}
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
            />
            <YAxis
              domain={yDomain}
              {...(Array.isArray(yTicks) ? { ticks: yTicks } : {})}
              allowDecimals={yUnit === '%'}
              axisLine={false}
              tickLine={false}
              tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
              tickFormatter={(v) => `${v}${yUnit}`}
            />
            <Tooltip
              content={
                <DefaultAreaTooltip
                  yKey={yKey}
                  yLabel={yLabel}
                  yUnit={yUnit}
                  secondaryMetrics={secondaryMetrics}
                />
              }
            />
            <Area
              type="monotone"
              dataKey={yKey}
              name={yLabel}
              stroke="var(--chart-1)"
              strokeWidth={2.5}
              fill={`url(#${gradientId})`}
              dot={{
                r: 3.5,
                fill: 'var(--color-surface)',
                stroke: 'var(--chart-1)',
                strokeWidth: 2,
              }}
              activeDot={{
                r: 5.5,
                fill: 'var(--chart-1)',
                stroke: 'var(--color-surface)',
                strokeWidth: 2,
              }}
              animationDuration={700}
            />
          </AreaChart>
        </ResponsiveContainer>
      </figure>
    </ChartCard>
  );
}
