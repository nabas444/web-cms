import { useEffect, useRef } from 'react';
import { Icons } from '../icons.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal dialog with focus trap and Escape handling (WCAG 2.2 AA).
 */
export function Dialog({ open, title, onClose, dismissible = true, footer = null, children }) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevFocused = document.activeElement;
    const panel = panelRef.current;
    const focusables = panel ? [...panel.querySelectorAll(FOCUSABLE_SELECTOR)] : [];
    focusables[0]?.focus();

    function handleKeyDown(e) {
      if (e.key === 'Escape' && dismissible && onClose) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panel) {
        const list = [...panel.querySelectorAll(FOCUSABLE_SELECTOR)];
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, [open, dismissible, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="aau-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-dark/60 p-4 backdrop-blur-[1px]"
    >
      <div
        ref={panelRef}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-tooltip"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="aau-dialog-title" className="text-lg font-bold tracking-tight text-ink">
            {title}
          </h2>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Icons.X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="mt-3 text-sm text-ink-muted">{children}</div>
        {footer && (
          <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
