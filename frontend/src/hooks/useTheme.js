import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'aau-cms-theme';
const THEME_EVENT = 'aau-theme-change';

function readInitialTheme() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Ignore storage access errors in restricted browsers/tests
  }
  return 'light';
}

function applyThemeToDocument(theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
}

/**
 * Light/dark theme hook synced across Header and dashboard views.
 * Defaults to light mode matching the AAU landing page palette.
 */
export function useTheme() {
  const [theme, setThemeState] = useState(readInitialTheme);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    function handleSync(event) {
      const next = event?.detail;
      if (next === 'dark' || next === 'light') {
        setThemeState(next);
      }
    }
    window.addEventListener(THEME_EVENT, handleSync);
    return () => window.removeEventListener(THEME_EVENT, handleSync);
  }, []);

  const setTheme = useCallback((next) => {
    const resolved = next === 'dark' ? 'dark' : 'light';
    setThemeState(resolved);
    applyThemeToDocument(resolved);
    try {
      window.localStorage.setItem(STORAGE_KEY, resolved);
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: resolved }));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
