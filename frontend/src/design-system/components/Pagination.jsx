import { Button } from './Button.jsx';

export function Pagination({ page = 1, pageSize = 20, total = 0, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="Pagination"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted"
    >
      <span className="tabular-nums">
        Page <strong className="font-semibold text-ink">{page}</strong> of{' '}
        <strong className="font-semibold text-ink">{totalPages}</strong> ({total} total)
      </span>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
