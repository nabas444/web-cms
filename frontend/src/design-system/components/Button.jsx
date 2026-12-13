const VARIANT_CLASSES = {
  primary:
    'bg-brand text-white hover:bg-brand-hover border-transparent shadow-sm disabled:bg-surface-disabled disabled:text-ink-disabled disabled:border-border disabled:shadow-none',
  secondary:
    'bg-surface text-ink border-border-strong hover:border-brand/40 hover:bg-surface-subtle disabled:bg-surface-disabled disabled:text-ink-disabled disabled:border-border',
  approve:
    'bg-status-success text-white hover:opacity-90 border-transparent shadow-sm disabled:bg-surface-disabled disabled:text-ink-disabled disabled:border-border disabled:shadow-none',
  danger:
    'bg-status-danger text-white hover:opacity-90 border-transparent shadow-sm disabled:bg-surface-disabled disabled:text-ink-disabled disabled:border-border disabled:shadow-none',
  'danger-outline':
    'bg-surface text-status-danger-text border-status-danger-border hover:bg-status-danger-bg disabled:bg-surface-disabled disabled:text-ink-disabled disabled:border-border',
  ghost:
    'bg-transparent text-ink-muted border-transparent hover:bg-surface-subtle hover:text-ink disabled:text-ink-disabled',
};

const SIZE_CLASSES = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs',
  md: 'min-h-[42px] px-4 py-2 text-sm',
  lg: 'min-h-[48px] px-5 py-2.5 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  loading = false,
  disabled = false,
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border font-semibold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${className}`}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}
