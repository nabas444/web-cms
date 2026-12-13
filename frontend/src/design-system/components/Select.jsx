import { Field } from './Field.jsx';

export function Select({ id, label, options = [], placeholder, error, help, required, ...props }) {
  return (
    <Field id={id} label={label} required={required} help={help} error={error}>
      <select
        id={id}
        aria-invalid={error ? 'true' : undefined}
        className={`min-h-[42px] w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-surface-disabled disabled:text-ink-disabled ${
          error ? 'border-status-danger' : 'border-border-strong'
        }`}
        {...props}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
