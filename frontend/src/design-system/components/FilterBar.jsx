import { Icons } from '../icons.js';

const DEFAULT_DATE_PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'custom', label: 'Custom' },
];

/**
 * Unified horizontal FilterBar matching the approved dashboard visual standard.
 * Supports optional date range presets (+ custom start/end), select filters, search input,
 * reset button, and primary CSV export button.
 */
export function FilterBar({
  ariaLabel = 'Filters',
  dateRange = null,
  datePresets = DEFAULT_DATE_PRESETS,
  onDateRangeChange = null,
  customStart = '',
  customEnd = '',
  onCustomStartChange = null,
  onCustomEndChange = null,
  onApplyCustom = null,
  customApplyDisabled = false,
  customError = null,
  searchValue = null,
  onSearchChange = null,
  searchPlaceholder = 'Search…',
  selects = [],
  hasActiveFilters = false,
  onReset = null,
  onExport = null,
  exportLabel = 'Export CSV',
  extra = null,
}) {
  return (
    <section
      aria-label={ariaLabel}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-card lg:flex-row lg:flex-wrap lg:items-center lg:justify-between"
    >
      {/* Left group: Date range presets or search input */}
      <div className="flex flex-wrap items-center gap-2">
        {dateRange !== null && onDateRangeChange && (
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex rounded-xl border border-border bg-surface-subtle p-1"
          >
            {datePresets.map((preset) => {
              const active = dateRange === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onDateRangeChange(preset.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    active ? 'bg-brand text-white shadow-sm' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}

        {dateRange === 'custom' && onCustomStartChange && onCustomEndChange && (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                <span>From</span>
                <input
                  type="date"
                  aria-label="Custom start date"
                  value={customStart}
                  onChange={(e) => onCustomStartChange(e.target.value)}
                  className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                <span>To</span>
                <input
                  type="date"
                  aria-label="Custom end date"
                  value={customEnd}
                  onChange={(e) => onCustomEndChange(e.target.value)}
                  className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                />
              </label>
              {onApplyCustom && (
                <button
                  type="button"
                  onClick={onApplyCustom}
                  disabled={customApplyDisabled}
                  className="inline-flex min-h-[32px] items-center rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Apply
                </button>
              )}
            </div>
            {customError && (
              <p role="alert" className="text-[11px] font-medium text-status-danger-text">
                {customError}
              </p>
            )}
          </div>
        )}

        {searchValue !== null && onSearchChange && (
          <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-initial">
            <Icons.Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
            />
            <input
              type="search"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="min-h-[36px] w-full rounded-xl border border-border-strong bg-surface pl-8 pr-3 text-xs text-ink placeholder:text-ink-placeholder focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>
        )}
      </div>

      {/* Right group: Selects, extra controls, reset, and optional export */}
      <div className="flex flex-wrap items-center gap-2">
        {selects.length > 0 && (
          <Icons.Filter aria-hidden="true" className="hidden h-3.5 w-3.5 text-brand-text sm:inline" />
        )}

        {selects.map((sel) => (
          <div key={sel.id}>
            <label htmlFor={sel.id} className="sr-only">
              {sel.ariaLabel || sel.label}
            </label>
            <select
              id={sel.id}
              aria-label={sel.ariaLabel || sel.label}
              value={sel.value}
              onChange={(e) => sel.onChange(e.target.value)}
              className="min-h-[36px] max-w-[230px] truncate rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-brand/50 focus:border-brand focus:outline-none"
            >
              {sel.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        ))}

        {extra}

        {hasActiveFilters && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Reset
          </button>
        )}

        {onExport && (
          <button
            type="button"
            onClick={onExport}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{exportLabel}</span>
          </button>
        )}
      </div>
    </section>
  );
}
