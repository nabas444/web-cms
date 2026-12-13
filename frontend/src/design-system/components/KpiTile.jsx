const TONE_TOP_BORDER = {
  info: 'border-t-brand',
  success: 'border-t-status-success',
  warning: 'border-t-status-warning',
  danger: 'border-t-status-danger',
  neutral: 'border-t-status-neutral',
};

export function KpiTile({ label, value, hint = null, tone = 'info' }) {
  return (
    <div
      className={`rounded-2xl border border-border border-t-4 bg-surface p-4 shadow-card transition-shadow hover:shadow-card-hover ${
        TONE_TOP_BORDER[tone] || TONE_TOP_BORDER.info
      }`}
    >
      <p className="truncate text-xs font-medium text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-ink tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-subtle">{hint}</p>}
    </div>
  );
}
