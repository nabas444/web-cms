import { TASK_STATUS } from '../../config/constants.js';
import { configService } from '../../services/configService.js';
import { toRouteDotState } from '../../engine/displayState.js';
import { listFormsForStudent } from '../forms/service.js';
import {
  findStudentOpenRequests,
  findTasksForRequest,
  findLatestAnnouncementsForStudent,
} from './repo.js';

export async function getStudentDashboardData(auth) {
  const studentId = auth.userId;
  const collegeId = auth.student?.college_id ?? auth.primaryAssignment?.college_id ?? null;

  const [activeReqs, announcements, forms, withdrawalDate] = await Promise.all([
    findStudentOpenRequests(studentId),
    findLatestAnnouncementsForStudent(collegeId, studentId),
    listFormsForStudent(studentId),
    configService.get('deadline.withdrawal_date'),
  ]);

  const current = activeReqs[0] ?? null;
  let currentRequest = null;
  let pendingAt = null;
  let approvedOffices = { approved: 0, total: 0, names: [] };

  if (current) {
    const tasks = await findTasksForRequest(current.request_id);
    const applicable = tasks.filter((t) => t.task_status !== TASK_STATUS.SKIPPED);
    const approved = applicable.filter((t) => t.task_status === TASK_STATUS.APPROVED);
    const pending = applicable.find(
      (t) => t.task_status === TASK_STATUS.PENDING || t.task_status === TASK_STATUS.RETURNED
    );

    approvedOffices = {
      approved: approved.length,
      total: applicable.length,
      names: approved.map((t) => t.office_title),
    };
    if (pending) {
      pendingAt = {
        officeTitle: pending.office_title,
        since: pending.activated_at ? new Date(pending.activated_at).toISOString() : null,
      };
    }

    currentRequest = {
      requestId: Number(current.request_id),
      referenceNo: current.reference_no,
      typeCode: current.type_code,
      status: current.status,
      route: tasks.map((t) => ({
        sequenceNo: Number(t.sequence_no),
        officeTitle: t.office_title,
        roleTitle: t.role_title,
        applies: t.task_status !== TASK_STATUS.SKIPPED,
        conditionLabel: t.skip_reason ?? null,
        state: toRouteDotState(t.task_status),
        taskId: Number(t.task_id),
        decidedAt: t.decided_at ? new Date(t.decided_at).toISOString() : null,
        isCrossCollege: t.scope_type === 'CROSS_COLLEGE',
      })),
    };
  }

  return {
    deadlineReminder: withdrawalDate
      ? {
          text: `Academic calendar withdrawal deadline: ${withdrawalDate}. Completed forms must be returned within two weeks of your last class attendance.`,
          returnLimitDate: current?.return_limit_date
            ? String(current.return_limit_date).slice(0, 10)
            : null,
        }
      : null,
    kpis: {
      activeRequests: {
        count: activeReqs.length, // DC-25: IN_REVIEW or RETURNED only
        label: current?.reference_no ?? null,
      },
      pendingAt,
      approvedOffices,
      unreadNotices: announcements.filter((a) => !a.is_read).length,
    },
    currentRequest,
    announcements: announcements.map((a) => ({
      announcementId: Number(a.announcement_id),
      scope: a.scope,
      collegeName: a.college_name ?? null,
      category: a.category,
      isPinned: Boolean(a.is_pinned),
      title: a.title,
      body: a.body,
      publishedAt: a.publish_at ? new Date(a.publish_at).toISOString() : null,
      editedAt: a.edited_at ? new Date(a.edited_at).toISOString() : null,
      isEdited: Boolean(a.edited_at),
      isRead: Boolean(a.is_read),
    })),
    forms,
  };
}
