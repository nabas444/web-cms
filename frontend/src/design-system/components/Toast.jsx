import { Icons } from '../icons.js';

const TONE_CLASS = {
  success: 'border-status-success-border bg-status-success-bg text-status-success-text',
  danger: 'border-status-danger-border bg-status-danger-bg text-status-danger-text',
  warning: 'border-status-warning-border bg-status-warning-bg text-status-warning-text',
  info: 'border-status-info-border bg-status-info-bg text-status-info-text',
};

export function Toast({ message, tone = 'info', onClose }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium shadow-tooltip ${
        TONE_CLASS[tone] || TONE_CLASS.info
      }`}
    >
      <span className="flex-1">{message}</span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss notification"
          className="rounded-lg p-1 transition hover:bg-surface/20"
        >
          <Icons.X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
