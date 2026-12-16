const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** How the ⌘K / Ctrl K search shortcut is shown, and announced via aria-keyshortcuts. */
export const SEARCH_SHORTCUT = isMac ? '⌘K' : 'Ctrl K';
export const SEARCH_SHORTCUT_ARIA = isMac ? 'Meta+K' : 'Control+K';
