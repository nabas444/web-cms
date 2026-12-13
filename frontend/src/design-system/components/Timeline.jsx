export function Timeline({ items = [] }) {
  return (
    <ol className="relative space-y-4 border-l-2 border-border pl-4">
      {items.map((item, idx) => (
        <li key={item.id ?? idx} className="relative">
          <span
            aria-hidden="true"
            className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-surface"
          />
          <p className="text-sm font-semibold text-ink">{item.title}</p>
          {item.subtitle && <p className="text-xs text-ink-muted">{item.subtitle}</p>}
          {item.timestamp && <p className="mt-0.5 text-xs text-ink-subtle">{item.timestamp}</p>}
        </li>
      ))}
    </ol>
  );
}
