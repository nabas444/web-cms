import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listCollegeProposals, withdrawCollegeProposal } from '../../api/endpoints/college.js';
import {
  Button,
  Card,
  DataTable,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const STATUS_BADGE = {
  PENDING: { tone: 'warning', label: 'Pending' },
  APPROVED: { tone: 'success', label: 'Approved' },
  DECLINED: { tone: 'danger', label: 'Declined' },
  WITHDRAWN: { tone: 'neutral', label: 'Withdrawn' },
};

const TYPE_BADGE = {
  USER_DEACTIVATION: { tone: 'warning', label: 'Account deactivation' },
  OFFICE_DEACTIVATION: { tone: 'info', label: 'Office deactivation' },
  STUDENT_REPORT: { tone: 'neutral', label: 'Student report' },
};

export function CollegeProposalsPage() {
  const [type, setType] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [errMsg, setErrMsg] = useState(null);

  const params = useMemo(
    () => ({
      type: type !== 'ALL' ? type : undefined,
      status: status !== 'ALL' ? status : undefined,
    }),
    [type, status]
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['college-proposals', params],
    queryFn: () => listCollegeProposals(params),
  });

  async function handleWithdraw(proposalId) {
    setBusyId(proposalId);
    setErrMsg(null);
    setFeedback(null);
    try {
      await withdrawCollegeProposal(proposalId);
      setFeedback('Proposal withdrawn.');
      await refetch();
    } catch (err) {
      setErrMsg(err?.message || 'Unable to withdraw proposal.');
    } finally {
      setBusyId(null);
    }
  }

  const columns = [
    {
      key: 'proposalType',
      label: 'Type',
      render: (r) => {
        const meta = TYPE_BADGE[r.proposalType] || { tone: 'neutral', label: r.proposalType };
        return <StatusBadge tone={meta.tone} label={meta.label} />;
      },
    },
    {
      key: 'target',
      label: 'Target',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">
            {r.targetUserName || r.targetOfficeTitle || '—'}
          </p>
          <p className="truncate text-xs text-ink-subtle">
            {r.targetUserEmail || r.targetStudentNumber || ''}
          </p>
        </div>
      ),
    },
    {
      key: 'reason',
      label: 'Reason',
      render: (r) => (
        <div className="max-w-xs">
          <p className="line-clamp-2 text-xs text-ink">{r.reason}</p>
          {r.decisionNote && (
            <p className="mt-0.5 text-[11px] text-ink-subtle">Admin note: {r.decisionNote}</p>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      label: 'Submitted',
      render: (r) => (
        <span className="text-xs text-ink-muted tabular-nums">
          {r.createdAt ? formatDateTime(r.createdAt) : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const badge = STATUS_BADGE[r.status] || STATUS_BADGE.PENDING;
        return <StatusBadge tone={badge.tone} label={badge.label} />;
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) =>
        r.status === 'PENDING' ? (
          <Button
            variant="secondary"
            size="sm"
            loading={busyId === r.proposalId}
            onClick={() => handleWithdraw(r.proposalId)}
          >
            Withdraw
          </Button>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
  ];

  const kpis = data?.kpis;
  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Proposals & Reports"
        breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Proposals & Reports' }]}
        subtitle="Track deactivation proposals and student reports sent to the System Administrator."
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {errMsg && <InfoBanner tone="danger">{errMsg}</InfoBanner>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isLoading && !kpis ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard label="Pending" value={kpis?.pending ?? 0} tone="warning" />
            <KpiCard label="Approved" value={kpis?.approved ?? 0} tone="success" />
            <KpiCard label="Declined" value={kpis?.declined ?? 0} tone="neutral" />
            <KpiCard label="Student reports" value={kpis?.studentReports ?? 0} tone="info" />
          </>
        )}
      </div>

      <Card title="College submissions">
        <div className="space-y-4">
          <FilterBar
            filters={[
              {
                id: 'college-proposal-type',
                label: 'Type',
                value: type,
                onChange: setType,
                options: [
                  { value: 'ALL', label: 'All types' },
                  { value: 'USER_DEACTIVATION', label: 'Account deactivation' },
                  { value: 'OFFICE_DEACTIVATION', label: 'Office deactivation' },
                  { value: 'STUDENT_REPORT', label: 'Student report' },
                ],
              },
              {
                id: 'college-proposal-status',
                label: 'Status',
                value: status,
                onChange: setStatus,
                options: [
                  { value: 'ALL', label: 'All statuses' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'APPROVED', label: 'Approved' },
                  { value: 'DECLINED', label: 'Declined' },
                  { value: 'WITHDRAWN', label: 'Withdrawn' },
                ],
              },
            ]}
          />

          {error ? (
            <ErrorState message={error.message} onRetry={refetch} />
          ) : (
            <DataTable
              columns={columns}
              rows={items}
              rowKey={(r) => r.proposalId}
              loading={isLoading}
              emptyTitle="No proposals or reports yet"
              emptyDescription="Submit proposals from Staff, Offices, or College People."
            />
          )}
        </div>
      </Card>
    </div>
  );
}
