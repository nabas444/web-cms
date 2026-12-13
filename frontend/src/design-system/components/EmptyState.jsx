import { Icons } from '../icons.js';

export function EmptyState({
  title = 'Nothing here yet',
  description = '',
  icon = 'Inbox',
  action = null,
}) {
  const Icon = Icons[icon] || Icons.Inbox;
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface-subtle/50 px-5 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink-subtle shadow-sm ring-1 ring-border">
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1 max-w-md text-xs text-ink-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
