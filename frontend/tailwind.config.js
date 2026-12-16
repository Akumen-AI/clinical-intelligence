/**
 * Design-system Tailwind config: tokens only, no default palette or type scale.
 * Colours resolve to CSS variables in src/design-system/tokens.css, so light and dark
 * themes share one set of names. Loaded by src/design-system/styles.css via @config.
 *
 * @type {import('tailwindcss').Config}
 */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: [
    './src/app/**/*.{js,jsx}',
    './src/design-system/**/*.{js,jsx}',
    './src/features/**/*.{js,jsx}',
  ],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      canvas: token('canvas'),
      surface: { DEFAULT: token('surface'), sunken: token('surface-sunken') },
      border: { DEFAULT: token('border'), strong: token('border-strong') },
      fg: { DEFAULT: token('fg'), secondary: token('fg-secondary'), tertiary: token('fg-tertiary') },
      accent: {
        DEFAULT: token('accent'),
        hover: token('accent-hover'),
        subtle: token('accent-subtle'),
        fg: token('on-accent'),
      },
      critical: { DEFAULT: token('critical'), subtle: token('critical-subtle') },
      caution: { DEFAULT: token('caution'), subtle: token('caution-subtle') },
      success: { DEFAULT: token('success'), subtle: token('success-subtle') },
      info: { DEFAULT: token('info'), subtle: token('info-subtle') },
      // Scanned documents stay paper-coloured in both themes.
      paper: token('paper'),
      ink: token('ink'),
      mark: {
        check: token('mark-check'),
        'check-fill': token('mark-check-fill'),
        focus: token('mark-focus'),
        ok: token('mark-ok'),
        reject: token('mark-reject'),
      },
    },
    borderColor: ({ theme }) => ({ ...theme('colors'), DEFAULT: token('border') }),
    fontFamily: {
      sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
    },
    // The whole type scale. Nothing smaller than caption (12px).
    fontSize: {
      caption: ['12px', { lineHeight: '16px' }],
      label: ['13px', { lineHeight: '18px' }],
      body: ['14px', { lineHeight: '20px' }],
      'body-lg': ['16px', { lineHeight: '24px' }],
      title: ['18px', { lineHeight: '24px' }],
      'title-lg': ['22px', { lineHeight: '28px' }],
      display: ['28px', { lineHeight: '36px', letterSpacing: '-0.01em' }],
    },
    fontWeight: { normal: '400', medium: '500', semibold: '600' },
    borderRadius: { none: '0', sm: '4px', md: '6px', lg: '8px', full: '9999px' },
    // Structure comes from borders; the one shadow is for overlays (dialog, sheet, menu).
    boxShadow: { none: 'none', overlay: '0 8px 24px rgb(16 24 32 / 0.14)' },
    transitionDuration: { 0: '0ms', fast: '120ms', base: '180ms' },
    extend: {
      width: { rail: '56px', 'rail-open': '240px' },
      height: { topbar: '52px' },
      minHeight: { row: '36px', 'row-comfortable': '44px' },
      maxWidth: { content: '1440px', prose: '720px' },
      transitionTimingFunction: { out: 'cubic-bezier(0.2, 0, 0, 1)' },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'sheet-in': { from: { transform: 'translateX(16px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'pop-in': { from: { transform: 'translateY(4px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        spin: { to: { transform: 'rotate(360deg)' } },
      },
      animation: {
        'fade-in': 'fade-in 120ms cubic-bezier(0.2, 0, 0, 1)',
        'sheet-in': 'sheet-in 180ms cubic-bezier(0.2, 0, 0, 1)',
        'pop-in': 'pop-in 120ms cubic-bezier(0.2, 0, 0, 1)',
        spin: 'spin 900ms linear infinite',
      },
    },
  },
  plugins: [],
};
