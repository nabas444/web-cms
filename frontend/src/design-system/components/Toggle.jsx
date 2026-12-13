export function Toggle({ id, label, checked, onChange, disabled = false }) {
  return (
    <label
      htmlFor={id}
      className={`inline-flex min-h-[40px] items-center justify-between gap-3 text-sm ${
        disabled ? 'cursor-not-allowed text-ink-disabled' : 'cursor-pointer text-ink'
      }`}
    >
      <span>{label}</span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-brand bg-brand'
            : 'border-border-strong bg-surface-subtle'
        } disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  );
}
