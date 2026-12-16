import PropTypes from 'prop-types';
import { useEffect, useMemo, useState } from 'react';
import { THEME_STORAGE_KEY, ThemeContext } from './useTheme';

const PREFERENCES = ['system', 'light', 'dark'];
const darkQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)');

const readPreference = () => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return PREFERENCES.includes(saved) ? saved : 'system';
  } catch {
    return 'system';
  }
};

/** Light by default; follows the OS when set to "system". Sets data-theme on <html>. */
export default function ThemeProvider({ children }) {
  const [preference, setPreferenceState] = useState(readPreference);
  const [systemDark, setSystemDark] = useState(() => Boolean(darkQuery()?.matches));

  useEffect(() => {
    const mq = darkQuery();
    if (!mq) return undefined;
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolved);
  }, [resolved]);

  const value = useMemo(() => ({
    preference,
    resolved,
    setPreference: (next) => {
      if (!PREFERENCES.includes(next)) return;
      setPreferenceState(next);
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* private mode: keep it in memory */ }
    },
  }), [preference, resolved]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

ThemeProvider.propTypes = { children: PropTypes.node };
