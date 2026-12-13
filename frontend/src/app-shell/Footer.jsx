import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function Footer() {
  const { t } = useTranslation();
  return (
    <footer className="mt-auto border-t border-border bg-surface px-4 py-4 text-xs text-ink-muted">
      <div className="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-2">
        <span>{t('footer.copyright')}</span>
        <nav aria-label="Footer links" className="flex flex-wrap items-center gap-4">
          <Link to="/help" className="hover:text-brand-text hover:underline">
            {t('footer.help')}
          </Link>
          <Link to="/accessibility" className="hover:text-brand-text hover:underline">
            {t('footer.accessibility')}
          </Link>
          <Link to="/privacy" className="hover:text-brand-text hover:underline">
            {t('footer.privacy')}
          </Link>
          <span className="text-ink-subtle">{t('brand.version')} · EN</span>
        </nav>
      </div>
    </footer>
  );
}
