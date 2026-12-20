import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { decideAdminProposal, listAdminProposals } from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  DataTable,
  Dialog,
  ErrorState,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  StatusBadge,
  Textarea,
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

const CATEGORY_LABELS = {
  WRONG_COLLEGE_OR_DEPARTMENT: 'Wrong college or department',
  DUPLICATE_ACCOUNT: 'Duplicate account',
  INVALID_STUDENT_ID: 'Invalid student ID',
  ACADEMIC_STATUS_ISSUE: 'Academic status issue',
  OTHER: 'Other',
};

export function AdminProposalsPage() {
  const qc = useQueryClient();
  const [type, setType] = useState('ALL');
  const [status, setStatus] = useState('PENDING');
  const [collegeId, setCollegeId] = useState('ALL');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [actionError, setActionError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const queryParams = useMemo(
    () => ({
      type: type !== 'ALL' ? type : undefined,
      status: status !== 'ALL' ? status : undefined,
      collegeId: collegeId !== 'ALL' ? collegeId : undefined,
      q: q.trim() || undefined,
      page,
      pageSize: 15,
    }),
    [type, status, collegeId, q, page]
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-proposals', queryParams],
    queryFn: () => listAdminProposals(queryParams),
  });

  function openDetail(row) {
    setSelected(row);
    setDecisionNote('');
    setActionError(null);
  }

  async function handleDecision(decision) {
    if (!selected) return;
    setActionError(null);
    const trimmed = decisionNote.trim();
    if (decision === 'DECLINED' && trimmed.length < 5) {
      setActionError('Enter a short note explaining why this item is declined (at least 5 characters).');
      return;
    }

    setSaving(true);
    try {
      await decideAdminProposal(selected.proposalId, {
        decision,
        note: trimmed || null,
      });
      setSelected(null);
      setDecisionNote('');
      setFeedback(
        decision === 'APPROVED'
          ? 'Item approved and recorded in the audit log.'
          : 'Item declined and the proposing administrator was notified.'
      );
      qc.invalidateQueries({ queryKey: ['admin-proposals-summary'] });
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Unable to record decision.');
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    {
      key: 'proposalType',
      label: 'Type',
      render: (r) => {
        const meta = TYPE_BADGE[r.proposalType] || { tone: 'neutral', label: r.proposalType };
        return (
          <div className="space-y-0.5">
            <StatusBadge tone={meta.tone} label={meta.label} />
            {r.category && (
              <p className="text-[11px] text-ink-subtle">
                {CATEGORY_LABELS[r.category] || r.category}
              </p>
            )}
          </div>
        );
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
            {r.targetUserEmail || r.targetStudentNumber || (r.targetOfficeOpenTasks !== null ? `${r.targetOfficeOpenTasks} open tasks` : '')}
          </p>
        </div>
      ),
    },
    {
      key: 'collegeName',
      label: 'College',
      render: (r) => (
        <span className="text-xs font-medium text-ink">
          {r.collegeCode ? `${r.collegeCode} · ${r.collegeName}` : r.collegeName}
        </span>
      ),
    },
    {
      key: 'proposedByName',
      label: 'Submitted by',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-ink">{r.proposedByName}</p>
          <p className="text-[11px] text-ink-subtle tabular-nums">
            {r.createdAt ? formatDateTime(r.createdAt) : '—'}
          </p>
        </div>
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
      render: (r) => (
        <Button
          variant={r.status === 'PENDING' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => openDetail(r)}
        >
          {r.status === 'PENDING' ? 'Review' : 'View'}
        </Button>
      ),
    },
  ];

  const kpis = data?.kpis;
  const colleges = data?.colleges || [];
  const items = data?.items || [];
  const total = data?.total || 0;
  const pageSize = data?.pageSize || 15;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Proposals & Reports"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Proposals & Reports' }]}
        subtitle="Review deactivation proposals and student reports submitted by College Administrators."
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}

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
            <KpiCard label="Pending review" value={kpis?.pending ?? 0} tone="warning" />
            <KpiCard label="Open student reports" value={kpis?.openStudentReports ?? 0} tone="info" />
            <KpiCard label="Approved" value={kpis?.approved ?? 0} tone="success" />
            <KpiCard label="Declined" value={kpis?.declined ?? 0} tone="neutral" />
          </>
        )}
      </div>

      <Card title="Governance inbox">
        <div className="space-y-4">
          <FilterBar
            searchValue={q}
            onSearchChange={(val) => {
              setQ(val);
              setPage(1);
            }}
            searchPlaceholder="Search name, email, office, college, or reason…"
            searchAriaLabel="Search proposals and reports"
            filters={[
              {
                id: 'filter-proposal-type',
                label: 'Type',
                value: type,
                onChange: (val) => {
                  setType(val);
                  setPage(1);
                },
                options: [
                  { value: 'ALL', label: 'All types' },
                  { value: 'USER_DEACTIVATION', label: 'Account deactivation' },
                  { value: 'OFFICE_DEACTIVATION', label: 'Office deactivation' },
                  { value: 'STUDENT_REPORT', label: 'Student report' },
                ],
              },
              {
                id: 'filter-proposal-status',
                label: 'Status',
                value: status,
                onChange: (val) => {
                  setStatus(val);
                  setPage(1);
                },
                options: [
                  { value: 'ALL', label: 'All statuses' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'APPROVED', label: 'Approved' },
                  { value: 'DECLINED', label: 'Declined' },
                  { value: 'WITHDRAWN', label: 'Withdrawn' },
                ],
              },
              {
                id: 'filter-proposal-college',
                label: 'College',
                value: collegeId,
                onChange: (val) => {
                  setCollegeId(val);
                  setPage(1);
                },
                options: [
                  { value: 'ALL', label: 'All colleges' },
                  ...colleges.map((c) => ({
                    value: String(c.collegeId),
                    label: `${c.code} — ${c.name}`,
                  })),
                ],
              },
            ]}
          />

          {error ? (
            <ErrorState message={error.message} onRetry={refetch} />
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={items}
                rowKey={(r) => r.proposalId}
                loading={isLoading}
                emptyTitle="No proposals or reports"
                emptyDescription="Items submitted by College Administrators will appear here."
              />
              {total > pageSize && (
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </div>
      </Card>

      <Dialog
        open={Boolean(selected)}
        title={selected ? `${selected.proposalTypeLabel} #${selected.proposalId}` : 'Review item'}
        onClose={() => setSelected(null)}
        size="md"
        footer={
          selected?.status === 'PENDING' ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button
                variant="danger-outline"
                loading={saving}
                onClick={() => handleDecision('DECLINED')}
              >
                Decline
              </Button>
              <Button
                variant="primary"
                loading={saving}
                onClick={() => handleDecision('APPROVED')}
              >
                {selected.proposalType === 'STUDENT_REPORT' ? 'Mark resolved' : 'Approve & apply'}
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Close
            </Button>
          )
        }
      >
        {selected && (
          <div className="space-y-4">
            {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Target</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {selected.targetUserName || selected.targetOfficeTitle || '—'}
                </dd>
                {selected.targetUserEmail && (
                  <p className="truncate text-xs text-ink-muted">{selected.targetUserEmail}</p>
                )}
                {selected.targetStudentNumber && (
                  <p className="font-mono text-xs text-ink-muted">{selected.targetStudentNumber}</p>
                )}
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">College &amp; status</dt>
                <dd className="mt-0.5 font-semibold text-ink">{selected.collegeName}</dd>
                <div className="mt-1">
                  <StatusBadge
                    tone={(STATUS_BADGE[selected.status] || STATUS_BADGE.PENDING).tone}
                    label={(STATUS_BADGE[selected.status] || STATUS_BADGE.PENDING).label}
                  />
                </div>
              </div>
            </dl>

            <div className="rounded-xl border border-border bg-surface p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                Reason submitted by {selected.proposedByName}
              </p>
              {selected.category && (
                <p className="mt-1 text-xs font-medium text-brand-text">
                  Category: {CATEGORY_LABELS[selected.category] || selected.category}
                </p>
              )}
              <p className="mt-1.5 whitespace-pre-wrap text-ink">{selected.reason}</p>
            </div>

            {selected.targetUserId && (
              <div className="flex justify-end">
                <Link
                  to={`/admin/users/${selected.targetUserId}`}
                  onClick={() => setSelected(null)}
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  Open user profile in User Management
                </Link>
              </div>
            )}

            {selected.targetOfficeId && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-ink-muted">
                  Open tasks in office:{' '}
                  <strong className="text-ink tabular-nums">
                    {selected.targetOfficeOpenTasks ?? 0}
                  </strong>
                </span>
                <Link
                  to="/offices"
                  onClick={() => setSelected(null)}
                  className="font-semibold text-brand-text hover:underline"
                >
                  Open Offices
                </Link>
              </div>
            )}

            {selected.status === 'PENDING' ? (
              <Textarea
                id="proposal-decision-note"
                label="Decision note (required when declining)"
                rows={3}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="Record the reason or action taken…"
              />
            ) : (
              selected.decisionNote && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 text-sm">
                  <p className="text-xs font-semibold text-ink-subtle">
                    Decision note ({selected.decidedByName || 'System Admin'})
                  </p>
                  <p className="mt-1 text-ink">{selected.decisionNote}</p>
                </div>
              )
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
