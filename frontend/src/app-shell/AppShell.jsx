import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext.jsx';
import { Stripe } from './Stripe.jsx';
import { Header } from './Header.jsx';
import { Sidebar } from './Sidebar.jsx';
import { BottomTabs } from './BottomTabs.jsx';
import { Footer } from './Footer.jsx';
import { AiAssistantPanel } from '../features/ai-assistant/AiAssistantPanel.jsx';

export function AppShell() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const isStudent = user?.primaryRoleCode === 'ROLE_STUDENT';
  const isSystemAdmin = user?.primaryRoleCode === 'ROLE_SYSTEM_ADMIN';
  // System Admin starts in the compact icon-rail layout (expandable via menu or rail toggle)
  const [collapsed, setCollapsed] = useState(isSystemAdmin);
  const [drawerOpen, setDrawerOpen] = useState(false);

  function handleToggleNav() {
    if (window.innerWidth >= 1024) {
      setCollapsed((v) => !v);
    } else {
      setDrawerOpen((v) => !v);
    }
  }

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-white"
      >
        {t('shell.skipToMain')}
      </a>
      <Stripe />
      <Header onToggleNav={handleToggleNav} />

      <div className="flex flex-1">
        <Sidebar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          drawerOpen={drawerOpen}
          onCloseDrawer={() => setDrawerOpen(false)}
        />

        <div className={`flex min-w-0 flex-1 flex-col ${isStudent ? 'pb-20 md:pb-0' : 'pb-16 md:pb-0'}`}>
          <main
            id="main-content"
            className={`mx-auto w-full max-w-shell flex-1 px-4 py-5 sm:px-6 lg:px-8 ${
              isStudent ? 'pb-16 md:pb-16' : ''
            }`}
          >
            <Outlet />
          </main>
          <Footer />
        </div>
      </div>

      <BottomTabs />
      {isStudent && <AiAssistantPanel />}
    </div>
  );
}
