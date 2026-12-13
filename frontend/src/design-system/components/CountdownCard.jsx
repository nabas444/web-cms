import { useState } from 'react';
import { Icons } from '../icons.js';
import { StatusBadge } from './StatusPill.jsx';

const TONE_ICON_BG = {
  info: 'bg-status-info-bg text-status-info-text border-status-info-border',
  warning: 'bg-status-warning-bg text-status-warning-text border-status-warning-border',
  danger: 'bg-status-danger-bg text-status-danger-text border-status-danger-border',
  success: 'bg-status-success-bg text-status-success-text border-status-success-border',
};

/**
 * Compact visual countdown card for deadlines (e.g. "10 days left" + date + expandable rule details).
 */
export function CountdownCard({
  title,
  daysLeft = null,
  valueLabel = null,
  dateLabel = null,
  helper = null,
  details = null,
  tone = 'warning',
  badgeLabel = null,
  action = null,
  className = '',
}) {
  const [showDetails, setShowDetails] = useState(false);

  const primaryValue =
    valueLabel ||
    (typeof daysLeft === 'number'
      ? daysLeft < 0
        ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue`
        : daysLeft === 0
          ? 'Due today'
          : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
      : '—');

  const resolvedTone =
    typeof daysLeft === 'number' && daysLeft <= 2
      ? 'danger'
      : typeof daysLeft === 'number' && daysLeft <= 7
        ? 'warning'
        : tone;

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-card transition-shadow hover:shadow-card-hover ${className}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                TONE_ICON_BG[resolvedTone] || TONE_ICON_BG.warning
              }`}
            >
              <Icons.Clock aria-hidden="true" className="h-4 w-4" />
            </span>
            <p className="truncate text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              {title}
            </p>
          </div>
          {badgeLabel && <StatusBadge tone={resolvedTone} label={badgeLabel} />}
        </div>

        <p className="mt-4 whitespace-nowrap text-3xl font-bold tracking-tight text-ink tabular-nums">
          {primaryValue}
        </p>

        {(dateLabel || helper) && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            {dateLabel && (
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <Icons.Calendar aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                {dateLabel}
              </span>
            )}
            {helper && <span>{helper}</span>}
          </div>
        )}
      </div>

      {(details || action) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          {details ? (
            <button
              type="button"
              aria-expanded={showDetails}
              onClick={() => setShowDetails((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-text hover:underline focus:outline-none focus:ring-2 focus:ring-brand/40 rounded"
            >
              <span>{showDetails ? 'Hide rule details' : 'Learn more'}</span>
              {showDetails ? (
                <Icons.ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <Icons.ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}

      {details && showDetails && (
        <p className="mt-2.5 rounded-xl bg-surface-subtle px-3 py-2 text-xs leading-relaxed text-ink-muted">
          {details}
        </p>
      )}
    </div>
  );
}
