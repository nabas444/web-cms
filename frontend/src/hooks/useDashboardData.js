import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAdminDashboard } from '../api/endpoints/admin.js';

/**
 * Central System Admin dashboard hook (FR-017: aggregate data only).
 * Consumes live MySQL aggregates, trends, charts, calendar events, and filter options
 * from `GET /api/v1/admin/dashboard` with AbortController support.
 */
export function useDashboardData(apiParams = {}) {
  const query = useQuery({
    queryKey: ['admin-dashboard', apiParams],
    queryFn: ({ signal }) => getAdminDashboard(apiParams, { signal }),
  });

  const derived = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
        period: null,
        filterOptions: { campuses: [], colleges: [] },
        kpis: [],
        topColleges: [],
        overallApprovalRate: null,
        approvalSplit: [],
        usageSeries: [],
        usageTrend: null,
        health: null,
        calendarEvents: [],
      };
    }

    const liveAgg = raw.aggregates || {};
    const liveHealth = raw.health || null;
    const completedTrend = raw.trends?.completed || null;
    const isFuture = Boolean(raw.period?.isFullyFuture);

    const kpis = [
      {
        id: 'colleges',
        label: 'Colleges',
        value: Number(liveAgg.collegesActive ?? 0),
        hint: 'Current total (ignores date filter)',
        accent: 'cobalt',
        icon: 'Building2',
      },
      {
        id: 'ai-docs',
        label: 'AI Knowledge Docs',
        value: Number(liveAgg.indexedKnowledgeVersions ?? 0),
        hint: 'Current indexed total (ignores date filter)',
        accent: 'sky',
        icon: 'Sparkles',
      },
      {
        id: 'completed-clearances',
        label: 'Completed Clearances',
        value: Number(liveAgg.requestsCompleted ?? 0),
        hint: isFuture
          ? 'Selected period is in the future'
          : `${Number(liveAgg.requestsInReview ?? 0)} currently in review`,
        trendPct: isFuture ? null : completedTrend?.trendPct ?? null,
        trendDirection: completedTrend?.trendDirection || 'flat',
        trendState: isFuture ? 'none' : completedTrend?.trendState || 'none',
        trendLabel: completedTrend?.trendLabel || null,
        accent: 'emerald',
        icon: 'FileCheck2',
      },
      {
        id: 'admins-officers',
        label: 'Active Admins & Officers',
        value: Number(liveAgg.activeAdminsAndOfficers ?? liveAgg.activeUsers ?? 0),
        hint: 'Current staff total (ignores date filter)',
        accent: 'indigo',
        icon: 'Users',
      },
    ];

    const filterOptions = {
      campuses: Array.isArray(raw.filterOptions?.campuses) ? raw.filterOptions.campuses : [],
      colleges: Array.isArray(raw.filterOptions?.colleges) ? raw.filterOptions.colleges : [],
    };

    return {
      period: raw.period || null,
      filterOptions,
      kpis,
      topColleges: Array.isArray(raw.topColleges) ? raw.topColleges : [],
      overallApprovalRate:
        typeof raw.overallApprovalRate === 'number' ? raw.overallApprovalRate : null,
      approvalSplit: Array.isArray(raw.approvalSplit) ? raw.approvalSplit : [],
      usageSeries: Array.isArray(raw.usageSeries) ? raw.usageSeries : [],
      usageTrend: raw.trends?.usage || null,
      health: liveHealth,
      calendarEvents: Array.isArray(raw.calendarEvents) ? raw.calendarEvents : [],
    };
  }, [query.data]);

  return {
    ...derived,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
