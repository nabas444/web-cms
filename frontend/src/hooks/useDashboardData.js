import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAdminDashboard } from '../api/endpoints/admin.js';

/**
 * Central System Admin dashboard hook (FR-017: aggregate data only).
 * Consumes live MySQL aggregates from `GET /api/v1/admin/dashboard` with zero
 * hard-coded rows, mock catalogs, or fabricated percentages.
 */
export function useDashboardData() {
  const query = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: getAdminDashboard,
  });

  const derived = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
        kpis: [],
        topColleges: [],
        overallApprovalRate: null,
        approvalSplit: [],
        usageSeries: [],
        usageDeltaPct: null,
        health: null,
        calendarEvents: [],
      };
    }

    const liveAgg = raw.aggregates || {};
    const liveHealth = raw.health || null;

    const kpis = [
      {
        id: 'colleges',
        label: 'Colleges',
        value: Number(liveAgg.collegesActive ?? 0),
        hint: 'Active colleges, schools & institutes',
        accent: 'cobalt',
        icon: 'Building2',
      },
      {
        id: 'ai-docs',
        label: 'AI Knowledge Docs',
        value: Number(liveAgg.indexedKnowledgeVersions ?? 0),
        hint: 'Indexed official policy versions',
        accent: 'sky',
        icon: 'Sparkles',
      },
      {
        id: 'completed-clearances',
        label: 'Completed Clearances',
        value: Number(liveAgg.requestsCompleted ?? 0),
        hint: `${Number(liveAgg.requestsInReview ?? 0)} currently in review`,
        accent: 'emerald',
        icon: 'FileCheck2',
      },
      {
        id: 'admins-officers',
        label: 'Active Admins & Officers',
        value: Number(liveAgg.activeUsers ?? 0),
        hint: 'Active registered accounts',
        accent: 'indigo',
        icon: 'Users',
      },
    ];

    return {
      kpis,
      topColleges: Array.isArray(raw.topColleges) ? raw.topColleges : [],
      overallApprovalRate:
        typeof raw.overallApprovalRate === 'number' ? raw.overallApprovalRate : null,
      approvalSplit: Array.isArray(raw.approvalSplit) ? raw.approvalSplit : [],
      usageSeries: Array.isArray(raw.usageSeries) ? raw.usageSeries : [],
      usageDeltaPct: typeof raw.usageDeltaPct === 'number' ? raw.usageDeltaPct : null,
      health: liveHealth,
      calendarEvents: Array.isArray(raw.calendarEvents) ? raw.calendarEvents : [],
    };
  }, [query.data]);

  return {
    ...derived,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
