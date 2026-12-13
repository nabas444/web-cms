export function Card({
  title,
  subtitle,
  description,
  action,
  actions,
  className = '',
  children,
}) {
  const headerSub = subtitle ?? description;
  const headerAction = action ?? actions;

  return (
    <section
      className={`rounded-2xl border border-border bg-surface p-5 shadow-card transition-shadow duration-200 ${className}`}
    >
      {(title || headerSub || headerAction) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-bold tracking-tight text-ink break-words">{title}</h2>
            )}
            {headerSub && <p className="mt-0.5 text-xs text-ink-subtle">{headerSub}</p>}
          </div>
          {headerAction && <div className="flex shrink-0 flex-wrap items-center gap-2">{headerAction}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
