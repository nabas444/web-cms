import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icons } from '../../../design-system/icons.js';
import { Card, StatusBadge } from '../../../design-system/components/index.js';
import { statusTone } from '../../shared/statusMaps.js';
import { formatDateTime } from '../../shared/formatters.js';

const STEP_STYLE = {
  APPROVED: {
    ring: 'bg-status-success-bg text-status-success-text border-status-success-border',
    connector: 'bg-status-success',
    icon: Icons.Check,
  },
  PENDING: {
    ring: 'bg-status-warning-bg text-status-warning-text border-status-warning-border',
    connector: 'bg-status-warning',
    icon: Icons.Clock,
  },
  RETURNED: {
    ring: 'bg-status-danger-bg text-status-danger-text border-status-danger-border',
    connector: 'bg-status-danger',
    icon: Icons.AlertCircle,
  },
  SKIPPED: {
    ring: 'bg-surface-subtle text-ink-subtle border-border',
    connector: 'bg-border',
    icon: Icons.X,
  },
  WAITING: {
    ring: 'bg-surface-subtle text-ink-subtle border-border',
    connector: 'bg-border',
    icon: Icons.ChevronRight,
  },
};

/**
 * Visual step timeline of offices:
 * Green = approved, Amber = pending, Grey = not started / skipped, Red = returned
 * (with return reason callout when returned).
 * Long routes (e.g. 8-office Graduate route, M-15) collapse by default with expand toggle.
 */
export function RouteCard({
  route = [],
  title = 'Approval route',
  collapseAfter = 5,
  returnInfo = null,
}) {
  const { t } = useTranslation();
  const isLong = route.length > collapseAfter;
  const [expanded, setExpanded] = useState(!isLong);

  const visibleSteps = expanded
    ? route
    : route.filter(
        (s, idx) =>
          idx < 3 ||
          idx === route.length - 1 ||
          s.state === 'PENDING' ||
          s.state === 'RETURNED'
      );

  return (
    <Card
      title={`${title} (${route.length} stages)`}
      action={
        isLong ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-semibold text-brand-text hover:underline"
          >
            {expanded ? 'Show summary' : `Show all ${route.length} offices`}
          </button>
        ) : null
      }
    >
      <ol className="relative space-y-3 text-sm">
        {visibleSteps.map((step, idx) => {
          const style = STEP_STYLE[step.state] || STEP_STYLE.WAITING;
          const StepIcon = style.icon;
          const isLast = idx === visibleSteps.length - 1;
          const showReturnCallout =
            step.state === 'RETURNED' &&
            (step.returnReason ||
              (returnInfo &&
                (!returnInfo.officeTitle || returnInfo.officeTitle === step.officeTitle) &&
                returnInfo.reason));
          const returnReasonText = step.returnReason || returnInfo?.reason || null;

          return (
            <li key={step.sequenceNo} className="relative flex items-start gap-3">
              {/* Vertical step connector */}
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[15px] top-8 h-[calc(100%-0.5rem)] w-0.5 ${style.connector}`}
                />
              )}

              <span
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${style.ring}`}
              >
                <StepIcon aria-hidden="true" className="h-4 w-4" />
              </span>

              <div className="min-w-0 flex-1 rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {step.sequenceNo}. {step.officeTitle}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {step.roleTitle}
                      {step.isCrossCollege ? ' · Cross-college' : ''}
                      {step.conditionLabel ? ` · ${step.conditionLabel}` : ''}
                    </p>
                  </div>
                  <StatusBadge
                    tone={statusTone(step.state)}
                    label={t(`status.${step.state}`, step.state)}
                  />
                </div>

                {step.decidedAt && (
                  <p className="mt-1 text-[11px] text-ink-subtle tabular-nums">
                    Decided {formatDateTime(step.decidedAt)}
                  </p>
                )}

                {showReturnCallout && returnReasonText && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs text-status-danger-text">
                    <Icons.AlertCircle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div>
                      <span className="font-semibold">Return reason: </span>
                      <span>{returnReasonText}</span>
                    </div>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {isLong && !expanded && visibleSteps.length < route.length && (
        <p className="mt-3 text-xs text-ink-subtle">
          Showing {visibleSteps.length} of {route.length} offices.
        </p>
      )}
    </Card>
  );
}
