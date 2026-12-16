#!/usr/bin/env node
// Fails if any text/background pair in src/design-system/tokens.css drops below WCAG AA (4.5:1).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/design-system/tokens.css', import.meta.url)), 'utf8');

const themes = {};
for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
  const name = selector.includes("'dark'") ? 'dark' : 'light';
  themes[name] = Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g)].map(([, k, r, g, b]) => [k, [+r, +g, +b]]),
  );
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground, background] pairs the components actually use.
const PAIRS = [
  ...['fg', 'fg-secondary', 'fg-tertiary'].flatMap((fg) =>
    ['canvas', 'surface', 'surface-sunken'].map((bg) => [fg, bg])),
  ['accent', 'surface'], ['accent', 'canvas'], ['accent', 'accent-subtle'], ['on-accent', 'accent'],
  ['critical', 'critical-subtle'], ['critical', 'surface'],
  ['caution', 'caution-subtle'], ['caution', 'surface'],
  ['success', 'success-subtle'], ['success', 'surface'],
  ['info', 'info-subtle'], ['info', 'surface'],
  ['ink', 'paper'],
];
// Non-text marks (boxes drawn on a scanned page, focus rings) need 3:1 (WCAG 1.4.11).
const MARKS = ['mark-check', 'mark-focus', 'mark-ok', 'mark-reject'].map((m) => [m, 'paper', 3]);

let failed = 0;
for (const [theme, vars] of Object.entries(themes)) {
  for (const [fg, bg, min = 4.5] of [...PAIRS, ...MARKS]) {
    const r = ratio(vars[fg], vars[bg]);
    const ok = r >= min;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${theme.padEnd(5)} ${fg.padEnd(14)} on ${bg.padEnd(16)} ${r.toFixed(2)}:1 (needs ${min}:1)`);
  }
}
if (failed) {
  console.error(`\n${failed} pair(s) below their minimum`);
  process.exit(1);
}
