/**
 * Shared circular clearance progress ring using semantic design tokens.
 */
export function ProgressRing({
  percent = 0,
  tone = 'info',
  approved = 0,
  total = 0,
  size = 128,
  stroke = 10,
  label = null,
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    tone === 'success'
      ? 'stroke-status-success'
      : tone === 'danger'
        ? 'stroke-status-danger'
        : tone === 'warning'
          ? 'stroke-status-warning'
          : 'stroke-brand';

  const subLabel = label ?? (total > 0 ? `${approved}/${total} cleared` : 'Not started');

  return (
    <div
      className="relative flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Clearance progress ${clamped}% (${approved} of ${total} offices approved)`}
    >
      <svg className="-rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-border"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${strokeColor} transition-all duration-500`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl font-bold tracking-tight text-ink tabular-nums">{clamped}%</span>
        <span className="text-[11px] font-medium text-ink-subtle">{subLabel}</span>
      </div>
    </div>
  );
}
