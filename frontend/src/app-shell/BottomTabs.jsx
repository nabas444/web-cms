import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Icons } from '../design-system/icons.js';
import { useAuth } from '../auth/AuthContext.jsx';

const STUDENT_TABS = [
  { to: '/student', labelKey: 'nav.home', icon: 'Home', end: true },
  { to: '/student/request', labelKey: 'nav.request', icon: 'PlusCircle' },
  { to: '/student/requests', labelKey: 'nav.status', icon: 'ListChecks' },
  { to: '/announcements', labelKey: 'nav.notices', icon: 'Megaphone' },
  { to: '/profile', labelKey: 'nav.me', icon: 'User' },
];

const ADMIN_TABS = [
  { to: '/admin', label: 'Overview', icon: 'LayoutDashboard', end: true },
  { to: '/admin/colleges', label: 'Colleges', icon: 'Building2' },
  { to: '/admin/workflows', label: 'Workflows', icon: 'GitBranch' },
  { to: '/admin/ai-knowledge', label: 'AI Docs', icon: 'Sparkles' },
  { to: '/admin/settings', label: 'Settings', icon: 'Settings' },
];

/**
 * Mobile bottom tab bar (< 768px) for Student and System Admin roles.
 * Hidden inside form steps (M-08 to M-12).
 */
export function BottomTabs() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { pathname } = useLocation();

  const isStudent = user?.primaryRoleCode === 'ROLE_STUDENT';
  const isAdmin = user?.primaryRoleCode === 'ROLE_SYSTEM_ADMIN';

  if (!isStudent && !isAdmin) return null;
  if (isStudent && pathname.includes('/edit/')) return null;

  const tabs = isAdmin ? ADMIN_TABS : STUDENT_TABS;

  return (
    <nav
      aria-label={isAdmin ? 'Admin bottom navigation' : 'Student bottom navigation'}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-sm md:hidden"
    >
      <ul className="grid grid-cols-5">
        {tabs.map((tab) => {
          const Icon = Icons[tab.icon];
          const text = tab.labelKey ? t(tab.labelKey) : tab.label;
          return (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                    isActive ? 'text-brand-text font-semibold' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                <Icon aria-hidden="true" className="h-5 w-5" />
                <span className="truncate">{text}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
