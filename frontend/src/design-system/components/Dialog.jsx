import { useEffect, useId, useRef } from 'react';
import { Icons } from '../icons.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal dialog with focus trap, body scroll lock, backdrop dismiss,
 * and Escape handling (WCAG 2.2 AA).
 */
export function Dialog({ open, title, onClose, dismissible = true, footer = null, children }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  });

  useEffect(() => {
    if (!open) return undefined;
    const prevFocused = document.activeElement;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const focusables = [...panel.querySelectorAll(FOCUSABLE_SELECTOR)];
      focusables[0]?.focus();
    }

    function handleKeyDown(e) {
      if (e.key === 'Escape' && !e.defaultPrevented && dismissibleRef.current && onCloseRef.current) {
        e.preventDefault();
        onCloseRef.current();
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
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && dismissible && onClose) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-navy-dark/60 p-3 backdrop-blur-[1px] sm:p-4"
    >
      <div
        ref={panelRef}
        className="my-auto max-h-[calc(100dvh-24px)] w-full max-w-lg overflow-x-hidden overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-tooltip sm:max-h-[90vh] sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="min-w-0 text-base font-bold tracking-tight text-ink sm:text-lg">
            {title}
          </h2>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Icons.X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="mt-3 min-w-0 text-sm text-ink-muted">{children}</div>
        {footer && (
          <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
