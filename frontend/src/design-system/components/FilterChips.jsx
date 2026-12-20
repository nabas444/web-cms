import { Icons } from '../icons.js';

export function FilterChips({ options = [], value, onChange, ariaLabel = 'Filters' }) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`min-h-[36px] rounded-full border px-3.5 py-1 text-xs font-semibold transition-all ${
              active
                ? 'border-brand bg-brand text-white shadow-sm'
                : 'border-border-strong bg-surface text-ink-muted hover:border-brand/40 hover:bg-surface-subtle hover:text-ink'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Visible, keyboard-accessible removable chips for active URL / server filters.
 */
export function ActiveFilterChips({ chips = [], onClearAll = null }) {
  if (!chips || chips.length === 0) return null;
  return (
    <div
      role="region"
      aria-label="Active filters"
      className="flex flex-wrap items-center gap-2 text-xs"
    >
      <span className="font-medium text-ink-subtle">Filtered by:</span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft px-2.5 py-1 font-semibold text-brand-text"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`Remove ${chip.label} filter`}
            className="inline-flex h-4 w-4 items-center justify-center rounded-full text-brand-text transition hover:bg-brand/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Icons.X aria-hidden="true" className="h-3 w-3" />
          </button>
        </span>
      ))}
      {onClearAll && chips.length > 1 && (
        <button
          type="button"
          onClick={onClearAll}
          className="px-1.5 py-0.5 font-semibold text-ink-muted hover:text-brand-text hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
