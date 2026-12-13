export function Checkbox({ id, label, checked, onChange, disabled = false, error = null }) {
  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className={`inline-flex min-h-[40px] items-center gap-2.5 text-sm ${
          disabled ? 'cursor-not-allowed text-ink-disabled' : 'cursor-pointer text-ink'
        }`}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          className="h-4 w-4 rounded border-border-strong accent-brand focus:ring-brand"
        />
        <span>{label}</span>
      </label>
      {error && (
        <p role="alert" className="text-xs font-medium text-status-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
