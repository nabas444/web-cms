import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import {
  resendAdminEmailLog,
  updateAdminUserEmailDeliverability,
} from '../../api/endpoints/admin.js';
import { useAdminUserDetail, useUsersAdmin } from '../../hooks/useUsersAdmin.js';
import { Icons } from '../../design-system/icons.js';
import {
  Avatar,
  Button,
  Card,
  Dialog,
  ErrorState,
  Field,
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
  REMOVED: { tone: 'danger', label: 'Removed' },
};

const DETAIL_TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'access', label: 'Access' },
  { key: 'email', label: 'Email delivery' },
  { key: 'activity', label: 'Activity' },
];

const DELIVERABILITY_META = {
  DELIVERABLE: { tone: 'success', label: 'Deliverable' },
  FLAGGED_FAKE: { tone: 'warning', label: 'Flagged (non-real)' },
  BOUNCED: { tone: 'danger', label: 'Bounced (undeliverable)' },
  COMPLAINED: { tone: 'danger', label: 'Complained (blocked)' },
};

const EMAIL_LOG_STATUS_BADGE = {
  SENT: { tone: 'success', label: 'Sent' },
  FAILED: { tone: 'danger', label: 'Failed' },
  SKIPPED_SUPPRESSED: { tone: 'warning', label: 'Skipped' },
  QUEUED_LIMIT: { tone: 'info', label: 'Queued (limit)' },
};

function formatEmailOutcomeToast(base, delivery) {
  if (!delivery) return { tone: 'success', message: base };
  if (delivery.delivered && delivery.messageId) {
    return { tone: 'success', message: `${base} Email sent (ID: ${delivery.messageId}).` };
  }
  if (delivery.queued) {
    return {
      tone: 'warning',
      message: `${base} Email queued (${delivery.errorMessage || 'sending limit reached — will retry automatically'}).`,
    };
  }
  if (delivery.skipped) {
    return {
      tone: 'warning',
      message: `${base} No email sent — address is marked undeliverable (${delivery.skippedReason}).`,
    };
  }
  return {
    tone: 'warning',
    message: `${base} Email failed: ${delivery.errorMessage || delivery.errorCode || 'delivery error'}.`,
  };
}

/**
 * System Admin User Detail (/admin/users/:userId).
 * Strictly respects FR-017: account & audit metadata ONLY, zero student clearance requests.
 */
export function AdminUserDetailPage() {
  const { userId } = useParams();
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState('profile');
  const [modal, setModal] = useState(null); // 'suspend' | 'deactivate' | 'reactivate' | 'reset' | 'remove' | 'flag-email' | 'restore-email'
  const [reason, setReason] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [modalErr, setModalErr] = useState(null);
  const [toast, setToast] = useState(null);
  const [resendingLogId, setResendingLogId] = useState(null);
  const [savingEmailFlag, setSavingEmailFlag] = useState(false);

  const { user, isLoading, error, refetch } = useAdminUserDetail(userId);
  const { changeStatus, removeAccount, restoreAccount, resendInvite, resetAccess, isMutating } =
    useUsersAdmin({
      page: 1,
      pageSize: 1,
    });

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
        const res = await changeStatus({
          userId: user.userId,
          payload: { status: nextStatus, reason: reason.trim() || null },
        });
        setToast(
          formatEmailOutcomeToast(`Account status updated to ${nextStatus}.`, res?.emailDelivery)
        );
      } else if (modal === 'reset') {
        if (reason.trim().length < 3) {
          setModalErr('A short reason is required to reset Google sign-in.');
          return;
        }
        await resetAccess({ userId: user.userId, reason: reason.trim() });
        setToast({ tone: 'success', message: 'Google sign-in link reset.' });
      } else if (modal === 'remove') {
        if (reason.trim().length < 5) {
          setModalErr('A reason (at least 5 characters) is required to remove an account.');
          return;
        }
        if (confirmEmail.trim().toLowerCase() !== String(user.email).toLowerCase()) {
          setModalErr('Type the exact account email to confirm permanent removal.');
          return;
        }
        await removeAccount({
          userId: user.userId,
          payload: { reason: reason.trim(), confirmEmail: confirmEmail.trim().toLowerCase() },
        });
        setToast({ tone: 'success', message: 'Account removed. History preserved and email reserved.' });
      } else if (modal === 'restore') {
        if (reason.trim().length < 5) {
          setModalErr('A reason (at least 5 characters) is required to restore an account.');
          return;
        }
        const res = await restoreAccount({
          userId: user.userId,
          payload: { reason: reason.trim(), restorePreviousRole: true },
        });
        setToast({
          tone: res?.needsRoleAssignment ? 'warning' : 'success',
          message: res?.needsRoleAssignment
            ? `Account restored. Assign a role via Change role (${res.skippedRoleReason || 'previous role unavailable'}).`
            : `Account restored${res?.restoredRoleTitle ? ` (${res.restoredRoleTitle})` : ''}.`,
        });
      } else if (modal === 'flag-email' || modal === 'restore-email') {
        setSavingEmailFlag(true);
        try {
          const nextEmailStatus = modal === 'flag-email' ? 'FLAGGED_FAKE' : 'DELIVERABLE';
          await updateAdminUserEmailDeliverability(user.userId, {
            status: nextEmailStatus,
            note:
              reason.trim() ||
              (modal === 'flag-email' ? 'Flagged by System Admin — email disabled.' : null),
          });
          setToast({
            tone: modal === 'flag-email' ? 'warning' : 'success',
            message:
              modal === 'flag-email'
                ? 'Account email flagged. Outbound emails to this address are disabled.'
                : 'Email deliverability restored for this account.',
          });
        } finally {
          setSavingEmailFlag(false);
        }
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

          {user.status === 'REMOVED' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setReason('');
                  setModalErr(null);
                  setModal('restore');
                }}
              >
                Restore account
              </Button>
            </div>
          )}
          {user.status !== 'REMOVED' && (
            <div className="flex flex-wrap items-center gap-2">
              {user.status !== 'INACTIVE' && user.status !== 'SUSPENDED' && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={isMutating}
                  onClick={() =>
                    resendInvite(user.userId)
                      .then((res) => {
                        setToast(formatEmailOutcomeToast('Invite processed.', res?.emailDelivery));
                        refetch();
                      })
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
              <Button
                variant="danger-outline"
                size="sm"
                disabled={isSelf}
                onClick={() => {
                  setReason('');
                  setConfirmEmail('');
                  setModalErr(null);
                  setModal('remove');
                }}
              >
                Remove account
              </Button>
            </div>
          )}
        </div>
      </Card>

      {user.emailDeliveryStatus && user.emailDeliveryStatus !== 'DELIVERABLE' && (
        <InfoBanner
          tone={user.emailDeliveryStatus === 'FLAGGED_FAKE' ? 'warning' : 'danger'}
          title={`Outbound email disabled (${DELIVERABILITY_META[user.emailDeliveryStatus]?.label || user.emailDeliveryStatus})`}
        >
          {user.emailDeliveryNote ||
            'No emails will be sent to this address until deliverability is restored.'}
        </InfoBanner>
      )}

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

      {tab === 'email' && (
        <div className="space-y-5">
          <Card
            title="Email deliverability"
            subtitle="Controls whether the system sends email to this account."
            action={
              user.emailDeliveryStatus === 'DELIVERABLE' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setReason('');
                    setModalErr(null);
                    setModal('flag-email');
                  }}
                >
                  Flag as non-real / disable email
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setReason('');
                    setModalErr(null);
                    setModal('restore-email');
                  }}
                >
                  Restore deliverability
                </Button>
              )
            }
          >
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <StatusBadge
                tone={
                  DELIVERABILITY_META[user.emailDeliveryStatus]?.tone || 'success'
                }
                label={
                  DELIVERABILITY_META[user.emailDeliveryStatus]?.label || 'Deliverable'
                }
              />
              <span className="font-mono text-xs text-ink">{user.email}</span>
              {user.emailDeliveryNote && (
                <span className="text-xs text-ink-muted">· {user.emailDeliveryNote}</span>
              )}
            </div>
            {user.emailQuota && (
              <p className="mt-3 text-xs text-ink-subtle tabular-nums">
                Sending usage (UTC): {user.emailQuota.dailySent} / {user.emailQuota.dailyLimit} today ·{' '}
                {user.emailQuota.monthlySent} / {user.emailQuota.monthlyLimit} this month
                {user.emailQuota.limitReached
                  ? ' — limit reached; new emails will queue for automatic retry.'
                  : user.emailQuota.nearLimit
                    ? ' — approaching limit.'
                    : ''}
              </p>
            )}
          </Card>

          <Card
            title="Recent email deliveries"
            subtitle="Metadata only (status, message ID, and error). Retry failed messages below."
          >
            {!user.emailLogs || user.emailLogs.length === 0 ? (
              <p className="text-xs text-ink-subtle">No email delivery attempts recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {user.emailLogs.map((log) => {
                  const st = EMAIL_LOG_STATUS_BADGE[log.status] || {
                    tone: 'neutral',
                    label: log.status,
                  };
                  return (
                    <li
                      key={log.emailLogId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge tone={st.tone} label={st.label} />
                          <span className="font-semibold text-ink">{log.subject}</span>
                          <span className="text-xs text-ink-subtle">
                            ({log.emailType.replace(/_/g, ' ')})
                          </span>
                        </div>
                        <p className="text-xs text-ink-muted">
                          {formatDateTime(log.createdAt)} · Attempts: {log.attempts}
                          {log.providerMessageId ? ` · Message ID: ${log.providerMessageId}` : ''}
                          {log.errorMessage ? ` · ${log.errorMessage}` : ''}
                        </p>
                      </div>
                      {log.status === 'FAILED' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={resendingLogId === log.emailLogId}
                          onClick={async () => {
                            setResendingLogId(log.emailLogId);
                            try {
                              const res = await resendAdminEmailLog(log.emailLogId);
                              setToast(
                                formatEmailOutcomeToast('Resend attempt finished.', res?.emailDelivery)
                              );
                              await refetch();
                            } catch (err) {
                              setToast({ tone: 'danger', message: err.message });
                            } finally {
                              setResendingLogId(null);
                            }
                          }}
                        >
                          Resend email
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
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
              : modal === 'remove'
                ? `Remove account: ${user.fullName}?`
                : modal === 'restore'
                  ? `Restore account: ${user.fullName}?`
                  : modal === 'reset'
                  ? `Reset Google access for ${user.fullName}?`
                  : modal === 'flag-email'
                    ? `Disable outbound email for ${user.fullName}?`
                    : modal === 'restore-email'
                      ? `Restore email deliverability for ${user.fullName}?`
                      : `Reactivate ${user.fullName}?`
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              variant={modal === 'suspend' || modal === 'deactivate' || modal === 'remove' ? 'danger' : 'primary'}
              loading={isMutating || savingEmailFlag}
              onClick={handleConfirm}
            >
              {modal === 'remove'
                ? 'Remove account'
                : modal === 'restore'
                  ? 'Restore account'
                  : 'Confirm'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalErr && <InfoBanner tone="danger">{modalErr}</InfoBanner>}
          {modal === 'restore' ? (
            <>
              <InfoBanner tone="info">
                Restoring this account sets it back to Active and reactivates the previous role
                assignment if still valid. Google sign-in re-links automatically on next login.
              </InfoBanner>
              <Textarea
                id="detail-action-reason"
                label="Reason (required, at least 5 characters)"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
              />
            </>
          ) : modal === 'remove' ? (
            <>
              <InfoBanner tone="danger">
                This permanently removes sign-in access. Clearance and audit history remain preserved,
                and neither the email address nor Student ID can be reused.
              </InfoBanner>
              <Field
                id="detail-remove-confirm-email"
                label={`Type ${user.email} to confirm`}
                required
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                placeholder={user.email}
              />
              <Textarea
                id="detail-action-reason"
                label="Reason (required, at least 5 characters)"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
              />
            </>
          ) : modal === 'reactivate' ? (
            <p className="text-sm text-ink-muted">Restore active sign-in access for this account.</p>
          ) : modal === 'restore-email' ? (
            <p className="text-sm text-ink-muted">
              Confirm this address is a real, active mailbox before re-enabling outbound emails.
            </p>
          ) : (
            <Textarea
              id="detail-action-reason"
              label={modal === 'flag-email' ? 'Note (optional)' : 'Reason (required)'}
              required={modal !== 'flag-email'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
            />
          )}
        </div>
      </Dialog>

      <Toast message={toast?.message} tone={toast?.tone || 'info'} onClose={() => setToast(null)} />
    </div>
  );
}
