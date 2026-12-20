import { useCallback, useEffect, useState } from 'react';
import {
  listMySessions,
  revokeMySession,
  revokeOtherSessions,
} from '../../api/endpoints/me.js';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from './formatters.js';

export function ActiveSessionsCard({ onSignedOutCurrent, onToast }) {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null); // { mode: 'single', session } | { mode: 'others' }
  const [working, setWorking] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listMySessions();
      setSessions(data?.items || []);
    } catch (err) {
      setError(err?.message || 'Could not load active sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  async function handleConfirmRevoke() {
    if (!confirmTarget) return;
    setWorking(true);
    try {
      if (confirmTarget.mode === 'others') {
        const res = await revokeOtherSessions();
        const count = res?.revokedCount ?? 0;
        onToast?.({
          tone: 'success',
          message:
            count > 0
              ? `Signed out ${count} other device session${count === 1 ? '' : 's'}.`
              : 'No other active sessions to sign out.',
        });
        setConfirmTarget(null);
        await loadSessions();
      } else {
        const target = confirmTarget.session;
        const res = await revokeMySession(target.sessionId);
        setConfirmTarget(null);
        if (res?.endedCurrent || target.isCurrent) {
          onSignedOutCurrent?.();
          return;
        }
        onToast?.({
          tone: 'success',
          message: `Ended session on ${target.browser} (${target.os}).`,
        });
        await loadSessions();
      }
    } catch (err) {
      onToast?.({ tone: 'danger', message: err?.message || 'Could not end session.' });
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <Card
        title="Active sessions & devices"
        subtitle="Review every signed-in browser or device and end any session you do not recognise."
        action={
          otherSessionsCount > 0 ? (
            <Button
              type="button"
              variant="danger-outline"
              size="sm"
              onClick={() => setConfirmTarget({ mode: 'others' })}
            >
              Sign out all other devices ({otherSessionsCount})
            </Button>
          ) : (
            <Button type="button" variant="secondary" size="sm" onClick={loadSessions} disabled={loading}>
              Refresh
            </Button>
          )
        }
      >
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={loadSessions} />
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No active sessions found"
            description="Sign in again to register your active browser session."
          />
        ) : (
          <ul className="space-y-3">
            {sessions.map((s) => {
              const DeviceIcon = s.deviceType === 'Mobile' ? Icons.Phone : Icons.Monitor;
              return (
                <li
                  key={s.sessionId}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-surface-subtle p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-brand-text">
                      <DeviceIcon aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">
                          {s.browser} on {s.os}
                        </p>
                        <StatusBadge tone="neutral" label={s.deviceType} />
                        {s.isCurrent && <StatusBadge tone="success" label="This device" />}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                        <span className="font-mono">IP: {s.ipAddress || 'Unavailable'}</span>
                        {s.location && <span>Location: {s.location}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-ink-subtle tabular-nums">
                        <span>Signed in: {formatDateTime(s.signedInAt)}</span>
                        <span>Last active: {formatDateTime(s.lastActiveAt)}</span>
                        <span>Expires: {formatDateTime(s.expiresAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <Button
                      type="button"
                      variant={s.isCurrent ? 'secondary' : 'danger-outline'}
                      size="sm"
                      onClick={() => setConfirmTarget({ mode: 'single', session: s })}
                    >
                      {s.isCurrent ? 'Sign out' : 'End session'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Dialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.mode === 'others'
            ? 'Sign out all other devices?'
            : confirmTarget?.session?.isCurrent
              ? 'Sign out of this device?'
              : 'End this device session?'
        }
        onClose={() => setConfirmTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)} disabled={working}>
              Cancel
            </Button>
            <Button variant="danger" loading={working} onClick={handleConfirmRevoke}>
              {confirmTarget?.mode === 'others'
                ? 'Sign out others'
                : confirmTarget?.session?.isCurrent
                  ? 'Sign out'
                  : 'End session'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          {confirmTarget?.mode === 'others'
            ? `This will immediately sign out ${otherSessionsCount} other active session${otherSessionsCount === 1 ? '' : 's'}. Your current browser session will stay signed in.`
            : confirmTarget?.session?.isCurrent
              ? 'You will be signed out of this browser immediately and returned to the sign-in screen.'
              : `This will immediately end the session on ${confirmTarget?.session?.browser} (${confirmTarget?.session?.os}, IP ${confirmTarget?.session?.ipAddress || 'Unavailable'}). That device will lose access on its next request.`}
        </p>
      </Dialog>
    </>
  );
}
