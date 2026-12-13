import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getStudentDashboard } from '../api/endpoints/student.js';

function parseIsoDate(raw) {
  if (!raw) return null;
  const match = String(raw).match(/\d{4}-\d{2}-\d{2}/);
  if (!match) return null;
  const [y, m, d] = match[0].split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function formatShortDate(date) {
  if (!date) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function diffCalendarDays(targetDate) {
  if (!targetDate) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ms = targetDate.getTime() - today.getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

/**
 * Normalizes /api/v1/student/dashboard into progress-first UI view models
 * without inventing any data.
 */
export function useStudentDashboardData() {
  const query = useQuery({
    queryKey: ['student-dashboard'],
    queryFn: getStudentDashboard,
  });

  const derived = useMemo(() => {
    const data = query.data;
    if (!data) {
      return {
        currentRequest: null,
        progress: {
          approved: 0,
          total: 0,
          percent: 0,
          statusLabel: 'Not started',
          statusTone: 'neutral',
          nextStepLine: 'Select a clearance form below to begin.',
          ctaLabel: 'Start clearance',
          ctaTo: '/student/request',
        },
        deadline: null,
        recentActivity: [],
        announcements: [],
        forms: [],
        unreadNotices: 0,
      };
    }

    const current = data.currentRequest || null;
    const approved = data.kpis?.approvedOffices?.approved ?? 0;
    const total = data.kpis?.approvedOffices?.total ?? 0;
    const percent = total > 0 ? Math.round((approved / total) * 100) : 0;
    const pendingOffice = data.kpis?.pendingAt?.officeTitle || null;

    let statusLabel = 'Not started';
    let statusTone = 'neutral';
    let nextStepLine = 'Choose a clearance form below to begin.';
    let ctaLabel = 'Start clearance';
    let ctaTo = '/student/request';

    if (current) {
      if (current.status === 'COMPLETED') {
        statusLabel = 'Cleared';
        statusTone = 'success';
        nextStepLine = 'All offices approved — download your QR-verified PDF.';
        ctaLabel = 'Download PDF';
        ctaTo = `/student/requests/${current.requestId}/record`;
      } else if (current.status === 'RETURNED') {
        statusLabel = 'Action needed';
        statusTone = 'danger';
        nextStepLine = pendingOffice
          ? `Returned by ${pendingOffice} — fix flagged items and resubmit.`
          : 'Returned for correction — fix flagged items and resubmit.';
        ctaLabel = 'Fix & resubmit';
        ctaTo = `/student/requests/${current.requestId}/correct`;
      } else {
        statusLabel = 'In progress';
        statusTone = 'info';
        nextStepLine = pendingOffice
          ? `Waiting for ${pendingOffice} review.`
          : 'Your request is moving through sequential office review.';
        ctaLabel = 'View progress';
        ctaTo = `/student/requests/${current.requestId}`;
      }
    }

    // Derive deadline countdown purely from real deadlineReminder fields
    let deadline = null;
    if (data.deadlineReminder) {
      const targetDate =
        parseIsoDate(data.deadlineReminder.returnLimitDate) ||
        parseIsoDate(data.deadlineReminder.text);
      deadline = {
        daysLeft: diffCalendarDays(targetDate),
        dateLabel: formatShortDate(targetDate),
        details: data.deadlineReminder.text,
        isReturnLimit: Boolean(data.deadlineReminder.returnLimitDate),
      };
    }

    // Derive recent office activity from real decidedAt timestamps on currentRequest.route
    const recentActivity = (current?.route || [])
      .filter((s) => s.decidedAt)
      .sort((a, b) => new Date(b.decidedAt) - new Date(a.decidedAt))
      .slice(0, 4)
      .map((s) => ({
        id: `step-${s.taskId || s.sequenceNo}`,
        title: s.officeTitle,
        state: s.state,
        decidedAt: s.decidedAt,
      }));

    return {
      currentRequest: current,
      progress: {
        approved,
        total,
        percent: current?.status === 'COMPLETED' ? 100 : percent,
        statusLabel,
        statusTone,
        nextStepLine,
        ctaLabel,
        ctaTo,
      },
      deadline,
      recentActivity,
      announcements: (data.announcements || []).slice(0, 3),
      forms: data.forms || [],
      unreadNotices: data.kpis?.unreadNotices ?? 0,
    };
  }, [query.data]);

  return {
    ...derived,
    raw: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
