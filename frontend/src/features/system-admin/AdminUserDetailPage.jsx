import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useAdminUserDetail, useUsersAdmin } from '../../hooks/useUsersAdmin.js';
import { Icons } from '../../design-system/icons.js';
import {
  Avatar,
  Button,
  Card,
  Dialog,
  ErrorState,
  InfoBanner,
  PageHeader,
  Skeleton,
  StatusBadge,
  Tabs,
  Textarea,
  Timeline,
  Toast,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const STATUS_BADGE = {
  ACTIVE: { tone: 'success', label: 'Active' },
  INVITED: { tone: 'info', label: 'Pending invite' },
  SUSPENDED: { tone: 'warning', label: 'Suspended' },
  INACTIVE: { tone: 'neutral', label: 'Deactivated' },
};

const DETAIL_TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'access', label: 'Access' },
  { key: 'activity', label: 'Activity' },
];

/**
 * System Admin User Detail (/admin/users/:userId).
 * Strictly respects FR-017: account & audit metadata ONLY, zero student clearance requests.
 */
export function AdminUserDetailPage() {
  const { userId } = useParams();
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState('profile');
  const [modal, setModal] = useState(null); // 'suspend' | 'deactivate' | 'reactivate' | 'reset'
  const [reason, setReason] = useState('');
  const [modalErr, setModalErr] = useState(null);
  const [toast, setToast] = useState(null);

  const { user, isLoading, error, refetch } = useAdminUserDetail(userId);
  const { changeStatus, resendInvite, resetAccess, isMutating } = useUsersAdmin({ page: 1, pageSize: 1 });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-72 rounded-2xl" />
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (error) return <ErrorState message={error.message} onRetry={refetch} />;
  if (!user) return <ErrorState message="User not found." onRetry={refetch} />;

  const isSelf = Number(currentUser?.userId) === Number(user.userId);
  const badge = STATUS_BADGE[user.status] || STATUS_BADGE.INACTIVE;

  async function handleConfirm() {
    setModalErr(null);
    try {
      if (modal === 'suspend' || modal === 'deactivate' || modal === 'reactivate') {
        const nextStatus =
          modal === 'suspend' ? 'SUSPENDED' : modal === 'deactivate' ? 'INACTIVE' : 'ACTIVE';
        if ((nextStatus === 'SUSPENDED' || nextStatus === 'INACTIVE') && reason.trim().length < 3) {
          setModalErr('A short reason (at least 3 characters) is required.');
          return;
        }
        await changeStatus({
          userId: user.userId,
          payload: { status: nextStatus, reason: reason.trim() || null },
        });
        setToast({ tone: 'success', message: `Account status updated to ${nextStatus}.` });
      } else if (modal === 'reset') {
        if (reason.trim().length < 3) {
          setModalErr('A short reason is required to reset Google sign-in.');
          return;
        }
        await resetAccess({ userId: user.userId, reason: reason.trim() });
        setToast({ tone: 'success', message: 'Google sign-in link reset.' });
      }
      setModal(null);
      setReason('');
      await refetch();
    } catch (err) {
      setModalErr(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={user.fullName}
        breadcrumbs={[
          { label: 'Home', to: '/admin' },
          { label: 'User management', to: '/admin/users' },
          { label: 'User detail' },
        ]}
        subtitle={`${user.email} · Account #${user.userId}`}
        actions={
          <Link
            to="/admin/users"
            className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
          >
            Back to users
          </Link>
        }
      />

      {/* Summary Header Card */}
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={user.fullName} photoUrl={user.photoUrl} size="lg" />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-ink">{user.fullName}</h2>
                <StatusBadge tone="info" label={user.primaryRoleTitle} />
                <StatusBadge tone={badge.tone} label={badge.label} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                {user.studentProfile?.studentNumber && (
                  <span className="font-mono font-semibold text-ink">
                    {user.studentProfile.studentNumber}
                  </span>
                )}
                <span>{user.officeTitle || user.collegeName || 'University-wide'}</span>
                {user.campus && <span>· {user.campus}</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user.status !== 'INACTIVE' && user.status !== 'SUSPENDED' && (
              <Button
                variant="secondary"
                size="sm"
                loading={isMutating}
                onClick={() =>
                  resendInvite(user.userId)
                    .then(() => setToast({ tone: 'success', message: `Invite sent to ${user.email}.` }))
                    .catch((err) => setToast({ tone: 'danger', message: err.message }))
                }
              >
                Resend invite
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={isSelf}
              onClick={() => {
                setReason('');
                setModalErr(null);
                setModal('reset');
              }}
            >
              Reset access
            </Button>
            {user.status === 'ACTIVE' || user.status === 'INVITED' ? (
              <Button
                variant="danger-outline"
                size="sm"
                disabled={isSelf}
                onClick={() => {
                  setReason('');
                  setModalErr(null);
                  setModal('suspend');
                }}
              >
                Suspend
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setReason('');
                  setModalErr(null);
                  setModal('reactivate');
                }}
              >
                Reactivate
              </Button>
            )}
            {user.status !== 'INACTIVE' && (
              <Button
                variant="danger"
                size="sm"
                disabled={isSelf}
                onClick={() => {
                  setReason('');
                  setModalErr(null);
                  setModal('deactivate');
                }}
              >
                Deactivate
              </Button>
            )}
          </div>
        </div>
      </Card>

      <InfoBanner
        compact
        tone="info"
        title="Account governance boundary (FR-017)"
        details="System Administrators manage accounts, roles, and access status only. Individual student clearance requests are never visible here."
      >
        Account management only — individual student requests are never shown.
      </InfoBanner>

      <Tabs ariaLabel="User detail tabs" items={DETAIL_TABS} activeKey={tab} onChange={setTab} />

      {tab === 'profile' && (
        <div className="grid gap-5 md:grid-cols-2">
          <Card title="Account profile">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Official email</dt>
                <dd className="mt-0.5 truncate font-semibold text-ink">{user.email}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Phone</dt>
                <dd className="mt-0.5 font-semibold text-ink">{user.phone || '—'}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Google OAuth</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {user.googleLinked ? 'Linked' : 'Awaiting first sign-in'}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Last sign-in</dt>
                <dd className="mt-0.5 text-xs font-semibold text-ink tabular-nums">
                  {user.lastSignInAt ? formatDateTime(user.lastSignInAt) : 'Never'}
                </dd>
              </div>
            </dl>
          </Card>

          {user.studentProfile && (
            <Card title="Academic directory record">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">Student ID</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-ink">
                    {user.studentProfile.studentNumber}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">College</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {user.studentProfile.collegeCode} · {user.studentProfile.campus}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">Program</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {user.studentProfile.programName}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">Level · Modality</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {user.studentProfile.level} · {user.studentProfile.modality}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">Sponsorship</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {user.studentProfile.sponsorshipStatus}
                  </dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3">
                  <dt className="text-xs text-ink-subtle">Academic status</dt>
                  <dd className="mt-0.5">
                    <StatusBadge tone="info" label={user.studentProfile.academicStatus} />
                  </dd>
                </div>
              </dl>
            </Card>
          )}
        </div>
      )}

      {tab === 'access' && (
        <div className="space-y-5">
          {user.deactivatedReason && (
            <InfoBanner tone="warning" title="Latest status reason">
              {user.deactivatedReason}
            </InfoBanner>
          )}
          <Card title="Role assignments & scope history">
            <ul className="divide-y divide-border text-sm">
              {user.assignments.map((a) => (
                <li
                  key={a.assignmentId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                      <Icons.Shield aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="font-semibold text-ink">{a.roleTitle}</p>
                      <p className="text-xs text-ink-muted">
                        {a.officeTitle || a.collegeName || 'University-wide'} · From {a.validFrom}
                        {a.validUntil ? ` to ${a.validUntil}` : ''}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    tone={a.status === 'ACTIVE' ? 'success' : 'neutral'}
                    label={a.status}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {tab === 'activity' && (
        <Card title="Account audit activity" subtitle="Append-only audit trail for this account.">
          {user.activity.length === 0 ? (
            <p className="text-xs text-ink-subtle">No audit entries recorded yet.</p>
          ) : (
            <Timeline
              items={user.activity.map((ev) => ({
                id: ev.auditId,
                title: ev.action.replace(/_/g, ' '),
                subtitle: [ev.actorName, ev.reason].filter(Boolean).join(' · '),
                timestamp: formatDateTime(ev.occurredAt),
              }))}
            />
          )}
        </Card>
      )}

      <Dialog
        open={Boolean(modal)}
        title={
          modal === 'suspend'
            ? `Suspend ${user.fullName}?`
            : modal === 'deactivate'
              ? `Deactivate ${user.fullName}?`
              : modal === 'reset'
                ? `Reset Google access for ${user.fullName}?`
                : `Reactivate ${user.fullName}?`
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              variant={modal === 'suspend' || modal === 'deactivate' ? 'danger' : 'primary'}
              loading={isMutating}
              onClick={handleConfirm}
            >
              Confirm
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalErr && <InfoBanner tone="danger">{modalErr}</InfoBanner>}
          {modal !== 'reactivate' ? (
            <Textarea
              id="detail-action-reason"
              label="Reason (required)"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
            />
          ) : (
            <p className="text-sm text-ink-muted">Restore active sign-in access for this account.</p>
          )}
        </div>
      </Dialog>

      <Toast message={toast?.message} tone={toast?.tone || 'info'} onClose={() => setToast(null)} />
    </div>
  );
}
