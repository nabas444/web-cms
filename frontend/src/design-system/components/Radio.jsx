export function Radio({ name, legend, options = [], value, onChange, error = null }) {
  return (
    <fieldset className="space-y-2">
      {legend && <legend className="text-xs font-semibold text-ink">{legend}</legend>}
      <div className="space-y-1">
        {options.map((opt) => (
          <label
            key={opt.value}
            className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-ink"
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={value === opt.value}
              onChange={() => onChange(opt.value)}
              className="h-4 w-4 border-border-strong accent-brand focus:ring-brand"
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-status-danger-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
