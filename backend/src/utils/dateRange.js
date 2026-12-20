import { AppError, ERROR_CODES } from './errors.js';

function badDateRequest(message, details = []) {
  return new AppError(400, ERROR_CODES.VALIDATION_FAILED, message, details);
}

export const ADDIS_ABABA_TZ = 'Africa/Addis_Ababa';
// Ethiopia does not observe DST; Africa/Addis_Ababa is permanently UTC+03:00.
export const ADDIS_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function toUtcSql(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function formatAddisIsoDate(date) {
  const shifted = new Date((date instanceof Date ? date : new Date(date)).getTime() + ADDIS_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a strict ISO YYYY-MM-DD calendar date into UTC midnight of that calendar date
 * (before timezone offset adjustment). Throws HTTP 400 on malformed or impossible dates.
 */
export function parseStrictIsoDate(raw, fieldName = 'date') {
  const str = String(raw || '').trim();
  const m = ISO_DATE_RE.exec(str);
  if (!m) {
    throw badDateRequest(`Invalid ${fieldName}. Use ISO format YYYY-MM-DD.`, [
      { field: fieldName, message: 'Must be YYYY-MM-DD.' },
    ]);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utcMidnight = new Date(Date.UTC(year, month - 1, day));
  if (
    utcMidnight.getUTCFullYear() !== year ||
    utcMidnight.getUTCMonth() !== month - 1 ||
    utcMidnight.getUTCDate() !== day
  ) {
    throw badDateRequest(`Invalid calendar date for ${fieldName}: "${str}".`, [
      { field: fieldName, message: 'Invalid calendar date.' },
    ]);
  }
  return { iso: str, utcMidnight };
}

function addisMidnightToUtc(utcMidnight) {
  return new Date(utcMidnight.getTime() - ADDIS_OFFSET_MS);
}

/**
 * Validates and resolves dashboard period filters in Africa/Addis_Ababa timezone.
 * All intervals are half-open [fromUtc, toUtcExclusive) with timestamps stored in UTC.
 *
 * Supported query params:
 * - dateRange: '7d' | '30d' | 'all' | 'custom' (defaults to '30d')
 * - from, to: required when dateRange === 'custom' (YYYY-MM-DD)
 */
export function parseDashboardDateRange(query = {}, { now = new Date() } = {}) {
  const rawRange = String(query.dateRange || '30d').trim().toLowerCase();
  if (!['7d', '30d', 'all', 'custom'].includes(rawRange)) {
    throw badDateRequest('Invalid dateRange. Allowed values: 7d, 30d, all, custom.', [
      { field: 'dateRange', message: 'Must be 7d, 30d, all, or custom.' },
    ]);
  }

  const todayAddisIso = formatAddisIsoDate(now);
  const { utcMidnight: todayAddisMidnight } = parseStrictIsoDate(todayAddisIso, 'today');

  if (rawRange === 'all') {
    return {
      dateRange: 'all',
      timezone: ADDIS_ABABA_TZ,
      fromDate: null,
      toDate: todayAddisIso,
      fromUtc: null,
      toUtcExclusive: now,
      effectiveToUtc: now,
      fromSql: null,
      toSql: toUtcSql(now),
      prevFromUtc: null,
      prevToUtcExclusive: null,
      prevFromSql: null,
      prevToSql: null,
      days: null,
      isFullyFuture: false,
      isPartiallyFuture: false,
      trendLabel: null,
      bucketGranularity: 'week',
    };
  }

  let fromMidnight;
  let toMidnight;
  let fromDate;
  let toDate;
  let trendLabel;

  if (rawRange === '7d' || rawRange === '30d') {
    const span = rawRange === '7d' ? 7 : 30;
    toMidnight = todayAddisMidnight;
    fromMidnight = new Date(todayAddisMidnight.getTime() - (span - 1) * DAY_MS);
    fromDate = fromMidnight.toISOString().slice(0, 10);
    toDate = todayAddisIso;
    trendLabel = rawRange === '7d' ? 'vs previous 7 days' : 'vs previous 30 days';
  } else {
    if (!query.from || !query.to) {
      throw badDateRequest('Both "from" and "to" ISO dates (YYYY-MM-DD) are required for custom range.', [
        ...(!query.from ? [{ field: 'from', message: 'Start date is required.' }] : []),
        ...(!query.to ? [{ field: 'to', message: 'End date is required.' }] : []),
      ]);
    }
    const parsedFrom = parseStrictIsoDate(query.from, 'from');
    const parsedTo = parseStrictIsoDate(query.to, 'to');
    if (parsedFrom.utcMidnight.getTime() > parsedTo.utcMidnight.getTime()) {
      throw badDateRequest('Start date ("from") must be on or before end date ("to").', [
        { field: 'from', message: 'Start date cannot be after end date.' },
      ]);
    }
    const daysCheck =
      Math.round((parsedTo.utcMidnight.getTime() - parsedFrom.utcMidnight.getTime()) / DAY_MS) + 1;
    if (daysCheck > MAX_RANGE_DAYS) {
      throw badDateRequest(`Date range cannot exceed ${MAX_RANGE_DAYS} days.`, [
        { field: 'to', message: `Maximum allowed range is ${MAX_RANGE_DAYS} days.` },
      ]);
    }
    fromMidnight = parsedFrom.utcMidnight;
    toMidnight = parsedTo.utcMidnight;
    fromDate = parsedFrom.iso;
    toDate = parsedTo.iso;
    trendLabel = 'vs previous period';
  }

  const days = Math.round((toMidnight.getTime() - fromMidnight.getTime()) / DAY_MS) + 1;
  const fromUtc = addisMidnightToUtc(fromMidnight);
  const toUtcExclusive = addisMidnightToUtc(new Date(toMidnight.getTime() + DAY_MS));

  const isFullyFuture = fromUtc.getTime() >= now.getTime();
  const isPartiallyFuture = !isFullyFuture && toUtcExclusive.getTime() > now.getTime();
  const effectiveToUtc = isFullyFuture
    ? fromUtc
    : isPartiallyFuture
      ? now
      : toUtcExclusive;

  const prevFromUtc = new Date(fromUtc.getTime() - days * DAY_MS);
  const prevToUtcExclusive = fromUtc;

  return {
    dateRange: rawRange,
    timezone: ADDIS_ABABA_TZ,
    fromDate,
    toDate,
    fromUtc,
    toUtcExclusive,
    effectiveToUtc,
    fromSql: toUtcSql(fromUtc),
    toSql: toUtcSql(effectiveToUtc),
    prevFromUtc,
    prevToUtcExclusive,
    prevFromSql: toUtcSql(prevFromUtc),
    prevToSql: toUtcSql(prevToUtcExclusive),
    days,
    isFullyFuture,
    isPartiallyFuture,
    trendLabel,
    bucketGranularity: days <= 31 ? 'day' : 'week',
  };
}

/**
 * Computes percentage change vs previous period safely (never Infinity or NaN).
 * When previous === 0, returns trendPct = null with trendState = 'new' (if current > 0) or 'flat'.
 */
export function computeTrend(current, previous, trendLabel = null) {
  const curr = Number(current ?? 0);
  const prev = previous === null || previous === undefined ? null : Number(previous);

  if (!trendLabel || prev === null) {
    return {
      trendPct: null,
      trendDirection: 'flat',
      trendState: 'none',
      trendLabel: null,
      previousValue: null,
    };
  }

  if (prev === 0) {
    return {
      trendPct: null,
      trendDirection: curr > 0 ? 'up' : 'flat',
      trendState: curr > 0 ? 'new' : 'flat',
      trendLabel,
      previousValue: 0,
    };
  }

  const delta = ((curr - prev) / prev) * 100;
  const rounded = Math.round(Math.abs(delta) * 10) / 10;
  return {
    trendPct: rounded,
    trendDirection: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
    trendState: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
    trendLabel,
    previousValue: prev,
  };
}

/**
 * Builds ordered Addis Ababa local date labels for daily or weekly buckets across a date range.
 */
export function buildAddisBuckets(range) {
  if (!range.fromDate || range.isFullyFuture) return [];
  const start = parseStrictIsoDate(range.fromDate, 'from').utcMidnight;
  const effEndIso = formatAddisIsoDate(new Date(range.effectiveToUtc.getTime() - 1));
  const end = parseStrictIsoDate(effEndIso, 'to').utcMidnight;
  if (end.getTime() < start.getTime()) return [];

  const buckets = [];
  if (range.bucketGranularity === 'day') {
    for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
      const d = new Date(t);
      const iso = d.toISOString().slice(0, 10);
      const shortLabel = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      buckets.push({ key: iso, label: shortLabel, startIso: iso, endIso: iso });
    }
  } else {
    let idx = 0;
    for (let t = start.getTime(); t <= end.getTime(); t += 7 * DAY_MS) {
      idx += 1;
      const bStart = new Date(t);
      const bEnd = new Date(Math.min(t + 6 * DAY_MS, end.getTime()));
      const startIso = bStart.toISOString().slice(0, 10);
      const endIso = bEnd.toISOString().slice(0, 10);
      const shortLabel = bStart.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      buckets.push({ key: `w${idx}:${startIso}`, label: shortLabel, startIso, endIso });
    }
  }
  return buckets;
}

export function findBucketKeyForDate(buckets, isoDate) {
  if (!isoDate || !buckets.length) return null;
  for (const b of buckets) {
    if (isoDate >= b.startIso && isoDate <= b.endIso) return b.key;
  }
  return null;
}
