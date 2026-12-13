import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getOfficeDashboard } from '../api/endpoints/office.js';

const OFFICE_PROFILES = {
  REGISTRAR: {
    subtitle: 'Final sign-off & QR-verified completion PDFs (BR-015).',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Ready once all preceding offices approve (BR-028, BR-050).',
    pendingLabel: 'Awaiting Final Sign-Off',
    overdueLabel: 'Overdue Final Reviews',
    resubmittedLabel: 'Resubmitted to Registrar',
    fourthMetric: 'waiting',
    waitingLabel: 'Waiting on Earlier Offices',
    waitingHint: 'Locked until earlier stages approve (BR-028)',
    decidedLabel: 'Completed Clearances',
    deadlineBadge: 'Registrar',
    deadlines: [
      { dayOffset: 0, title: 'Daily Registrar final sign-off & PDF issuance' },
      { dayOffset: 3, title: 'Lost ID Payment 2 receipt verification batch' },
      { dayOffset: 7, title: '6 Kilo graduating record handover cutoff (BR-055)' },
    ],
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
    deadlines: [
      { dayOffset: 0, title: 'Overdue book & thesis return reconciliation' },
      { dayOffset: 4, title: 'Graduate thesis repository deposit check' },
      { dayOffset: 8, title: 'End-of-semester library clearance cutoff' },
    ],
  },
  FINANCIAL_SERVICES: {
    subtitle: 'Tuition, cost-sharing, and sponsorship clearance (FR-053).',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Self-sponsored & foreign students; government-sponsored auto-skips.',
    pendingLabel: 'Awaiting Fee & Sponsorship Check',
    overdueLabel: 'Overdue Financial Reviews',
    resubmittedLabel: 'Resubmitted Receipts',
    decidedLabel: 'Cleared Financially',
    deadlineBadge: 'Finance',
    deadlines: [
      { dayOffset: 0, title: 'Tuition & fee receipt verification run' },
      { dayOffset: 5, title: 'Sponsorship & cost-sharing ledger sync' },
    ],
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
    deadlines: [
      { dayOffset: 0, title: 'Department lab & borrowed equipment check' },
      { dayOffset: 4, title: 'Undergraduate Form CWR/01/2015 department cutoff' },
    ],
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
    deadlines: [
      { dayOffset: 0, title: 'Dormitory key & property return inspection' },
      { dayOffset: 5, title: 'Cafeteria card clearance verification' },
    ],
  },
  CAMPUS_POLICE: {
    subtitle: 'Woreda Police confirmation & Lost ID receipts (FR-082).',
    queueTitle: 'Clearance requests awaiting action',
    queueSubtitle: 'Photo and receipt views are logged automatically (FR-113).',
    pendingLabel: 'Awaiting Lost ID Verification',
    overdueLabel: 'Overdue Verifications',
    resubmittedLabel: 'Resubmitted Police Receipts',
    decidedLabel: 'Verified by Campus Police',
    deadlineBadge: 'Police',
    deadlines: [
      { dayOffset: 0, title: 'Woreda Police receipt confirmation check' },
      { dayOffset: 6, title: 'Lost ID access log compliance review' },
    ],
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
    deadlines: [
      { dayOffset: 0, title: 'Pending queue SLA check' },
      { dayOffset: 4, title: 'Semester clearance cutoff reminder' },
    ],
  },
};

const WORKLOAD_BASE = [
  { label: 'Mon', cleared: 5, received: 6, pace: 72 },
  { label: 'Tue', cleared: 8, received: 9, pace: 84 },
  { label: 'Wed', cleared: 6, received: 7, pace: 78 },
  { label: 'Thu', cleared: 10, received: 10, pace: 92 },
  { label: 'Fri', cleared: 9, received: 11, pace: 86 },
  { label: 'Today', cleared: 7, received: 8, pace: 88 },
];

/**
 * Tailored Approving Officer dashboard hook.
 * Wraps live `GET /api/v1/office/dashboard` with office-specific labels,
 * BR-028/BR-050 gating helpers, workload trend, and office deadlines.
 */
export function useOfficeDashboardData() {
  const query = useQuery({
    queryKey: ['office-dashboard'],
    queryFn: getOfficeDashboard,
  });

  const derived = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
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
          hint: 'Total recorded by this office',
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
            ? 'Cross-college & local queue'
            : 'Ready for review now',
        accent: 'cobalt',
        icon: 'Inbox',
      },
      {
        id: 'overdue',
        label: profile.overdueLabel,
        value: counts.overdue ?? 0,
        hint: counts.overdue > 0 ? 'Exceeds office SLA threshold' : 'All tasks within SLA',
        accent: counts.overdue > 0 ? 'danger' : 'amber',
        icon: 'AlertTriangle',
      },
      {
        id: 'resubmitted',
        label: profile.resubmittedLabel,
        value: counts.resubmitted ?? 0,
        hint: 'Corrected by students',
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

    const scale = Math.max(1, Math.round(((counts.pending || 0) + (counts.decided || 0)) / 3));
    const workloadSeries = WORKLOAD_BASE.map((pt) => ({
      label: pt.label,
      cleared: Math.max(1, Math.round((pt.cleared * scale) / 4)),
      received: Math.max(1, Math.round((pt.received * scale) / 4)),
      pacePct: pt.pace,
    }));

    const today = new Date();
    const calendarEvents = profile.deadlines.map((ev) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ev.dayOffset);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      return { date: iso, title: ev.title };
    });

    return {
      office: raw.office,
      profile,
      isRegistrar,
      isCampusPolice,
      counts,
      kpis,
      queueTasks,
      scopeBreakdown: raw.scopeBreakdown || null,
      workloadSeries,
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
