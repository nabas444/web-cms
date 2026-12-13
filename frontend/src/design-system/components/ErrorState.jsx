import { Icons } from '../icons.js';
import { Button } from './Button.jsx';

export function ErrorState({
  title = 'Could not load data',
  message = 'Something went wrong while loading this section.',
  onRetry = null,
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-status-danger-border bg-status-danger-bg px-5 py-8 text-center"
    >
      <Icons.AlertCircle aria-hidden="true" className="h-7 w-7 text-status-danger-text" />
      <h3 className="mt-2 text-sm font-semibold text-status-danger-text">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-status-danger-text/90">{message}</p>
      {onRetry && (
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
