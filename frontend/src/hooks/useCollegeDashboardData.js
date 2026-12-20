import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCollegeDashboard } from '../api/endpoints/college.js';

function shortenOfficeName(title = '', idx = 0) {
  const cleaned = title
    .replace(/\bOffice\b/gi, '')
    .replace(/\bDepartment of\b/gi, 'Dept.')
    .replace(/\bDepartment\b/gi, 'Dept.')
    .replace(/\bCollege Library\b/gi, 'Library')
    .replace(/\bStudent Services\b/gi, 'Student Svc')
    .replace(/\bFinancial Services\b/gi, 'Finance')
    .replace(/\bCampus Police\b/gi, 'Police')
    .replace(/\bFaculty Advisor\b/gi, 'Advisor')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return `Office ${idx + 1}`;
  if (cleaned.length <= 12) return cleaned;
  return `${cleaned.slice(0, 11)}…`;
}

/**
 * College Admin scoped dashboard data hook (BR-007, FR-017).
 * Strictly consumes live own-college data from `GET /api/v1/college/dashboard`
 * with zero hard-coded series, calendar offsets, or fabricated estimates.
 */
export function useCollegeDashboardData() {
  const query = useQuery({
    queryKey: ['college-dashboard'],
    queryFn: getCollegeDashboard,
  });

  const derived = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
        college: null,
        counts: null,
        kpis: [],
        officeProgressChart: [],
        officePerformance: [],
        recentRecords: [],
        requestTrend: [],
        calendarEvents: [],
      };
    }

    const counts = raw.counts || {
      inReview: 0,
      overdueTasks: 0,
      returned: 0,
      completed: 0,
      newRecords: 0,
    };

    const officePerformance = raw.officePerformance || [];

    const officeProgressChart = officePerformance.slice(0, 5).map((o, idx) => {
      const approved = Number(o.approved || 0);
      const pending = Number(o.pending || 0);
      const overdue = Number(o.overdue || 0);
      const total = approved + pending + overdue;
      const completionRate = total > 0 ? Math.round((approved / total) * 100) : 0;
      return {
        code: String(o.officeId),
        name: o.title,
        shortName: shortenOfficeName(o.title, idx),
        completionRate,
        completedCount: approved,
        pending,
        overdue,
      };
    });

    const kpis = [
      {
        id: 'in-review',
        label: 'Students in Clearance',
        value: Number(counts.inReview ?? 0),
        hint: 'Active requests in this college',
        accent: 'cobalt',
        icon: 'Users',
      },
      {
        id: 'overdue',
        label: 'Overdue Tasks',
        value: Number(counts.overdueTasks ?? 0),
        hint: 'Tasks past SLA threshold',
        accent: counts.overdueTasks > 0 ? 'danger' : 'amber',
        icon: 'AlertTriangle',
      },
      {
        id: 'completed',
        label: 'Completed Clearances',
        value: Number(counts.completed ?? 0),
        hint: `${Number(counts.newRecords ?? 0)} new records to file`,
        accent: 'emerald',
        icon: 'FileCheck2',
      },
      {
        id: 'returned',
        label: 'Returned Requests',
        value: Number(counts.returned ?? 0),
        hint: 'Awaiting student correction',
        accent: 'sky',
        icon: 'RotateCcw',
      },
    ];

    return {
      college: raw.college,
      counts,
      kpis,
      officeProgressChart,
      officePerformance,
      recentRecords: raw.recentRecords || [],
      requestTrend: Array.isArray(raw.requestTrend) ? raw.requestTrend : [],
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
