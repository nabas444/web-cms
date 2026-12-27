import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';

export const OFFICE_ROLE_CODES = [
  'ROLE_DEPARTMENT_OFFICER',
  'ROLE_FACULTY_ADVISOR',
  'ROLE_ASSOCIATE_DEAN',
  'ROLE_LIBRARY_OFFICER',
  'ROLE_DEAN_OF_STUDENTS_OFFICER',
  'ROLE_STUDENT_SERVICES_OFFICER',
  'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER',
  'ROLE_FINANCE_OFFICER',
  'ROLE_BOOKSTORE_OFFICER',
  'ROLE_PROPERTY_OFFICER',
  'ROLE_CAMPUS_POLICE_OFFICER',
  'ROLE_REGISTRAR_OFFICER',
];

export function hasAllowedRole(user, allowedRoles) {
  if (!user) return false;
  if (!allowedRoles || allowedRoles.includes('ANY_AUTHENTICATED')) return true;

  const expanded = new Set();
  for (const role of allowedRoles) {
    if (role === 'OFFICE_ROLES') {
      for (const r of OFFICE_ROLE_CODES) expanded.add(r);
    } else {
      expanded.add(role);
    }
  }
  const userRoles = (user.assignments || []).map((a) => a.roleCode);
  if (user.primaryRoleCode) userRoles.push(user.primaryRoleCode);
  return userRoles.some((r) => expanded.has(r));
}

export function RoleGuard({ allowedRoles }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <p className="text-sm text-ink-muted">Checking session…</p>
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/signin?next=${next}`} replace />;
  }

  if (!user.assignments || user.assignments.length === 0) {
    return <Navigate to="/access-denied?reason=NO_ROLE" replace />;
  }

  if (!hasAllowedRole(user, allowedRoles)) {
    return <Navigate to="/access-denied?reason=FORBIDDEN" replace />;
  }

  return <Outlet />;
}
