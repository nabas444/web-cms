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
