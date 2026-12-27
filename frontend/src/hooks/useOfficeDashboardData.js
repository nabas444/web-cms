import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getOfficeDashboard } from '../api/endpoints/office.js';

const OFFICE_PROFILES = {
  REGISTRAR: {
    subtitle: 'Final sign-off & QR-verified completion PDFs.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Ready once all preceding offices approve.',
    pendingLabel: 'Awaiting Final Sign-Off',
    overdueLabel: 'Overdue Final Reviews',
    resubmittedLabel: 'Resubmitted to Registrar',
    fourthMetric: 'waiting',
    waitingLabel: 'Waiting on Earlier Offices',
    waitingHint: 'Locked until earlier stages approve',
    decidedLabel: 'Completed Clearances',
    deadlineBadge: 'Registrar',
  },
  LIBRARY: {
    subtitle: 'Book returns, thesis copies, and library obligations.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Local and cross-college library checks in arrival order.',
    pendingLabel: 'Awaiting Book & Asset Check',
    overdueLabel: 'Overdue Library Checks',
    resubmittedLabel: 'Resubmitted to Library',
    decidedLabel: 'Cleared by Library',
    deadlineBadge: 'Library',
  },
  FINANCIAL_SERVICES: {
    subtitle: 'Tuition, cost-sharing, and sponsorship clearance.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Self-sponsored & foreign students; government-sponsored auto-skips.',
    pendingLabel: 'Awaiting Fee & Sponsorship Check',
    overdueLabel: 'Overdue Financial Reviews',
    resubmittedLabel: 'Resubmitted Receipts',
    decidedLabel: 'Cleared Financially',
    deadlineBadge: 'Finance',
  },
  DEPARTMENT: {
    subtitle: 'Department labs, equipment, and academic obligations.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'First stage for undergraduate and evening requests.',
    pendingLabel: 'Awaiting Academic & Lab Check',
    overdueLabel: 'Overdue Dept. Reviews',
    resubmittedLabel: 'Resubmitted to Department',
    decidedLabel: 'Approved by Department',
    deadlineBadge: 'Department',
  },
  DEAN_OF_STUDENTS: {
    subtitle: 'Dean of Students obligations and Lost Student ID verification.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'First stage for Lost Student ID requests.',
    pendingLabel: 'Awaiting Dean of Students Check',
    overdueLabel: 'Overdue Dean of Students Reviews',
    resubmittedLabel: 'Resubmitted Checks',
    decidedLabel: 'Cleared by Dean of Students',
    deadlineBadge: 'Dean of Students',
  },
  STUDENT_SERVICES: {
    subtitle: 'Dormitory, cafeteria, and student services obligations.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Dorm key handover and student services checks.',
    pendingLabel: 'Awaiting Dorm & Cafeteria Check',
    overdueLabel: 'Overdue Services Checks',
    resubmittedLabel: 'Resubmitted Checks',
    decidedLabel: 'Cleared by Student Services',
    deadlineBadge: 'Student Svc',
  },
  CAMPUS_POLICE: {
    subtitle: 'Woreda Police confirmation & Lost ID receipts.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Photo and receipt views are logged automatically.',
    pendingLabel: 'Awaiting Lost ID Verification',
    overdueLabel: 'Overdue Verifications',
    resubmittedLabel: 'Resubmitted Police Receipts',
    decidedLabel: 'Verified by Campus Police',
    deadlineBadge: 'Police',
  },
  DEFAULT: {
    subtitle: 'Sequential clearance review for your office.',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Approve or return requests in queue order.',
    pendingLabel: 'Awaiting My Action',
    overdueLabel: 'Overdue Tasks',
    resubmittedLabel: 'Resubmitted',
    decidedLabel: 'Approved by This Office',
    deadlineBadge: 'Office',
  },
};

/**
 * Tailored Approving Officer dashboard hook.
 * Strictly consumes live `GET /api/v1/office/dashboard` data with server-validated
 * period filters and AbortController support.
 */
export function useOfficeDashboardData(apiParams = {}) {
  const query = useQuery({
    queryKey: ['office-dashboard', apiParams],
    queryFn: ({ signal }) => getOfficeDashboard(apiParams, { signal }),
  });

  const derived = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
        period: null,
        office: null,
        profile: OFFICE_PROFILES.DEFAULT,
        isRegistrar: false,
        isCampusPolice: false,
        counts: null,
        kpis: [],
        queueTasks: [],
        scopeBreakdown: null,
        workloadSeries: [],
        calendarEvents: [],
      };
    }

    const typeCode = raw.office?.officeTypeCode || 'DEFAULT';
    const profile = OFFICE_PROFILES[typeCode] || OFFICE_PROFILES.DEFAULT;
    const isRegistrar = typeCode === 'REGISTRAR';
    const isCampusPolice = typeCode === 'CAMPUS_POLICE';
    const counts = raw.counts || {
      pending: 0,
      overdue: 0,
      resubmitted: 0,
      waiting: 0,
      decided: 0,
    };
    const decidedTrend = raw.trends?.decided || null;
    const isFuture = Boolean(raw.period?.isFullyFuture);

    const fourthKpi = isRegistrar
      ? {
          id: 'waiting',
          label: profile.waitingLabel,
          value: counts.waiting ?? 0,
          hint: profile.waitingHint,
          accent: 'indigo',
          icon: 'Clock',
        }
      : {
          id: 'decided',
          label: profile.decidedLabel,
          value: counts.decided ?? 0,
          hint: isFuture ? 'Selected period is in the future' : 'Approved in selected period',
          trendPct: isFuture ? null : decidedTrend?.trendPct ?? null,
          trendDirection: decidedTrend?.trendDirection || 'flat',
          trendState: isFuture ? 'none' : decidedTrend?.trendState || 'none',
          trendLabel: decidedTrend?.trendLabel || null,
          accent: 'emerald',
          icon: 'FileCheck2',
        };

    const kpis = [
      {
        id: 'pending',
        label: profile.pendingLabel,
        value: counts.pending ?? 0,
        hint:
          raw.office?.scopeType === 'CROSS_COLLEGE'
            ? 'Current cross-college & local queue'
            : 'Current queue (ignores date filter)',
        accent: 'cobalt',
        icon: 'Inbox',
      },
      {
        id: 'overdue',
        label: profile.overdueLabel,
        value: counts.overdue ?? 0,
        hint: counts.overdue > 0 ? 'Current tasks past SLA' : 'All current tasks within SLA',
        accent: counts.overdue > 0 ? 'danger' : 'amber',
        icon: 'AlertTriangle',
      },
      {
        id: 'resubmitted',
        label: profile.resubmittedLabel,
        value: counts.resubmitted ?? 0,
        hint: 'Current resubmitted queue',
        accent: 'sky',
        icon: 'RotateCcw',
      },
      fourthKpi,
    ];

    const queueTasks = (raw.previewTasks || []).map((task) => {
      const state = String(task.displayState || '').toUpperCase();
      const isGated =
        state === 'WAITING' || state === 'WAITING_EARLIER' || task.canApprove === false;
      return { ...task, isGated };
    });

    return {
      period: raw.period || null,
      office: raw.office,
      profile,
      isRegistrar,
      isCampusPolice,
      counts,
      kpis,
      queueTasks,
      scopeBreakdown: raw.scopeBreakdown || null,
      workloadSeries: Array.isArray(raw.workloadSeries) ? raw.workloadSeries : [],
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
