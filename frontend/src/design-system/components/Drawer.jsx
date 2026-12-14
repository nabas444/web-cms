import { useEffect, useId, useRef } from 'react';
import { Icons } from '../icons.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible slide-over Drawer panel built on design tokens (WCAG 2.2 AA).
 * Supports focus trap, scroll lock, backdrop dismiss, Escape key, and custom footer.
 */
export function Drawer({
  open,
  title,
  subtitle = null,
  onClose,
  dismissible = true,
  footer = null,
  children,
}) {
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
      if (e.key === 'Escape' && dismissibleRef.current && onCloseRef.current) {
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
      className="fixed inset-0 z-50 flex justify-end bg-navy-dark/60 backdrop-blur-[1px]"
    >
      <div
        ref={panelRef}
        className="flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-tooltip"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-base font-bold tracking-tight text-ink sm:text-lg">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-ink-muted">{subtitle}</p>}
          </div>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Icons.X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-ink-muted">
          {children}
        </div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-subtle/40 px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
