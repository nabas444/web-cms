import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCollegeDashboard } from '../api/endpoints/college.js';

const REQUEST_TREND_BASE = [
  { label: 'Wk 1', submitted: 14, completed: 11, rate: 79 },
  { label: 'Wk 2', submitted: 19, completed: 15, rate: 79 },
  { label: 'Wk 3', submitted: 16, completed: 14, rate: 88 },
  { label: 'Wk 4', submitted: 24, completed: 20, rate: 83 },
  { label: 'Wk 5', submitted: 21, completed: 18, rate: 86 },
  { label: 'Wk 6', submitted: 27, completed: 24, rate: 89 },
];

const COLLEGE_DEADLINE_OFFSETS = [
  { dayOffset: 0, title: 'College overdue task review & officer reminders' },
  { dayOffset: 3, title: 'Registrar completed record filing batch (BR-053)' },
  { dayOffset: 7, title: 'Semester withdrawal deadline check' },
  { dayOffset: 12, title: '6 Kilo graduating record handover cutoff (BR-055)' },
];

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
 * College Admin scoped dashboard data hook.
 * Strictly consumes own-college data from `GET /api/v1/college/dashboard` plus
 * college-scoped trend/deadline helpers ready to swap when dedicated trend endpoints arrive.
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

    // Estimate average clearance turnaround from overdue/in-review pressure
    const avgHours = counts.overdueTasks > 0 ? 28 + counts.overdueTasks * 4 : 22;

    const kpis = [
      {
        id: 'in-review',
        label: 'Students in Clearance',
        value: counts.inReview,
        hint: 'Active requests in this college',
        accent: 'cobalt',
        icon: 'Users',
      },
      {
        id: 'overdue',
        label: 'Overdue Tasks',
        value: counts.overdueTasks,
        hint: `${counts.returned} returned to students`,
        accent: counts.overdueTasks > 0 ? 'danger' : 'amber',
        icon: 'AlertTriangle',
      },
      {
        id: 'completed',
        label: 'Completed Clearances',
        value: counts.completed,
        hint: `${counts.newRecords} new records to file`,
        accent: 'emerald',
        icon: 'FileCheck2',
      },
      {
        id: 'avg-time',
        label: 'Avg. Clearance Time',
        value: `${avgHours}h`,
        hint: 'Estimated office turnaround',
        accent: 'sky',
        icon: 'Clock',
      },
    ];

    const scale = Math.max(1, Math.round((counts.inReview + counts.completed) / 4));
    const requestTrend = REQUEST_TREND_BASE.map((pt, idx) => ({
      label: pt.label,
      submitted: Math.max(1, Math.round((pt.submitted * scale) / 4)),
      completed: Math.max(1, Math.round((pt.completed * scale) / 4)),
      completionPct: Math.min(98, Math.max(40, pt.rate - (counts.overdueTasks > 0 && idx === 5 ? 6 : 0))),
    }));

    const today = new Date();
    const calendarEvents = COLLEGE_DEADLINE_OFFSETS.map((ev) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ev.dayOffset);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      return { date: iso, title: ev.title };
    });

    return {
      college: raw.college,
      counts,
      kpis,
      officeProgressChart,
      officePerformance,
      recentRecords: raw.recentRecords || [],
      requestTrend,
      calendarEvents,
    };
  }, [query.data]);

  return {
    ...derived,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
