import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listOverdueTasks, remindOffice } from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  DataTable,
  InfoBanner,
  PageHeader,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function CollegeOverduePage() {
  const [remindingId, setRemindingId] = useState(null);
  const [message, setMessage] = useState(null);
  const [actionError, setActionError] = useState(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-overdue'],
    queryFn: listOverdueTasks,
  });

  async function handleQuickRemind(taskId) {
    setRemindingId(taskId);
    setMessage(null);
    setActionError(null);
    try {
      await remindOffice(taskId, 'Overdue task reminder from College Administrator.');
      setMessage('Reminder sent and logged.');
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Could not send reminder. Please try again.');
    } finally {
      setRemindingId(null);
    }
  }

  const rows = data || [];

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/college/requests/${r.requestId}`}
          className="font-mono text-xs font-semibold text-brand-text hover:underline"
        >
          {r.referenceNo}
        </Link>
      ),
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => <span className="font-semibold text-ink">{r.studentName}</span>,
    },
    {
      key: 'officeTitle',
      label: 'Office',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-ink">{r.officeTitle}</span>
          {r.isCrossCollege && <StatusBadge tone="info" label="Cross-college" />}
        </div>
      ),
    },
    {
      key: 'overdueAt',
      label: 'Overdue since',
      render: (r) => (
        <span className="whitespace-nowrap text-xs font-medium text-status-danger-text tabular-nums">
          {formatDateTime(r.overdueAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={remindingId === r.taskId}
            onClick={() => handleQuickRemind(r.taskId)}
          >
            Remind
          </Button>
          {r.canReassign && (
            <Link
              to={`/college/requests/${r.requestId}`}
              className="inline-flex min-h-[36px] items-center rounded-xl border border-border-strong bg-surface px-3 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              Reassign
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overdue Tasks & Escalations"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Overdue Tasks' }]}
        subtitle="Tasks exceeding configured overdue SLA thresholds in your college."
        statusPills={
          <StatusBadge
            tone={rows.length > 0 ? 'danger' : 'success'}
            label={`${rows.length} overdue`}
          />
        }
      />

      {message && <InfoBanner tone="success">{message}</InfoBanner>}
      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      <Card title="Overdue clearance stages" subtitle="Send direct reminders or open the request to reassign.">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.taskId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search reference, student, or office…"
          searchAriaLabel="Search overdue tasks"
          searchKeys={['referenceNo', 'studentName', 'officeTitle']}
          sortable
          defaultSortKey="overdueAt"
          pageSize={10}
          exportFilename="college-overdue-tasks.csv"
          emptyTitle="No overdue tasks"
          emptyDescription="All pending clearance tasks in your college are currently within SLA."
        />
      </Card>
    </div>
  );
}
