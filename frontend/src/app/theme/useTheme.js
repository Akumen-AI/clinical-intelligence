import { createContext, useContext } from 'react';

export const THEME_STORAGE_KEY = 'ci.theme';
export const ThemeContext = createContext({ preference: 'system', resolved: 'light', setPreference: () => {} });

/** { preference: 'system'|'light'|'dark', resolved: 'light'|'dark', setPreference } */
export const useTheme = () => useContext(ThemeContext);
