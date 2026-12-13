import { Button } from './Button.jsx';

/**
 * Sticky bottom save/cancel bar for settings and long forms.
 */
export function StickyFormBar({
  dirty = false,
  saving = false,
  saveLabel = 'Save changes',
  cancelLabel = 'Reset',
  onCancel = null,
  statusText = null,
}) {
  return (
    <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-strong bg-surface/95 px-4 py-3 shadow-tooltip backdrop-blur-sm">
      <p className="text-xs font-medium text-ink-muted">
        {statusText ||
          (dirty
            ? 'You have unsaved changes. Review before saving.'
            : 'All settings are synced with the server.')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" size="sm" disabled={saving || !dirty} onClick={onCancel}>
            {cancelLabel}
          </Button>
        )}
        <Button type="submit" variant="primary" size="sm" loading={saving}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
