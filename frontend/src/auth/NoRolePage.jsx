import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { Icons } from '../design-system/icons.js';
import { Card } from '../design-system/components/index.js';

export function NoRolePage() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const reason = params.get('reason') || 'FORBIDDEN';
  const isNoRole = reason === 'NO_ROLE';

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
      <main className="w-full max-w-md">
        <Card>
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-status-danger-bg text-status-danger-text">
              <Icons.Shield aria-hidden="true" className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-xl font-bold text-ink">
              {isNoRole ? 'No role assigned' : 'Access denied'}
            </h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              {isNoRole
                ? 'Your university account has no active role assignment yet. Contact your College Administrator.'
                : 'Your current role does not have permission to open this page.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              {user?.homePath && !isNoRole && (
                <Link
                  to={user.homePath}
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
                >
                  Go to my home page
                </Link>
              )}
              <Link
                to="/signin"
                className="inline-flex min-h-[40px] items-center rounded-xl border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
              >
                Back to sign in
              </Link>
            </div>
          </div>
        </Card>
      </main>
    </div>
  );
}
