// Student & Registrar route progress dots. Always provides accessible text (NFR-002.2).
const STATE_DOT = {
  APPROVED: 'bg-status-success',
  PENDING: 'bg-status-warning',
  RETURNED: 'bg-status-danger',
  NOT_STARTED: 'bg-border-strong',
  NOT_APPLICABLE: 'bg-surface-subtle border border-dashed border-ink-subtle',
};

const STATE_LABEL = {
  APPROVED: 'Approved',
  PENDING: 'Pending',
  RETURNED: 'Returned',
  NOT_STARTED: 'Not started',
  NOT_APPLICABLE: 'Not applicable',
};

export function RouteDots({ steps = [], showLabels = false }) {
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label="Approval route progress">
      {steps.map((step) => {
        const stateLabel = STATE_LABEL[step.state] || step.state;
        const title = step.officeTitle ? `${step.officeTitle}: ${stateLabel}` : stateLabel;
        return (
          <li
            key={step.sequenceNo ?? step.officeTitle}
            title={title}
            className="inline-flex items-center gap-1.5 text-xs text-ink-muted"
          >
            <span
              aria-hidden="true"
              className={`h-3 w-3 shrink-0 rounded-full ${STATE_DOT[step.state] || STATE_DOT.NOT_STARTED}`}
            />
            {showLabels ? (
              <span>
                {step.officeTitle} ({stateLabel})
              </span>
            ) : (
              <span className="sr-only">{title}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
