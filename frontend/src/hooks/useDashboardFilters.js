import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

export const DASHBOARD_DATE_PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
];

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

export function validateCustomDates(from, to) {
  if (!from || !to) return { valid: false, error: 'Select both start and end dates.' };
  if (!ISO_RE.test(from) || !ISO_RE.test(to)) {
    return { valid: false, error: 'Dates must use YYYY-MM-DD format.' };
  }
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = new Date(Date.UTC(fy, fm - 1, fd));
  const end = new Date(Date.UTC(ty, tm - 1, td));
  if (
    start.getUTCFullYear() !== fy ||
    start.getUTCMonth() !== fm - 1 ||
    start.getUTCDate() !== fd ||
    end.getUTCFullYear() !== ty ||
    end.getUTCMonth() !== tm - 1 ||
    end.getUTCDate() !== td
  ) {
    return { valid: false, error: 'Enter valid calendar dates.' };
  }
  if (start.getTime() > end.getTime()) {
    return { valid: false, error: 'Start date must be on or before end date.' };
  }
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (days > MAX_DAYS) {
    return { valid: false, error: `Date range cannot exceed ${MAX_DAYS} days.` };
  }
  return { valid: true, error: null, days };
}

function getDefaultCustomPair() {
  const now = new Date();
  // Shift to Africa/Addis_Ababa (UTC+3)
  const addisNow = new Date(now.getTime() + 3 * 3600 * 1000);
  const end = new Date(Date.UTC(addisNow.getUTCFullYear(), addisNow.getUTCMonth(), addisNow.getUTCDate()));
  const start = new Date(end.getTime() - 13 * 86400000);
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

/**
 * URL-query-string synchronized dashboard filter hook.
 * Keeps dateRange (7d | 30d | all | custom), from, to, and optional campus / collegeId
 * in the URL, validates custom ranges before Apply, and exposes clean server query params.
 */
export function useDashboardFilters({ includeScope = false } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaults = useMemo(() => getDefaultCustomPair(), []);

  const urlRange = searchParams.get('dateRange') || '30d';
  const validRange = ['7d', '30d', 'all', 'custom'].includes(urlRange) ? urlRange : '30d';
  const urlFrom = searchParams.get('from') || defaults.from;
  const urlTo = searchParams.get('to') || defaults.to;
  const campus = includeScope ? searchParams.get('campus') || 'ALL' : 'ALL';
  const collegeId = includeScope ? searchParams.get('collegeId') || 'ALL' : 'ALL';

  const [uiRange, setUiRange] = useState(validRange);
  const [draftFrom, setDraftFrom] = useState(urlFrom);
  const [draftTo, setDraftTo] = useState(urlTo);

  const customValidation = useMemo(
    () => validateCustomDates(draftFrom, draftTo),
    [draftFrom, draftTo]
  );

  const setDateRange = useCallback(
    (nextRange) => {
      setUiRange(nextRange);
      if (nextRange === 'custom') {
        // Wait for explicit Apply when switching to custom
        return;
      }
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextRange === '30d') next.delete('dateRange');
          else next.set('dateRange', nextRange);
          next.delete('from');
          next.delete('to');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const applyCustomRange = useCallback(() => {
    if (!customValidation.valid) return;
    setUiRange('custom');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('dateRange', 'custom');
        next.set('from', draftFrom);
        next.set('to', draftTo);
        return next;
      },
      { replace: true }
    );
  }, [customValidation.valid, draftFrom, draftTo, setSearchParams]);

  const setCampus = useCallback(
    (nextCampus) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!nextCampus || nextCampus === 'ALL') next.delete('campus');
          else next.set('campus', nextCampus);
          next.delete('collegeId');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const setCollegeId = useCallback(
    (nextCollegeId) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!nextCollegeId || nextCollegeId === 'ALL') next.delete('collegeId');
          else next.set('collegeId', nextCollegeId);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const resetFilters = useCallback(() => {
    const fresh = getDefaultCustomPair();
    setUiRange('30d');
    setDraftFrom(fresh.from);
    setDraftTo(fresh.to);
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const apiParams = useMemo(() => {
    const out = { dateRange: validRange };
    if (validRange === 'custom') {
      const check = validateCustomDates(urlFrom, urlTo);
      if (check.valid) {
        out.from = urlFrom;
        out.to = urlTo;
      } else {
        out.dateRange = '30d';
      }
    }
    if (includeScope) {
      if (campus && campus !== 'ALL') out.campus = campus;
      if (collegeId && collegeId !== 'ALL') out.collegeId = collegeId;
    }
    return out;
  }, [validRange, urlFrom, urlTo, includeScope, campus, collegeId]);

  const hasActiveFilters =
    validRange !== '30d' || (includeScope && (campus !== 'ALL' || collegeId !== 'ALL'));

  return {
    uiRange,
    activeRange: validRange,
    draftFrom,
    draftTo,
    setDraftFrom,
    setDraftTo,
    customError: uiRange === 'custom' ? customValidation.error : null,
    customApplyDisabled: !customValidation.valid,
    campus,
    collegeId,
    setDateRange,
    applyCustomRange,
    setCampus,
    setCollegeId,
    resetFilters,
    hasActiveFilters,
    apiParams,
  };
}
