import { useMemo, useState } from 'react';
import { Icons } from '../icons.js';
import { EmptyState } from './EmptyState.jsx';
import { ErrorState } from './ErrorState.jsx';
import { Skeleton } from './Skeleton.jsx';
import { downloadCsv } from '../utils/csvExport.js';

/**
 * Unified responsive DataTable:
 * - Backward compatible with simple `<DataTable columns={...} rows={...} />` usage.
 * - Optional built-in search, status filter, sortable columns, client-side pagination,
 *   and CSV export so every list page shares one consistent SaaS table component.
 * - Adapts cleanly between desktop table and mobile cards (`mobileMode="cards"`) or
 *   horizontal scroll (`mobileMode="scroll"`).
 */
export function DataTable({
  columns = [],
  rows = [],
  rowKey = (r, i) => r.id ?? i,
  loading = false,
  error = null,
  onRetry = null,
  emptyTitle = 'No items found',
  emptyDescription = 'There are no records matching your current filters.',
  // Optional built-in SaaS table features
  searchable = false,
  searchPlaceholder = 'Search…',
  searchAriaLabel = 'Search table',
  searchKeys = null,
  statusFilterKey = null,
  statusOptions = null,
  statusAriaLabel = 'Filter by status',
  sortable = false,
  defaultSortKey = null,
  defaultSortDir = 'asc',
  sortComparator = null,
  pageSize = null,
  exportFilename = null,
  exportColumns = null,
  exportLabel = 'Export',
  toolbarExtra = null,
  mobileMode = 'cards',
  minTableWidth = 'min-w-[640px]',
  onRowClick = null,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortKey, setSortKey] = useState(defaultSortKey);
  const [sortDir, setSortDir] = useState(defaultSortDir);
  const [page, setPage] = useState(1);

  const hasToolbar =
    searchable || Boolean(statusFilterKey && statusOptions) || Boolean(exportFilename) || Boolean(toolbarExtra);

  const processedRows = useMemo(() => {
    let list = Array.isArray(rows) ? rows : [];

    if (statusFilterKey && statusFilter !== 'ALL') {
      list = list.filter((r) => String(r[statusFilterKey]) === String(statusFilter));
    }

    const q = search.trim().toLowerCase();
    if (searchable && q) {
      const keys = searchKeys || columns.map((c) => c.key);
      list = list.filter((row) =>
        keys.some((k) =>
          String(row[k] ?? '')
            .toLowerCase()
            .includes(q)
        )
      );
    }

    if (sortKey) {
      list = [...list].sort((a, b) => {
        if (sortComparator) {
          const custom = sortComparator(a, b, sortKey, sortDir);
          if (custom !== null && custom !== undefined) return custom;
        }
        const aVal = a[sortKey];
        const bVal = b[sortKey];
        if (typeof aVal === 'number' && typeof bVal === 'number') {
          return sortDir === 'asc' ? aVal - bVal : bVal - aVal;
        }
        const aStr = String(aVal ?? '').toLowerCase();
        const bStr = String(bVal ?? '').toLowerCase();
        if (aStr < bStr) return sortDir === 'asc' ? -1 : 1;
        if (aStr > bStr) return sortDir === 'asc' ? 1 : -1;
        return 0;
      });
    }

    return list;
  }, [rows, statusFilterKey, statusFilter, search, searchable, searchKeys, columns, sortKey, sortDir, sortComparator]);

  const totalPages = pageSize ? Math.max(1, Math.ceil(processedRows.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const visibleRows = pageSize
    ? processedRows.slice((safePage - 1) * pageSize, safePage * pageSize)
    : processedRows;

  function handleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  }

  function handleExport() {
    if (!exportFilename) return;
    const cols =
      exportColumns ||
      columns
        .filter((c) => c.key !== 'actions')
        .map((c) => ({ key: c.key, label: c.label }));
    downloadCsv(exportFilename, cols, processedRows);
  }

  if (loading) {
    return (
      <div className="space-y-2.5">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  const hasActiveLocalFilters = Boolean(search) || statusFilter !== 'ALL';

  return (
    <div className="space-y-4">
      {hasToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {searchable && (
              <div className="relative min-w-[200px] flex-1 sm:w-56 sm:flex-initial">
                <Icons.Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchAriaLabel}
                  className="min-h-[36px] w-full rounded-xl border border-border-strong bg-surface pl-8 pr-3 text-xs text-ink placeholder:text-ink-placeholder focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
              </div>
            )}

            {statusFilterKey && statusOptions && (
              <select
                aria-label={statusAriaLabel}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[36px] rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink focus:border-brand focus:outline-none"
              >
                <option value="ALL">All statuses</option>
                {statusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {toolbarExtra}
            {exportFilename && (
              <button
                type="button"
                onClick={handleExport}
                disabled={processedRows.length === 0}
                aria-label={`Export ${exportFilename}`}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:border-brand/40 hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:bg-surface-disabled disabled:text-ink-disabled"
              >
                <Icons.Download aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{exportLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {visibleRows.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={
            hasActiveLocalFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                  setPage(1);
                }}
                className="rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-brand-text transition hover:bg-surface-subtle"
              >
                Clear table filters
              </button>
            ) : null
          }
        />
      ) : (
        <>
          {/* Desktop table (or always-scroll table when mobileMode='scroll') */}
          <div
            className={`${
              mobileMode === 'scroll' ? 'block' : 'hidden md:block'
            } overflow-x-auto rounded-xl border border-border`}
          >
            <table className={`w-full ${mobileMode === 'scroll' ? minTableWidth : ''} border-collapse text-left text-xs sm:text-sm`}>
              <thead>
                <tr className="border-b border-border bg-surface-subtle text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  {columns.map((col) => {
                    const colSortable =
                      (sortable || col.sortable) && col.sortable !== false && col.key !== 'actions';
                    const isSorted = sortKey === col.key;
                    const SortIcon = !isSorted
                      ? Icons.ArrowUpDown
                      : sortDir === 'asc'
                        ? Icons.ArrowUp
                        : Icons.ArrowDown;
                    return (
                      <th
                        key={col.key}
                        scope="col"
                        aria-sort={
                          colSortable
                            ? isSorted
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : 'none'
                            : undefined
                        }
                        className={`px-3.5 py-2.5 ${col.align === 'right' ? 'text-right' : ''}`}
                      >
                        {colSortable ? (
                          <button
                            type="button"
                            onClick={() => handleSort(col.key)}
                            className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-ink-muted transition hover:text-brand-text"
                          >
                            <span>{col.label}</span>
                            <SortIcon
                              aria-hidden="true"
                              className={`h-3 w-3 shrink-0 ${isSorted ? 'text-brand-text' : 'text-ink-subtle'}`}
                            />
                          </button>
                        ) : (
                          <span>{col.label}</span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {visibleRows.map((row, idx) => (
                  <tr
                    key={rowKey(row, idx)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onRowClick(row);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                    className={`transition-colors hover:bg-surface-subtle/75 ${
                      onRowClick
                        ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'
                        : ''
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3.5 py-3 align-middle text-ink ${
                          col.align === 'right' ? 'text-right' : ''
                        }`}
                      >
                        {col.render ? col.render(row, (safePage - 1) * (pageSize || 0) + idx) : row[col.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile card stack when mobileMode === 'cards' */}
          {mobileMode === 'cards' && (
            <div className="space-y-3 md:hidden">
              {visibleRows.map((row, idx) => (
                <article
                  key={rowKey(row, idx)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  tabIndex={onRowClick ? 0 : undefined}
                  className={`rounded-xl border border-border bg-surface p-3.5 text-sm shadow-sm ${
                    onRowClick
                      ? 'cursor-pointer transition hover:border-brand/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'
                      : ''
                  }`}
                >
                  <dl className="space-y-2">
                    {columns.map((col) => (
                      <div key={col.key} className="flex items-start justify-between gap-3">
                        <dt className="shrink-0 text-xs font-semibold text-ink-subtle">
                          {col.label}
                        </dt>
                        <dd className="min-w-0 text-right text-xs text-ink break-words">
                          {col.render ? col.render(row, (safePage - 1) * (pageSize || 0) + idx) : row[col.key]}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          )}

          {/* Built-in client pagination */}
          {pageSize && processedRows.length > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <p className="tabular-nums">
                Showing{' '}
                <strong className="font-semibold text-ink">
                  {(safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, processedRows.length)}
                </strong>{' '}
                of <strong className="font-semibold text-ink">{processedRows.length}</strong>
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 font-semibold text-ink transition hover:bg-surface-subtle disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-disabled disabled:text-ink-disabled"
                >
                  Previous
                </button>
                <span className="px-2 font-semibold text-ink tabular-nums">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="rounded-xl border border-border-strong bg-surface px-2.5 py-1.5 font-semibold text-ink transition hover:bg-surface-subtle disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-disabled disabled:text-ink-disabled"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
