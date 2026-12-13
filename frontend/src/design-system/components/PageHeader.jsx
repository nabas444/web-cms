import { Breadcrumb } from '../../app-shell/Breadcrumb.jsx';

/**
 * Unified page header matching the approved System Admin visual standard:
 * Title + breadcrumb + optional one-line description + status pills + right-aligned action(s).
 */
export function PageHeader({
  title,
  breadcrumbs = [],
  subtitle = null,
  statusPills = null,
  actions = null,
  className = '',
}) {
  return (
    <header
      className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${className}`}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-ink break-words">{title}</h1>
        {breadcrumbs.length > 0 && <Breadcrumb items={breadcrumbs} />}
        {subtitle && (
          <p className="max-w-3xl text-xs leading-relaxed text-ink-muted sm:text-sm">
            {subtitle}
          </p>
        )}
      </div>

      {(statusPills || actions) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {statusPills}
          {actions}
        </div>
      )}
    </header>
  );
}
