import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/shared/settings.js';

describe('mergeSettings', () => {
  it('returns defaults for garbage input', () => {
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(42)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid overrides', () => {
    const merged = mergeSettings({ apiUrl: 'http://x/v1', token: 't', model: 'm', language: 'zh', theme: 'dark' });
    expect(merged.apiUrl).toBe('http://x/v1');
    expect(merged.token).toBe('t');
    expect(merged.model).toBe('m');
    expect(merged.language).toBe('zh');
    expect(merged.theme).toBe('dark');
  });

  it('falls back on invalid enums and empty apiUrl', () => {
    const merged = mergeSettings({ language: 'fr', theme: 7, apiUrl: '  ' });
    expect(merged.language).toBe('auto');
    expect(merged.theme).toBe('auto');
    expect(merged.apiUrl).toBe(DEFAULT_SETTINGS.apiUrl);
  });

  it('migrates the legacy bare port', () => {
    const merged = mergeSettings({ port: '11434' });
    expect(merged.apiUrl).toBe('http://127.0.0.1:11434');
  });

  it('merges the new translate fields', () => {
    const merged = mergeSettings({
      translateEngine: 'ai',
      pageTranslateMode: 'replace',
      showSelectionPopup: false,
    });
    expect(merged.translateEngine).toBe('ai');
    expect(merged.pageTranslateMode).toBe('replace');
    expect(merged.showSelectionPopup).toBe(false);
  });

  it('falls back on invalid new fields', () => {
    const merged = mergeSettings({ translateEngine: 7, pageTranslateMode: 'x', showSelectionPopup: 'yes' });
    expect(merged.translateEngine).toBe('edge');
    expect(merged.pageTranslateMode).toBe('bilingual');
    expect(merged.showSelectionPopup).toBe(true);
  });

  it('prefers apiUrl over the legacy port', () => {
    const merged = mergeSettings({ port: '11434', apiUrl: 'http://y/v1/chat/completions' });
    expect(merged.apiUrl).toBe('http://y/v1/chat/completions');
  });

  it('deep-merges prompt overrides per tool and field', () => {
    const merged = mergeSettings({
      prompts: { translate: { system: 'my system' }, summarize: { user: 'my user' } },
    });
    expect(merged.prompts.translate.system).toBe('my system');
    expect(merged.prompts.translate.user).toBe(DEFAULT_SETTINGS.prompts.translate.user);
    expect(merged.prompts.summarize.user).toBe('my user');
    expect(merged.prompts.summarize.system).toBe(DEFAULT_SETTINGS.prompts.summarize.system);
    expect(merged.prompts.ask).toEqual(DEFAULT_SETTINGS.prompts.ask);
  });

  it('ignores unknown prompt tools', () => {
    const merged = mergeSettings({ prompts: { bogus: { system: 'x', user: 'y' } } });
    expect(Object.keys(merged.prompts).sort()).toEqual(Object.keys(DEFAULT_SETTINGS.prompts).sort());
  });
});
