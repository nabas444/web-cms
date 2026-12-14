import { useEffect, useRef } from 'react';

export function Popover({ open, onClose, align = 'right', className = '', children }) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        onCloseRef.current?.();
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') onCloseRef.current?.();
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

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
