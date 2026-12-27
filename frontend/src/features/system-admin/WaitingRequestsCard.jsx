import { useMemo, useState } from 'react';
import {
  ChartCard,
  StatusBadge,
  downloadCsv,
} from '../../design-system/components/index.js';
import { Icons } from '../../design-system/icons.js';

export function formatAvgWait(hours) {
  const num = Number(hours ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '< 1h avg';
  if (num < 24) return `${num.toFixed(1)}h avg`;
  return `${(num / 24).toFixed(1)}d avg`;
}

/**
 * Horizontal bar chart showing currently pending clearance tasks grouped by office type,
 * longest queue first, with overdue segments marked by both colour and text label,
 * and click / Enter drill-down into the college breakdown. Totals only (no student PII).
 */
export function WaitingRequestsCard({
  data = null,
  isLoading = false,
  error = null,
  onRetry = null,
}) {
  const [expandedCode, setExpandedCode] = useState(null);

  const items = useMemo(() => (Array.isArray(data?.items) ? data.items : []), [data]);
  const totalPending = Number(data?.totalPending ?? 0);
  const totalOverdue = Number(data?.totalOverdue ?? 0);

  const maxPending = useMemo(
    () => items.reduce((max, item) => Math.max(max, Number(item.pendingCount || 0)), 1),
    [items]
  );

  function toggleRow(code) {
    setExpandedCode((prev) => (prev === code ? null : code));
  }

  function handleExport() {
    downloadCsv(
      'aau-waiting-requests-by-office.csv',
      [
        { key: 'officeTypeTitle', label: 'Office Type' },
        { key: 'pendingCount', label: 'Pending' },
        { key: 'overdueCount', label: 'Overdue' },
        { key: 'onTimeCount', label: 'On Time' },
        { key: 'avgWaitingHours', label: 'Avg Wait (Hours)' },
      ],
      items
    );
  }

  if (error) {
    return (
      <section
        aria-label="Where requests are waiting"
        className="flex h-full flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-card"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-bold tracking-tight text-ink">
              Where requests are waiting
            </h2>
            <StatusBadge tone="info" label="Current" />
          </div>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
          <Icons.AlertCircle aria-hidden="true" className="h-7 w-7 text-status-danger-text" />
          <p className="mt-2 text-sm font-semibold text-ink">Could not load waiting queues</p>
          <p className="mt-1 text-xs text-ink-muted">{error.message || 'Please try again.'}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
            >
              Retry
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <ChartCard
      title="Where requests are waiting"
      ariaLabel="Where requests are waiting"
      badge={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="info" label="Current" />
          {totalPending > 0 && (
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              {totalPending} pending
              {totalOverdue > 0 ? ` · ${totalOverdue} overdue` : ''}
            </span>
          )}
        </div>
      }
      onExport={handleExport}
      isLoading={isLoading}
      isEmpty={items.length === 0}
      emptyIcon="CheckCircle2"
      emptyTitle="No requests are waiting"
      emptyDescription=""
      skeleton={
        <div className="mt-5 space-y-3.5">
          {[88, 64, 46, 28].map((w, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex justify-between">
                <div className="h-3.5 w-32 animate-pulse rounded bg-surface-subtle" />
                <div className="h-3.5 w-20 animate-pulse rounded bg-surface-subtle" />
              </div>
              <div
                className="h-3.5 animate-pulse rounded-full bg-surface-subtle"
                style={{ width: `${w}%` }}
              />
            </div>
          ))}
        </div>
      }
      footer={
        items.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-ink-muted">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-brand" />
                <span>On time</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-status-danger" />
                <span>Overdue</span>
              </span>
            </div>
            <span className="text-[11px] text-ink-subtle">Select a bar for college breakdown</span>
          </div>
        ) : null
      }
    >
      <div className="mt-4 flex-1 overflow-y-auto pr-0.5">
        <ul className="space-y-2.5" aria-label="Pending queues by office type">
          {items.map((item) => {
            const pending = Number(item.pendingCount || 0);
            const overdue = Number(item.overdueCount || 0);
            const onTime = Math.max(0, pending - overdue);
            const totalPct = Math.max(6, Math.round((pending / maxPending) * 100));
            const overdueSharePct = pending > 0 ? Math.round((overdue / pending) * 100) : 0;
            const onTimeSharePct = 100 - overdueSharePct;
            const isExpanded = expandedCode === item.officeTypeCode;
            const panelId = `waiting-breakdown-${item.officeTypeCode}`;

            return (
              <li
                key={item.officeTypeCode}
                className="rounded-xl border border-border bg-surface-subtle/35 transition hover:border-brand/40"
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  onClick={() => toggleRow(item.officeTypeCode)}
                  className="w-full rounded-xl px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                      <Icons.ChevronRight
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 shrink-0 text-ink-subtle transition-transform duration-150 ${
                          isExpanded ? 'rotate-90 text-brand-text' : ''
                        }`}
                      />
                      <span className="truncate">{item.officeTypeTitle}</span>
                    </span>

                    <div className="flex flex-wrap items-center gap-2 tabular-nums">
                      <span className="font-bold text-ink">{pending} pending</span>
                      <span className="text-ink-muted">{formatAvgWait(item.avgWaitingHours)}</span>
                      {overdue > 0 && (
                        <StatusBadge tone="danger" label={`${overdue} overdue`} />
                      )}
                    </div>
                  </div>

                  {/* Stacked horizontal bar (colour + text labels above) */}
                  <div
                    className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                    role="img"
                    aria-label={`${item.officeTypeTitle}: ${pending} pending, ${overdue} overdue, ${formatAvgWait(item.avgWaitingHours)}`}
                  >
                    <div
                      className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                      style={{ width: `${totalPct}%` }}
                    >
                      {onTime > 0 && (
                        <div
                          className="h-full bg-brand"
                          style={{ width: `${onTimeSharePct}%` }}
                        />
                      )}
                      {overdue > 0 && (
                        <div
                          className="h-full bg-status-danger"
                          style={{ width: `${overdueSharePct}%` }}
                        />
                      )}
                    </div>
                  </div>
                </button>

                {isExpanded && (
                  <div
                    id={panelId}
                    className="border-t border-border bg-surface px-3.5 py-2.5"
                  >
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
                      By college
                    </p>
                    {Array.isArray(item.byCollege) && item.byCollege.length > 0 ? (
                      <ul className="divide-y divide-border/70 text-xs">
                        {item.byCollege.map((col) => (
                          <li
                            key={`${item.officeTypeCode}-${col.collegeId}`}
                            className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-ink">{col.collegeCode}</span>
                              {col.collegeName && (
                                <span className="ml-1.5 text-ink-muted">{col.collegeName}</span>
                              )}
                              {col.campus && (
                                <span className="ml-1.5 text-[11px] text-ink-subtle">
                                  ({col.campus})
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 tabular-nums">
                              <span className="font-semibold text-ink">
                                {col.pendingCount} pending
                              </span>
                              <span className="text-ink-muted">
                                {formatAvgWait(col.avgWaitingHours)}
                              </span>
                              {col.overdueCount > 0 && (
                                <StatusBadge tone="danger" label={`${col.overdueCount} overdue`} />
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-ink-subtle">No college breakdown available.</p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </ChartCard>
  );
}
