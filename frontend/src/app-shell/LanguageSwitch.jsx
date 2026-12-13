import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icons } from '../design-system/icons.js';
import { Popover } from '../design-system/components/index.js';

const LANGUAGES = [
  { code: 'en', short: 'EN', label: 'English', enabled: true },
  { code: 'am', short: 'AM', label: 'አማርኛ (Amharic)', enabled: false },
  { code: 'om', short: 'OM', label: 'Afaan Oromoo', enabled: false },
];

/**
 * Compact accessible language dropdown (replaces cramped EN/AM/OM segmented control).
 * Keeps pilot i18n behaviour intact: EN active; AM & OM disabled with "Coming soon".
 */
export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef(null);
  const itemRefs = useRef([]);

  const currentCode = (i18n.language || 'en').slice(0, 2).toLowerCase();
  const currentLang = LANGUAGES.find((l) => l.code === currentCode) || LANGUAGES[0];

  function closeAndRestoreFocus() {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  useEffect(() => {
    if (open) {
      const idx = LANGUAGES.findIndex((l) => l.code === currentLang.code);
      const nextIdx = idx >= 0 ? idx : 0;
      setActiveIndex(nextIdx);
      requestAnimationFrame(() => itemRefs.current[nextIdx]?.focus());
    }
  }, [open, currentLang.code]);

  function handleTriggerKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen(true);
    }
  }

  function handleMenuKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeAndRestoreFocus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (activeIndex + 1) % LANGUAGES.length;
      setActiveIndex(next);
      itemRefs.current[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (activeIndex - 1 + LANGUAGES.length) % LANGUAGES.length;
      setActiveIndex(prev);
      itemRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = LANGUAGES.length - 1;
      setActiveIndex(last);
      itemRefs.current[last]?.focus();
    }
  }

  function handleSelect(lang) {
    if (!lang.enabled) return;
    i18n.changeLanguage(lang.code);
    closeAndRestoreFocus();
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('shell.language')}: ${currentLang.label}`}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleTriggerKeyDown}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-border-strong hover:bg-surface-subtle focus:outline-none focus:ring-2 focus:ring-brand/40"
      >
        <Icons.Globe aria-hidden="true" className="h-4 w-4 text-ink-muted" />
        <span>{currentLang.short}</span>
        <Icons.ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="w-56 p-1.5">
        <div
          role="menu"
          aria-label={t('shell.language')}
          onKeyDown={handleMenuKeyDown}
          className="space-y-0.5"
        >
          {LANGUAGES.map((lang, idx) => {
            const selected = lang.code === currentLang.code;
            return (
              <button
                key={lang.code}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-disabled={!lang.enabled}
                onClick={() => handleSelect(lang)}
                className={`flex min-h-[36px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition focus:outline-none focus:ring-2 focus:ring-brand/40 ${
                  !lang.enabled
                    ? 'cursor-not-allowed text-ink-disabled'
                    : selected
                      ? 'bg-brand-soft font-semibold text-brand-text'
                      : 'text-ink hover:bg-surface-subtle'
                }`}
              >
                <span className="truncate">{lang.label}</span>
                {selected ? (
                  <Icons.Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-text" />
                ) : !lang.enabled ? (
                  <span className="shrink-0 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-ink-disabled">
                    Coming soon
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
