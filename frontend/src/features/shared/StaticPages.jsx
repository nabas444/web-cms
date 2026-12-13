import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Stripe } from '../../app-shell/Stripe.jsx';
import { Footer } from '../../app-shell/Footer.jsx';
import { Icons } from '../../design-system/icons.js';
import { Card } from '../../design-system/components/index.js';
import { useAuth } from '../../auth/AuthContext.jsx';

function StaticDocPage({ titleKey, bodyKey, iconName = 'HelpCircle' }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const Icon = Icons[iconName] || Icons.HelpCircle;

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Stripe />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
        <Card>
          <div className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
              <Icon aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-bold tracking-tight text-ink">{t(titleKey)}</h1>
              <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">{t(bodyKey)}</p>
              <div className="mt-6">
                <Link
                  to={user?.homePath || '/signin'}
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
                >
                  Back to system
                </Link>
              </div>
            </div>
          </div>
        </Card>
      </main>
      <Footer />
    </div>
  );
}

export function HelpPage() {
  return <StaticDocPage titleKey="static.helpTitle" bodyKey="static.helpBody" iconName="HelpCircle" />;
}

export function AccessibilityPage() {
  return (
    <StaticDocPage
      titleKey="static.accessibilityTitle"
      bodyKey="static.accessibilityBody"
      iconName="ShieldCheck"
    />
  );
}

export function PrivacyPage() {
  return <StaticDocPage titleKey="static.privacyTitle" bodyKey="static.privacyBody" iconName="Shield" />;
}
