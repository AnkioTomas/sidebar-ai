import { describe, expect, it } from 'vitest';
import { buildTaggedHtml, edgeTargetName, escapeHtml } from '../src/shared/edge.js';
import type { Paragraph } from '../src/shared/types.js';

describe('edgeTargetName', () => {
  it('maps display names to Edge codes', () => {
    expect(edgeTargetName('简体中文')).toBe('zh-Hans');
    expect(edgeTargetName('繁體中文')).toBe('zh-Hant');
    expect(edgeTargetName('English')).toBe('en');
    expect(edgeTargetName('english')).toBe('en');
    expect(edgeTargetName('日本語')).toBe('ja');
    expect(edgeTargetName('Русский')).toBe('ru');
  });

  it('resolves auto from the page language', () => {
    expect(edgeTargetName('auto', 'zh-CN')).toBe('en');
    expect(edgeTargetName('auto', 'en')).toBe('zh-Hans');
    expect(edgeTargetName('', undefined)).toBe('zh-Hans');
  });

  it('passes unknown names through', () => {
    expect(edgeTargetName('Klingon', 'en')).toBe('Klingon');
  });
});

describe('escapeHtml / buildTaggedHtml', () => {
  it('escapes markup characters', () => {
    expect(escapeHtml('<a & b>')).toBe('&lt;a &amp; b&gt;');
  });

  it('builds tag-protocol blocks aligned by index', () => {
    const paras: Paragraph[] = [
      { idx: 3, tag: 'p', text: 'a' },
      { idx: 7, tag: 'h2', text: 'b' },
    ];
    expect(buildTaggedHtml(paras, ['x < y', 'z'])).toBe(
      '<p idx="3" tag="p">x &lt; y</p>\n<h2 idx="7" tag="h2">z</h2>',
    );
  });

  it('ignores extra results', () => {
    const paras: Paragraph[] = [{ idx: 0, tag: 'p', text: 'a' }];
    expect(buildTaggedHtml(paras, ['x', 'extra'])).toBe('<p idx="0" tag="p">x</p>');
  });
});
