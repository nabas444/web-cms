export function Tabs({ items = [], activeKey, onChange, ariaLabel = 'Sections' }) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-1 overflow-x-auto border-b border-border"
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={`min-h-[42px] shrink-0 border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors ${
              active
                ? 'border-brand-text text-brand-text'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            {item.label}
            {typeof item.count === 'number' && (
              <span
                className={`ml-1.5 rounded-full px-2 py-0.5 text-xs tabular-nums ${
                  active
                    ? 'bg-brand-soft text-brand-text'
                    : 'bg-surface-subtle text-ink-muted'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
