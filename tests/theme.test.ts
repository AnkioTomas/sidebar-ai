import { describe, expect, it } from 'vitest';
import { detectPageTheme, normalizeColor, resolveTheme, rgbTripletToHex } from '../src/shared/theme.js';

function docWith(className: string, dataTheme?: string): Document {
  const el = { className, getAttribute: (n: string) => (n === 'data-theme' ? dataTheme ?? null : null) };
  return { documentElement: el } as unknown as Document;
}

describe('detectPageTheme', () => {
  it('reads mdui theme classes', () => {
    expect(detectPageTheme(docWith('mdui-theme-dark scroll'))).toBe('dark');
    expect(detectPageTheme(docWith('mdui-theme-light'))).toBe('light');
    expect(detectPageTheme(docWith('mdui-theme-auto'))).toBeNull();
  });
  it('reads plain dark/light classes', () => {
    expect(detectPageTheme(docWith('layout dark mode'))).toBe('dark');
    expect(detectPageTheme(docWith('light'))).toBe('light');
  });
  it('reads data-theme', () => {
    expect(detectPageTheme(docWith('', 'dark'))).toBe('dark');
  });
  it('returns null when the page says nothing', () => {
    expect(detectPageTheme(docWith(''))).toBeNull();
    expect(detectPageTheme(docWith('dark-mode-reader'))).toBeNull();
  });
});

describe('resolveTheme', () => {
  it('explicit setting wins over page and OS', () => {
    expect(resolveTheme('light', 'dark')).toBe('light');
    expect(resolveTheme('dark', 'light')).toBe('dark');
  });
  it('auto follows the page theme', () => {
    expect(resolveTheme('auto', 'dark')).toBe('dark');
    expect(resolveTheme('auto', 'light')).toBe('light');
  });
  it('auto falls back to the OS when the page is silent', () => {
    const original = globalThis.matchMedia;
    const mock = (matches: boolean) => {
      globalThis.matchMedia = (() => ({ matches })) as unknown as typeof matchMedia;
    };
    try {
      mock(true);
      expect(resolveTheme('auto', null)).toBe('dark');
      mock(false);
      expect(resolveTheme('auto', null)).toBe('light');
    } finally {
      globalThis.matchMedia = original;
    }
  });
});

describe('normalizeColor', () => {
  it('accepts hex seeds and lowercases them', () => {
    expect(normalizeColor('#009688')).toBe('#009688');
    expect(normalizeColor('#FF9CA8')).toBe('#ff9ca8');
  });
  it('rejects anything else', () => {
    expect(normalizeColor(null)).toBeNull();
    expect(normalizeColor('')).toBeNull();
    expect(normalizeColor('#0096')).toBeNull();
    expect(normalizeColor('teal')).toBeNull();
    expect(normalizeColor(42)).toBeNull();
  });
});

describe('rgbTripletToHex', () => {
  it('converts mdui triplets', () => {
    expect(rgbTripletToHex('103, 80, 164')).toBe('#6750a4');
    expect(rgbTripletToHex('0,150,136')).toBe('#009688');
  });
  it('rejects anything else', () => {
    expect(rgbTripletToHex('')).toBeNull();
    expect(rgbTripletToHex('rgb(1,2,3)')).toBeNull();
    expect(rgbTripletToHex('1,2')).toBeNull();
  });
});
