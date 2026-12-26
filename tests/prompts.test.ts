import { describe, expect, it } from 'vitest';
import { applyTemplate, DEFAULT_PROMPTS } from '../src/shared/prompts.js';

describe('applyTemplate', () => {
  it('replaces every occurrence', () => {
    expect(applyTemplate('{a} and {a} and {b}', { a: '1', b: '2' })).toBe('1 and 1 and 2');
  });
  it('keeps unknown placeholders untouched', () => {
    expect(applyTemplate('{known}/{unknown}', { known: 'ok' })).toBe('ok/{unknown}');
  });
});

describe('DEFAULT_PROMPTS', () => {
  it('every default template is non-empty', () => {
    for (const [tool, tpl] of Object.entries(DEFAULT_PROMPTS)) {
      expect(tpl.user.length, tool).toBeGreaterThan(0);
    }
  });
  it('ask template covers the question variable', () => {
    expect(DEFAULT_PROMPTS.ask.user).toContain('{question}');
  });
});
