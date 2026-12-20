import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { Button } from '../design-system/components/index.js';

export function SessionTimeoutDialog() {
  const { sessionExpired, sessionExpiredMessage, clearSessionExpired } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (!sessionExpired) return null;

  function handleSignInAgain() {
    clearSessionExpired();
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    navigate(`/signin?next=${next}`, { replace: true });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-timeout-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-tooltip">
        <h2 id="session-timeout-title" className="text-lg font-bold text-ink">
          You were signed out
        </h2>
        <p className="mt-2 text-sm text-ink-muted">
          {sessionExpiredMessage ||
            'Your session ended after 30 minutes of inactivity. Unconfirmed changes were not applied.'}
        </p>
        <div className="mt-5">
          <Button variant="primary" className="w-full" onClick={handleSignInAgain}>
            Sign in again
          </Button>
        </div>
      </div>
    </div>
  );
}
