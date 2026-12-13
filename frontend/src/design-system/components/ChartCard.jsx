import { Icons } from '../icons.js';

/**
 * Shared frame for analytics charts (Bar, Donut, Line/Area).
 * Enforces consistent card geometry, header hierarchy, optional CSV export,
 * loading skeleton, empty state, and accessible figure wrapper.
 */
export function ChartCard({
  title,
  titleNote = null,
  subtitle = null,
  badge = null,
  ariaLabel,
  onExport = null,
  exportCompact = false,
  exportDisabled = false,
  isLoading = false,
  isEmpty = false,
  emptyIcon = 'TrendingUp',
  emptyTitle = 'No chart data',
  emptyDescription = 'Adjust your filters to inspect data for this chart.',
  skeleton = null,
  footer = null,
  children,
}) {
  const EmptyIcon = Icons[emptyIcon] || Icons.TrendingUp;

  if (isLoading) {
    return (
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <div className="h-5 w-40 animate-pulse rounded bg-surface-subtle" />
          <div className="h-7 w-14 animate-pulse rounded-xl bg-surface-subtle" />
        </div>
        {skeleton || <div className="mt-5 h-52 w-full animate-pulse rounded-xl bg-surface-subtle" />}
      </section>
    );
  }

  return (
    <section
      aria-label={ariaLabel || title}
      className="flex h-full flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-bold tracking-tight text-ink">
              {title}{' '}
              {titleNote && (
                <span className="text-xs font-medium text-ink-muted">{titleNote}</span>
              )}
            </h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-ink-subtle">{subtitle}</p>}
          </div>

          {onExport && (
            <button
              type="button"
              onClick={onExport}
              disabled={exportDisabled || isEmpty}
              title={`Export ${title} CSV`}
              aria-label={`Export ${title} CSV`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition hover:border-brand/40 hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:bg-surface-disabled disabled:text-ink-disabled"
            >
              <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
              <span className={exportCompact ? 'sr-only' : ''}>CSV</span>
            </button>
          )}
        </div>

        {badge && <div className="mt-3">{badge}</div>}
      </div>

      {isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          <EmptyIcon aria-hidden="true" className="h-8 w-8 text-ink-subtle" />
          <p className="mt-2 text-sm font-semibold text-ink">{emptyTitle}</p>
          <p className="mt-1 max-w-xs text-xs text-ink-muted">{emptyDescription}</p>
        </div>
      ) : (
        <>
          {children}
          {footer}
        </>
      )}
    </section>
  );
}
