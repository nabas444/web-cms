import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { Icons } from '../../design-system/icons.js';
import { Card } from '../../design-system/components/index.js';

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
      <main className="w-full max-w-md">
        <Card>
          <div className="flex flex-col items-center text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-text">
              <Icons.Search aria-hidden="true" className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-xl font-bold text-ink">Page not found</h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              The page you requested does not exist in the AAU Clearance Management System.
            </p>
            <Link
              to={user?.homePath || '/signin'}
              className="mt-5 inline-flex min-h-[40px] items-center rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              Return home
            </Link>
          </div>
        </Card>
      </main>
    </div>
  );
}
