import { Field } from './Field.jsx';

export function Textarea({ id, label, error, help, required, rows = 4, ...props }) {
  return (
    <Field id={id} label={label} required={required} help={help} error={error}>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={error ? 'true' : undefined}
        className={`w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-surface-disabled disabled:text-ink-disabled ${
          error ? 'border-status-danger' : 'border-border-strong'
        }`}
        {...props}
      />
    </Field>
  );
}
