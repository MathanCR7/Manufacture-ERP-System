import { useState, useEffect, useCallback } from 'react';
import { THEME_KEY } from '../constants/portalConstants';

/**
 * Shared persistent Light/Dark theme hook used across the Customer Portal
 * login screen, layout shell, sidebar, header, and every nested portal page.
 */
export default function usePortalTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const isDark = theme === 'dark';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [isDark, theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, setTheme, isDark, toggleTheme };
}
