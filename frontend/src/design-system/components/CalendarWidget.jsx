import { useMemo, useState } from 'react';
import { Icons } from '../icons.js';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toIsoDate(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Shared interactive month CalendarWidget with WCAG AA out-of-month dates in both Light & Dark modes.
 */
export function CalendarWidget({
  title = 'Calendar',
  badge = 'AAU Cycle',
  ariaLabel = 'Clearance schedule calendar',
  events = [],
  emptyText = 'Select a highlighted date to view scheduled milestones.',
  isLoading = false,
}) {
  const today = useMemo(() => new Date(), []);
  const todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedIso, setSelectedIso] = useState(todayIso);

  const eventMap = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      const list = map.get(ev.date) || [];
      list.push(ev.title);
      map.set(ev.date, list);
    }
    return map;
  }, [events]);

  const monthLabel = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(viewYear, viewMonth, 1));
  }, [viewYear, viewMonth]);

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const list = [];
    for (let i = firstDay - 1; i >= 0; i -= 1) {
      const day = daysInPrevMonth - i;
      const d = new Date(viewYear, viewMonth - 1, day);
      list.push({
        day,
        inMonth: false,
        iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
      });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      list.push({
        day,
        inMonth: true,
        iso: toIsoDate(viewYear, viewMonth, day),
      });
    }
    const totalNeeded = list.length <= 35 ? 35 : 42;
    let nextDay = 1;
    while (list.length < totalNeeded) {
      const d = new Date(viewYear, viewMonth + 1, nextDay);
      list.push({
        day: nextDay,
        inMonth: false,
        iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
      });
      nextDay += 1;
    }
    return list;
  }, [viewYear, viewMonth]);

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedIso(todayIso);
  }

  const selectedEvents = eventMap.get(selectedIso) || [];

  if (isLoading) {
    return (
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
        <div className="h-5 w-32 animate-pulse rounded bg-surface-subtle" />
        <div className="mt-5 grid grid-cols-7 gap-2">
          {Array.from({ length: 35 }).map((_, idx) => (
            <div key={idx} className="h-8 animate-pulse rounded-lg bg-surface-subtle" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={ariaLabel}
      className="flex h-full flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-card transition-shadow duration-200 hover:shadow-card-hover"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-base font-bold tracking-tight text-ink">{title}</h2>
            {badge && (
              <span className="shrink-0 rounded-full border border-status-info-border bg-status-info-bg px-2 py-0.5 text-[11px] font-semibold text-status-info-text">
                {badge}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleJumpToday}
            className="rounded-lg px-2.5 py-1 text-xs font-semibold text-brand-text transition hover:bg-surface-subtle"
          >
            Today
          </button>
        </div>

        {/* Month switcher */}
        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Previous month"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-strong text-ink-muted transition hover:border-brand/50 hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </button>
          <p className="text-sm font-bold text-ink" aria-live="polite">
            {monthLabel}
          </p>
          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="Next month"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-strong text-ink-muted transition hover:border-brand/50 hover:bg-surface-subtle hover:text-ink"
          >
            <Icons.ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Weekday header */}
        <div className="mt-4 grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        {/* Days grid */}
        <div className="mt-1 grid grid-cols-7 gap-y-1 text-center" role="grid" aria-label={monthLabel}>
          {cells.map((cell) => {
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedIso;
            const hasEvent = eventMap.has(cell.iso);

            return (
              <div key={cell.iso} role="gridcell" className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setSelectedIso(cell.iso)}
                  aria-label={`${cell.iso}${isToday ? ', today' : ''}${
                    hasEvent ? ', has scheduled milestone' : ''
                  }`}
                  aria-pressed={isSelected}
                  className={`relative flex h-9 w-9 flex-col items-center justify-center rounded-full text-xs font-medium tabular-nums transition ${
                    isToday
                      ? 'bg-brand font-bold text-white shadow-sm'
                      : isSelected
                        ? 'bg-brand-soft font-bold text-brand-text ring-1 ring-brand/50'
                        : cell.inMonth
                          ? 'text-ink hover:bg-surface-subtle'
                          : 'text-ink-calendar-muted hover:bg-surface-subtle/70'
                  }`}
                >
                  <span>{String(cell.day).padStart(2, '0')}</span>
                  {hasEvent && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1 w-1 rounded-full ${
                        isToday ? 'bg-white' : 'bg-brand'
                      }`}
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected date schedule footer */}
      <div className="mt-4 rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icons.Calendar aria-hidden="true" className="h-3.5 w-3.5 text-brand-text" />
            <span>{selectedIso === todayIso ? `Today (${selectedIso})` : selectedIso}</span>
          </span>
          <span>
            {selectedEvents.length > 0 ? `${selectedEvents.length} milestone` : 'No events'}
          </span>
        </div>
        {selectedEvents.length > 0 ? (
          <ul className="mt-1.5 space-y-1 text-xs font-medium text-ink">
            {selectedEvents.map((evTitle) => (
              <li key={evTitle} className="flex items-center gap-2">
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                <span className="truncate">{evTitle}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-ink-subtle">{emptyText}</p>
        )}
      </div>
    </section>
  );
}
