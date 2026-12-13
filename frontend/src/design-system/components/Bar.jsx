export function Bar({ label, value = 0, max = 100, tone = 'primary' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const fill =
    tone === 'success'
      ? 'bg-status-success'
      : tone === 'warning'
        ? 'bg-status-warning'
        : tone === 'danger'
          ? 'bg-status-danger'
          : 'bg-brand';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="truncate">{label}</span>
        <span className="shrink-0 font-semibold text-ink tabular-nums">{value}</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${fill}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
