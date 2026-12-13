export function Field({
  id,
  label,
  required = false,
  help = null,
  error = null,
  locked = false,
  className = '',
  children,
  ...inputProps
}) {
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-ink">
          {label}
          {required && (
            <span className="ml-0.5 text-status-danger" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children || (
        <input
          id={id}
          readOnly={locked}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
          className={`min-h-[42px] w-full rounded-xl border px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-brand/30 ${
            locked
              ? 'cursor-not-allowed border-border bg-surface-disabled text-ink-disabled'
              : error
                ? 'border-status-danger bg-surface text-ink placeholder:text-ink-placeholder focus:border-status-danger'
                : 'border-border-strong bg-surface text-ink placeholder:text-ink-placeholder focus:border-brand'
          }`}
          {...inputProps}
        />
      )}
      {help && (
        <p id={`${id}-help`} className="text-xs text-ink-subtle">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-status-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
