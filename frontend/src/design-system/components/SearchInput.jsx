import { Icons } from '../icons.js';

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
  id = 'search-input',
  className = '',
}) {
  return (
    <div className={`relative ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icons.Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-h-[40px] w-full rounded-xl border border-border-strong bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-placeholder transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
      />
    </div>
  );
}
