import { useEffect, useId, useRef, useState } from 'react';
import { Icons } from '../icons.js';

/**
 * Small accessible info trigger that reveals one concise sentence on click, tap, or keyboard activation.
 */
export function InfoIcon({ text, label = 'More information', align = 'left', className = '' }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return undefined;
    function onDocMouseDown(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function onDocKeyDown(e) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [open]);

  if (!text) return null;

  return (
    <span ref={wrapRef} className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-subtle transition hover:bg-surface-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        <Icons.Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          id={popId}
          role="status"
          className={`absolute top-full z-40 mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface px-3 py-2 text-xs font-normal leading-relaxed text-ink shadow-tooltip ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
