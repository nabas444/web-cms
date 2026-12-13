import { useEffect, useState } from 'react';
import { listDevUsers, devLogin } from '../api/endpoints/auth.js';

/**
 * Renders ONLY when GET /api/v1/auth/dev-users succeeds (05_PROJECT_STRUCTURE.md §4.3).
 * Never gated by a Vite env flag alone.
 */
export function DevLoginPicker({ onSignedIn, initialUsers = null }) {
  const [users, setUsers] = useState(initialUsers);
  const [busyEmail, setBusyEmail] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (Array.isArray(initialUsers) && initialUsers.length > 0) {
      setUsers(initialUsers);
      return undefined;
    }
    let mounted = true;
    listDevUsers()
      .then((list) => {
        if (mounted && Array.isArray(list)) setUsers(list);
      })
      .catch(() => {
        if (mounted) setUsers(null);
      });
    return () => {
      mounted = false;
    };
  }, [initialUsers]);

  if (!users || users.length === 0) return null;

  async function handlePick(email) {
    setBusyEmail(email);
    setError(null);
    try {
      const sessionUser = await devLogin(email);
      onSignedIn(sessionUser);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <section
      aria-label="Development sign-in picker"
      className="mt-6 rounded-2xl border border-status-warning-border bg-status-warning-bg p-4"
    >
      <h2 className="text-sm font-bold text-status-warning-text">
        Local development sign-in (synthetic demo accounts)
      </h2>
      <p className="mt-1 text-xs text-status-warning-text opacity-90">
        Shown only when the API has DEV_LOGIN_ENABLED=true outside production.
      </p>
      {error && <p className="mt-2 text-xs font-medium text-status-danger-text">{error}</p>}
      <div className="mt-3 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
        {users.map((u) => (
          <button
            key={u.email}
            type="button"
            disabled={Boolean(busyEmail)}
            onClick={() => handlePick(u.email)}
            className="min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-left text-xs transition hover:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-60"
          >
            <div className="font-semibold text-ink">{u.fullName}</div>
            <div className="text-ink-muted">
              {u.roleTitle}
              {u.collegeCode ? ` · ${u.collegeCode}` : ''}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
