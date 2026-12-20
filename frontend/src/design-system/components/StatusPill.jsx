// Text-only status badge / pill (never colour alone: NFR-002.2, 00_OVERVIEW.md Rule 9)
const TONE_CLASSES = {
  success: 'bg-status-success-bg text-status-success-text border-status-success-border',
  warning: 'bg-status-warning-bg text-status-warning-text border-status-warning-border',
  danger: 'bg-status-danger-bg text-status-danger-text border-status-danger-border',
  neutral: 'bg-status-neutral-bg text-status-neutral-text border-status-neutral-border',
  info: 'bg-status-info-bg text-status-info-text border-status-info-border',
  central: 'bg-status-info-bg text-status-info-text border-status-info-border',
};

export function StatusPill({ tone = 'neutral', label, title = undefined, className = '' }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap ${
        TONE_CLASSES[tone] || TONE_CLASSES.neutral
      } ${className}`}
    >
      {label}
    </span>
  );
}

export { StatusPill as StatusBadge };
