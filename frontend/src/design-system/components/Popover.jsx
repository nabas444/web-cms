import { useEffect, useRef } from 'react';

export function Popover({ open, onClose, align = 'right', className = '', children }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        onClose?.();
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') onClose?.();
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={ref}
      className={`absolute top-full z-40 mt-2 w-72 rounded-2xl border border-border bg-surface p-3 shadow-tooltip ${
        align === 'left' ? 'left-0' : 'right-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}
