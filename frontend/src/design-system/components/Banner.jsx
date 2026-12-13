import { useState } from 'react';
import { Icons } from '../icons.js';

const TONE_STYLES = {
  info: 'border-status-info-border bg-status-info-bg text-status-info-text',
  success: 'border-status-success-border bg-status-success-bg text-status-success-text',
  warning: 'border-status-warning-border bg-status-warning-bg text-status-warning-text',
  danger: 'border-status-danger-border bg-status-danger-bg text-status-danger-text',
};

const TONE_ICON = {
  info: Icons.Info,
  success: Icons.CheckCircle2,
  warning: Icons.AlertTriangle,
  danger: Icons.AlertCircle,
};

export function Banner({
  tone = 'info',
  title,
  children,
  details = null,
  detailsLabel = 'Learn more',
  actions = null,
  compact = false,
  className = '',
}) {
  const [expanded, setExpanded] = useState(false);
  const Icon = TONE_ICON[tone] || Icons.Info;

  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-2xl border ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'} text-sm ${
        TONE_STYLES[tone] || TONE_STYLES.info
      } ${className}`}
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {title && <span className="text-xs font-bold leading-snug">{title}</span>}
              {children && (
                <span className="text-xs leading-snug opacity-95">{children}</span>
              )}
            </div>
          </div>
        </div>

        {(details || actions) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-6 sm:pl-0">
            {details && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold underline decoration-current/40 underline-offset-2 transition hover:bg-surface/40 focus:outline-none focus:ring-2 focus:ring-brand/40"
              >
                <span>{expanded ? 'Hide details' : detailsLabel}</span>
                {expanded ? (
                  <Icons.ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <Icons.ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {actions}
          </div>
        )}
      </div>

      {details && expanded && (
        <div className="mt-2.5 border-t border-current/15 pl-6 pt-2 text-xs leading-relaxed opacity-95">
          {details}
        </div>
      )}
    </div>
  );
}

export { Banner as InfoBanner };
