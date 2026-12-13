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
      className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4"
    >
      <h2 className="text-sm font-semibold text-amber-900">
        Local development sign-in (synthetic demo accounts)
      </h2>
      <p className="mt-1 text-xs text-amber-800">
        Shown only when the API has DEV_LOGIN_ENABLED=true outside production.
      </p>
      {error && <p className="mt-2 text-xs text-status-danger">{error}</p>}
      <div className="mt-3 grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
        {users.map((u) => (
          <button
            key={u.email}
            type="button"
            disabled={Boolean(busyEmail)}
            onClick={() => handlePick(u.email)}
            className="min-h-[44px] rounded border border-slate-200 bg-white px-3 py-2 text-left text-xs hover:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
          >
            <div className="font-medium text-slate-900">{u.fullName}</div>
            <div className="text-slate-600">
              {u.roleTitle}
              {u.collegeCode ? ` · ${u.collegeCode}` : ''}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
