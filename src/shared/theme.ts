import type { PageTheme, ThemeMode } from './types.js';

/**
 * Theme a page declares for itself: mdui's `mdui-theme-*` classes (Nova UI /
 * ThemeSwitcher writes the user's choice there), plain `dark`/`light` classes,
 * or a `data-theme` attribute. Null when the page says nothing.
 */
export function detectPageTheme(doc: Document = document): PageTheme {
  const el = doc.documentElement;
  if (!el) return null;
  const cls = ` ${el.className ?? ''} `;
  const data = el.getAttribute('data-theme');
  for (const source of [cls, ` ${data ?? ''} `]) {
    if (/(^|\s)(mdui-theme-)?dark(\s|$)/.test(source)) return 'dark';
    if (/(^|\s)(mdui-theme-)?light(\s|$)/.test(source)) return 'light';
  }
  return null;
}

/** Explicit setting wins; otherwise the page's theme; otherwise the OS. */
export function resolveTheme(setting: ThemeMode, pageTheme: PageTheme): 'light' | 'dark' {
  if (setting === 'light' || setting === 'dark') return setting;
  if (pageTheme) return pageTheme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Nova's ThemeSwitcher stores the accent seed hex in localStorage. */
export function normalizeColor(raw: unknown): string | null {
  return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : null;
}

/** "103, 80, 164" → "#6750a4"; null when the value is not an RGB triplet. */
export function rgbTripletToHex(triplet: string): string | null {
  const m = triplet.trim().match(/^(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/);
  if (!m) return null;
  return `#${m.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}
