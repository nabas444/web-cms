import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icons } from '../icons.js';

function buildKpiHref(to, query) {
  if (!to) return null;
  if (!query || typeof query !== 'object') return to;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${to}?${qs}` : to;
}

const ACCENT_STYLES = {
  cobalt: {
    backgroundColor: 'var(--color-kpi-cobalt-bg)',
    color: 'var(--color-kpi-cobalt-fg)',
  },
  sky: {
    backgroundColor: 'var(--color-kpi-sky-bg)',
    color: 'var(--color-kpi-sky-fg)',
  },
  emerald: {
    backgroundColor: 'var(--color-kpi-emerald-bg)',
    color: 'var(--color-kpi-emerald-fg)',
  },
  indigo: {
    backgroundColor: 'var(--color-kpi-indigo-bg)',
    color: 'var(--color-kpi-indigo-fg)',
  },
  amber: {
    backgroundColor: 'var(--color-kpi-amber-bg)',
    color: 'var(--color-kpi-amber-fg)',
  },
  danger: {
    backgroundColor: 'var(--color-kpi-danger-bg)',
    color: 'var(--color-kpi-danger-fg)',
  },
};

function useCountUp(target, enabled = true, durationMs = 550) {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof target !== 'number' || !Number.isFinite(target)) {
      setDisplay(target);
      return undefined;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof window === 'undefined' || !window.requestAnimationFrame) {
      setDisplay(target);
      prevRef.current = target;
      return undefined;
    }

    const from = prevRef.current;
    const startTime = performance.now();
    let frameId;

    function tick(now) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
      }
    }

    frameId = window.requestAnimationFrame(tick);
    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [target, enabled, durationMs]);

  return display;
}

export function KpiCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex items-center gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card"
    >
      <div className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-surface-subtle" />
      <div className="h-10 w-px bg-border" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="h-3.5 w-24 animate-pulse rounded bg-surface-subtle" />
        <div className="h-7 w-16 animate-pulse rounded bg-surface-subtle" />
        <div className="h-3 w-28 animate-pulse rounded bg-surface-subtle" />
      </div>
    </div>
  );
}

/**
 * Unified KPI card matching the approved System Admin visual standard.
 * Supports numeric animated count-up or string values, tinted icon circle,
 * optional trend pill, and safe wrapping for longer EN/AM/OM labels.
 */
export function KpiCard({
  label,
  value,
  hint = null,
  trendPct = null,
  trendDirection = 'up',
  trendState = null,
  trendLabel = 'vs previous period',
  accent = 'cobalt',
  icon = 'Building2',
  formatValue = null,
  to = null,
  query = null,
  ariaLabel = null,
  allowed = true,
}) {
  const isNumeric = typeof value === 'number' && Number.isFinite(value);
  const animatedValue = useCountUp(isNumeric ? value : 0, isNumeric);
  const Icon = Icons[icon] || Icons.Building2;
  const isPositive = trendDirection === 'up';
  const iconStyle = ACCENT_STYLES[accent] || ACCENT_STYLES.cobalt;

  const formatted = isNumeric
    ? formatValue
      ? formatValue(animatedValue)
      : animatedValue.toLocaleString()
    : value;

  const staticFormatted = isNumeric
    ? formatValue
      ? formatValue(value)
      : value.toLocaleString()
    : value;

  const href = allowed && to ? buildKpiHref(to, query) : null;

  const cardInner = (
    <>
      <div
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-105"
        style={iconStyle}
      >
        <Icon aria-hidden="true" className="h-5 w-5" />
      </div>

      <span aria-hidden="true" className="h-11 w-px shrink-0 bg-border" />

      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-xs font-medium leading-snug text-ink-muted" title={label}>
          {label}
        </p>
        <p className="mt-1 truncate text-2xl font-bold tracking-tight text-ink tabular-nums">
          {formatted}
        </p>
        {typeof trendPct === 'number' && Number.isFinite(trendPct) ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] font-medium">
            <span
              className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-semibold ${
                trendDirection === 'flat'
                  ? 'border-status-neutral-border bg-status-neutral-bg text-status-neutral-text'
                  : isPositive
                    ? 'border-status-success-border bg-status-success-bg text-status-success-text'
                    : 'border-status-danger-border bg-status-danger-bg text-status-danger-text'
              }`}
            >
              {trendDirection !== 'flat' && (
                <span aria-hidden="true">{isPositive ? '▲' : '▼'}</span>
              )}
              {trendPct}%
            </span>
            {trendLabel && <span className="truncate text-ink-subtle">{trendLabel}</span>}
          </p>
        ) : trendState === 'new' && trendLabel ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] font-medium">
            <span className="inline-flex items-center rounded-full border border-status-info-border bg-status-info-bg px-1.5 py-0.5 font-semibold text-status-info-text">
              New
            </span>
            <span className="truncate text-ink-subtle">{trendLabel}</span>
          </p>
        ) : trendState === 'flat' && trendLabel ? (
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] font-medium">
            <span className="inline-flex items-center rounded-full border border-status-neutral-border bg-status-neutral-bg px-1.5 py-0.5 font-semibold text-status-neutral-text">
              —
            </span>
            <span className="truncate text-ink-subtle">{trendLabel}</span>
          </p>
        ) : (
          hint && <p className="mt-1 truncate text-[11px] text-ink-subtle">{hint}</p>
        )}
      </div>

      {href && (
        <Icons.ChevronRight
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-ink-subtle transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand-text group-focus-visible:translate-x-0.5 group-focus-visible:text-brand-text"
        />
      )}
    </>
  );

  if (href) {
    return (
      <Link
        to={href}
        aria-label={ariaLabel || `View ${label} (${staticFormatted})`}
        className="group flex items-center gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-card-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
      >
        {cardInner}
      </Link>
    );
  }

  return (
    <article className="group flex items-center gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-card-hover">
      {cardInner}
    </article>
  );
}
