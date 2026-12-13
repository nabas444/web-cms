export function FormStepper({ steps = [], currentStep = 1 }) {
  return (
    <nav aria-label="Form progress" className="w-full">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {steps.map((label, idx) => {
          const stepNo = idx + 1;
          const isComplete = stepNo < currentStep;
          const isCurrent = stepNo === currentStep;
          return (
            <li
              key={label}
              aria-current={isCurrent ? 'step' : undefined}
              className="space-y-1.5"
            >
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  isComplete
                    ? 'bg-status-success'
                    : isCurrent
                      ? 'bg-brand'
                      : 'bg-border-strong'
                }`}
              />
              <span
                className={`block truncate text-xs ${
                  isCurrent
                    ? 'font-semibold text-brand-text'
                    : isComplete
                      ? 'font-medium text-ink'
                      : 'text-ink-subtle'
                }`}
              >
                {stepNo}. {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
