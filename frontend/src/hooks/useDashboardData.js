import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAdminDashboard } from '../api/endpoints/admin.js';

/**
 * @typedef {Object} DashboardFiltersState
 * @property {'7d'|'30d'|'custom'} dateRange
 * @property {string} customStart - YYYY-MM-DD
 * @property {string} customEnd - YYYY-MM-DD
 * @property {string} campus - 'ALL' or campus name
 * @property {string} college - 'ALL' or college code
 */

/**
 * @typedef {Object} KpiMetric
 * @property {string} id
 * @property {string} label
 * @property {number} value
 * @property {number} trendPct
 * @property {'up'|'down'} trendDirection
 * @property {string} trendLabel
 * @property {'cobalt'|'sky'|'emerald'|'indigo'} accent
 * @property {string} icon
 */

/**
 * @typedef {Object} CollegePerformanceItem
 * @property {string} code
 * @property {string} name
 * @property {string} shortName
 * @property {string} campus
 * @property {number} completionRate
 * @property {number} completedCount
 * @property {number} avgHours
 */

/**
 * @typedef {Object} PendingAdminApproval
 * @property {number} id
 * @property {string} username
 * @property {string} email
 * @property {string} userId
 * @property {string} roleRequested
 * @property {string} campus
 * @property {string} college
 * @property {string} collegeCode
 * @property {'Pending'|'Approved'|'Rejected'} status
 * @property {string} requestedAt
 */

export const CAMPUS_OPTIONS = [
  '6 Kilo Main',
  '5 Kilo (AAiT)',
  '4 Kilo (CNCS)',
  'Black Lion (CHS)',
  'Lideta (EiABC)',
];

export const COLLEGE_CATALOG = [
  {
    code: 'AAIT',
    name: 'AAiT — Institute of Technology',
    shortName: 'AAiT',
    campus: '5 Kilo (AAiT)',
    baseRate: 93.4,
    completed30d: 412,
    avgHours: 18,
    regularShare: 74,
  },
  {
    code: 'CNCS',
    name: 'College of Natural & Computational Sciences',
    shortName: 'CNCS',
    campus: '4 Kilo (CNCS)',
    baseRate: 88.2,
    completed30d: 356,
    avgHours: 22,
    regularShare: 78,
  },
  {
    code: 'CBE',
    name: 'College of Business & Economics',
    shortName: 'CBE',
    campus: '6 Kilo Main',
    baseRate: 81.6,
    completed30d: 318,
    avgHours: 26,
    regularShare: 58,
  },
  {
    code: 'CHS',
    name: 'College of Health Sciences',
    shortName: 'CHS',
    campus: 'Black Lion (CHS)',
    baseRate: 76.8,
    completed30d: 264,
    avgHours: 29,
    regularShare: 82,
  },
  {
    code: 'CSS',
    name: 'College of Social Sciences',
    shortName: 'CSS',
    campus: '6 Kilo Main',
    baseRate: 69.5,
    completed30d: 210,
    avgHours: 34,
    regularShare: 64,
  },
  {
    code: 'EIABC',
    name: 'EiABC — Architecture & Building Construction',
    shortName: 'EiABC',
    campus: 'Lideta (EiABC)',
    baseRate: 64.2,
    completed30d: 148,
    avgHours: 37,
    regularShare: 71,
  },
];

const INITIAL_PENDING_APPROVALS = [
  {
    id: 1,
    username: 'Dawit Bekele',
    email: 'dawit.bekele@aau.edu.et',
    userId: 'AAU-CA-1042',
    roleRequested: 'College Admin',
    campus: '5 Kilo (AAiT)',
    college: 'AAiT — Institute of Technology',
    collegeCode: 'AAIT',
    status: 'Pending',
    requestedAt: '2026-12-12',
  },
  {
    id: 2,
    username: 'Selamawit Girma',
    email: 'selamawit.girma@aau.edu.et',
    userId: 'AAU-OF-2189',
    roleRequested: 'Registrar Officer',
    campus: '4 Kilo (CNCS)',
    college: 'College of Natural & Computational Sciences',
    collegeCode: 'CNCS',
    status: 'Pending',
    requestedAt: '2026-12-12',
  },
  {
    id: 3,
    username: 'Tewodros Haile',
    email: 'tewodros.haile@aau.edu.et',
    userId: 'AAU-OF-2214',
    roleRequested: 'Library Officer',
    campus: '6 Kilo Main',
    college: 'College of Business & Economics',
    collegeCode: 'CBE',
    status: 'Pending',
    requestedAt: '2026-12-11',
  },
  {
    id: 4,
    username: 'Hanna Tesfaye',
    email: 'hanna.tesfaye@aau.edu.et',
    userId: 'AAU-CA-1051',
    roleRequested: 'College Admin',
    campus: 'Black Lion (CHS)',
    college: 'College of Health Sciences',
    collegeCode: 'CHS',
    status: 'Pending',
    requestedAt: '2026-12-11',
  },
  {
    id: 5,
    username: 'Mulugeta Assefa',
    email: 'mulugeta.assefa@aau.edu.et',
    userId: 'AAU-OF-2307',
    roleRequested: 'Financial Services Officer',
    campus: '6 Kilo Main',
    college: 'College of Social Sciences',
    collegeCode: 'CSS',
    status: 'Pending',
    requestedAt: '2026-12-10',
  },
  {
    id: 6,
    username: 'Blen Kebede',
    email: 'blen.kebede@aau.edu.et',
    userId: 'AAU-OF-2345',
    roleRequested: 'Substitute Approver',
    campus: 'Lideta (EiABC)',
    college: 'EiABC — Architecture & Building Construction',
    collegeCode: 'EIABC',
    status: 'Approved',
    requestedAt: '2026-12-09',
  },
  {
    id: 7,
    username: 'Robel Negash',
    email: 'robel.negash@aau.edu.et',
    userId: 'AAU-OF-2398',
    roleRequested: 'Department Officer',
    campus: '5 Kilo (AAiT)',
    college: 'AAiT — Institute of Technology',
    collegeCode: 'AAIT',
    status: 'Pending',
    requestedAt: '2026-12-08',
  },
  {
    id: 8,
    username: 'Rahel Solomon',
    email: 'rahel.solomon@aau.edu.et',
    userId: 'AAU-OF-2411',
    roleRequested: 'Student Services Officer',
    campus: '4 Kilo (CNCS)',
    college: 'College of Natural & Computational Sciences',
    collegeCode: 'CNCS',
    status: 'Rejected',
    requestedAt: '2026-12-07',
  },
];

const USAGE_SERIES_7D = [
  { label: 'Mon', clearanceVolume: 48, aiQueries: 32, rate: 58 },
  { label: 'Tue', clearanceVolume: 64, aiQueries: 46, rate: 71 },
  { label: 'Wed', clearanceVolume: 55, aiQueries: 41, rate: 64 },
  { label: 'Thu', clearanceVolume: 79, aiQueries: 58, rate: 82 },
  { label: 'Fri', clearanceVolume: 72, aiQueries: 52, rate: 76 },
  { label: 'Sat', clearanceVolume: 61, aiQueries: 39, rate: 68 },
  { label: 'Sun', clearanceVolume: 86, aiQueries: 64, rate: 88 },
];

const USAGE_SERIES_30D = [
  { label: 'Wk 1', clearanceVolume: 182, aiQueries: 118, rate: 54 },
  { label: 'Wk 2', clearanceVolume: 236, aiQueries: 164, rate: 69 },
  { label: 'Wk 3', clearanceVolume: 198, aiQueries: 149, rate: 61 },
  { label: 'Wk 4', clearanceVolume: 274, aiQueries: 205, rate: 78 },
  { label: 'Wk 5', clearanceVolume: 248, aiQueries: 186, rate: 73 },
  { label: 'Wk 6', clearanceVolume: 292, aiQueries: 228, rate: 84 },
  { label: 'Wk 7', clearanceVolume: 265, aiQueries: 212, rate: 79 },
  { label: 'Wk 8', clearanceVolume: 318, aiQueries: 254, rate: 89 },
];

const CALENDAR_EVENTS = [
  { dayOffset: 0, title: 'Weekly Registrar clearance audit' },
  { dayOffset: 2, title: 'Undergraduate Form CWR/01/2015 cutoff' },
  { dayOffset: 5, title: 'AI Knowledge base policy indexing window' },
  { dayOffset: 9, title: '6 Kilo graduating record handover (BR-055)' },
];

function computeRangeFactor(filters) {
  if (filters.dateRange === '7d') return 0.28;
  if (filters.dateRange === 'custom') {
    if (filters.customStart && filters.customEnd) {
      const start = new Date(filters.customStart);
      const end = new Date(filters.customEnd);
      const days = Math.round((end - start) / 86400000) + 1;
      if (Number.isNaN(days) || days <= 0) return 0;
      return Math.min(2.5, Math.max(0.15, days / 30));
    }
    return 0.65;
  }
  return 1;
}

/**
 * Central dashboard analytics hook combining live `/api/v1/admin/dashboard` aggregates
 * with structured mock series & approval workflow rows so real analytics endpoints
 * can replace the mock layer without altering UI components.
 *
 * @param {DashboardFiltersState} filters
 */
export function useDashboardData(filters) {
  const [approvals, setApprovals] = useState(INITIAL_PENDING_APPROVALS);

  const query = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: getAdminDashboard,
  });

  const updateApprovalStatus = useCallback((id, nextStatus) => {
    setApprovals((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: nextStatus } : item))
    );
  }, []);

  const availableColleges = useMemo(() => {
    if (filters.campus === 'ALL') return COLLEGE_CATALOG;
    return COLLEGE_CATALOG.filter((c) => c.campus === filters.campus);
  }, [filters.campus]);

  const derived = useMemo(() => {
    const rangeFactor = computeRangeFactor(filters);
    const liveAgg = query.data?.aggregates || null;
    const liveHealth = query.data?.health || null;

    const matchedColleges = COLLEGE_CATALOG.filter((c) => {
      if (filters.campus !== 'ALL' && c.campus !== filters.campus) return false;
      if (filters.college !== 'ALL' && c.code !== filters.college) return false;
      return true;
    });

    const isInvalidCustomRange = rangeFactor === 0;
    const scopeRatio =
      matchedColleges.length > 0 ? matchedColleges.length / COLLEGE_CATALOG.length : 0;

    // Top 5 college performance bars (sorted descending)
    const topColleges = isInvalidCustomRange
      ? []
      : [...matchedColleges]
          .sort((a, b) => b.baseRate - a.baseRate)
          .slice(0, 5)
          .map((col, idx) => {
            const delta = filters.dateRange === '7d' ? 1.8 - idx * 0.4 : 0;
            const completionRate = Math.min(
              99.2,
              Math.max(42, Number((col.baseRate + delta).toFixed(1)))
            );
            return {
              code: col.code,
              name: col.name,
              shortName: col.shortName,
              campus: col.campus,
              completionRate,
              completedCount: Math.max(1, Math.round(col.completed30d * rangeFactor)),
              avgHours: col.avgHours,
            };
          });

    // Overall clearance approval rate donut (Regular vs Evening / Graduate)
    const overallApprovalRate =
      topColleges.length > 0
        ? Math.round(
            topColleges.reduce((sum, item) => sum + item.completionRate, 0) / topColleges.length
          )
        : 0;

    const avgRegularShare =
      matchedColleges.length > 0
        ? Math.round(
            matchedColleges.reduce((sum, item) => sum + item.regularShare, 0) /
              matchedColleges.length
          )
        : 0;

    const approvalSplit =
      isInvalidCustomRange || matchedColleges.length === 0
        ? []
        : [
            { name: 'Regular UG', value: avgRegularShare },
            { name: 'Evening & Grad', value: 100 - avgRegularShare },
          ];

    // Usage area/line chart
    const baseSeries = filters.dateRange === '7d' ? USAGE_SERIES_7D : USAGE_SERIES_30D;
    const usageSeries =
      isInvalidCustomRange || matchedColleges.length === 0
        ? []
        : baseSeries.map((pt, idx) => {
            const scaledClearances = Math.max(
              1,
              Math.round(pt.clearanceVolume * scopeRatio * (filters.dateRange === 'custom' ? rangeFactor : 1))
            );
            const scaledAi = Math.max(
              1,
              Math.round(pt.aiQueries * scopeRatio * (filters.dateRange === 'custom' ? rangeFactor : 1))
            );
            const rateAdj = Math.min(96, Math.max(35, Math.round(pt.rate + (scopeRatio < 1 ? (idx % 2 === 0 ? 3 : -2) : 0))));
            return {
              label: pt.label,
              clearanceVolume: scaledClearances,
              aiQueries: scaledAi,
              usagePct: rateAdj,
            };
          });

    const usageDeltaPct = filters.dateRange === '7d' ? 8.4 : 12.5;

    // Pending approvals filtered by campus / college
    const filteredApprovals = approvals.filter((row) => {
      if (filters.campus !== 'ALL' && row.campus !== filters.campus) return false;
      if (filters.college !== 'ALL' && row.collegeCode !== filters.college) return false;
      return true;
    });

    // KPI values blend live backend totals when unfiltered, scaling naturally under filters
    const totalColleges =
      filters.campus === 'ALL' && filters.college === 'ALL' && liveAgg
        ? liveAgg.collegesActive
        : matchedColleges.length;

    const aiKnowledgeDocs =
      liveAgg && filters.campus === 'ALL' && filters.college === 'ALL'
        ? Math.max(liveAgg.indexedKnowledgeVersions, 0)
        : Math.round((liveAgg?.indexedKnowledgeVersions ?? 14) * Math.max(scopeRatio, 0.25));

    const completedClearances = isInvalidCustomRange
      ? 0
      : filters.campus === 'ALL' &&
          filters.college === 'ALL' &&
          filters.dateRange === '30d' &&
          liveAgg
        ? liveAgg.requestsCompleted
        : topColleges.reduce((sum, col) => sum + col.completedCount, 0);

    const activeAdminsOfficers =
      filters.campus === 'ALL' && filters.college === 'ALL' && liveAgg
        ? liveAgg.activeUsers
        : Math.max(
            matchedColleges.length > 0 ? 4 : 0,
            Math.round((liveAgg?.activeUsers ?? 21) * scopeRatio)
          );

    /** @type {KpiMetric[]} */
    const kpis = [
      {
        id: 'colleges',
        label: 'Colleges',
        value: totalColleges,
        trendPct: 4.2,
        trendDirection: 'up',
        trendLabel: 'vs last month',
        accent: 'cobalt',
        icon: 'Building2',
      },
      {
        id: 'ai-docs',
        label: 'AI Knowledge Docs',
        value: aiKnowledgeDocs,
        trendPct: 14.3,
        trendDirection: 'up',
        trendLabel: 'vs last month',
        accent: 'sky',
        icon: 'Sparkles',
      },
      {
        id: 'completed-clearances',
        label: 'Completed Clearances',
        value: completedClearances,
        trendPct: filters.dateRange === '7d' ? 9.6 : 12.5,
        trendDirection: 'up',
        trendLabel: filters.dateRange === '7d' ? 'vs prior 7d' : 'vs last month',
        accent: 'emerald',
        icon: 'FileCheck2',
      },
      {
        id: 'admins-officers',
        label: 'Active Admins & Officers',
        value: activeAdminsOfficers,
        trendPct: 2.8,
        trendDirection: 'up',
        trendLabel: 'vs last month',
        accent: 'indigo',
        icon: 'Users',
      },
    ];

    const today = new Date();
    const calendarEvents = CALENDAR_EVENTS.map((ev) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ev.dayOffset);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
        date.getDate()
      ).padStart(2, '0')}`;
      return { date: iso, title: ev.title };
    });

    return {
      kpis,
      topColleges,
      overallApprovalRate,
      approvalSplit,
      usageSeries,
      usageDeltaPct,
      approvals: filteredApprovals,
      health: liveHealth,
      calendarEvents,
    };
  }, [query.data, filters, approvals]);

  return {
    ...derived,
    availableColleges,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    updateApprovalStatus,
  };
}
