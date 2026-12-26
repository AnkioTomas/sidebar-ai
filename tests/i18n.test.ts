import { describe, expect, it } from 'vitest';
import { fmt, t } from '../src/shared/i18n.js';
import type { I18nKey } from '../src/shared/i18n.js';

const KEYS: I18nKey[] = [
  'tabTranslate', 'tabSummarize', 'tabAsk', 'tabSettings',
  'refresh', 'trInputLabel', 'trInputPlaceholder', 'targetLang', 'langAuto',
  'btnTranslate', 'btnPageTranslate', 'resultTranslate', 'btnSummarize', 'resultSummary', 'copy', 'copied',
  'openInPanel', 'close', 'stop', 'askAbout', 'askPlaceholder', 'send', 'clearChat',
  'emptyChat', 'confirmClear', 'confirmClearDesc',
  'ok', 'cancel', 'emptyTranslateInput', 'secGateway',
  'tokenLabel', 'modelLabel', 'modelDefault', 'refreshModels', 'modelsUpdated',
  'apiUrlLabel', 'apiUrlHelper', 'apiUrlPlaceholder',
  'engineLabel', 'engineEdge', 'engineAi',
  'secAppearance', 'themeLabel', 'themeFollowPage', 'themeLight', 'themeDark',
  'langLabel', 'secPrompts', 'promptTranslate', 'promptSummarize', 'promptAsk',
  'promptPageTranslate', 'promptSystem', 'promptUser', 'resetPrompt',
  'popupLabel', 'pageModeLabel', 'pageModeBilingual', 'pageModeReplace',
  'untitled', 'selectedTextLabel',
  'progressFormat', 'restoreOriginal', 'showTranslation', 'noParagraphs',
];

describe('i18n', () => {
  it('every key resolves in both languages', () => {
    for (const key of KEYS) {
      expect(t(key, 'zh'), key).toBeTruthy();
      expect(t(key, 'en'), key).toBeTruthy();
    }
  });

  it('falls back to the key for unknown entries', () => {
    expect(t('nope' as I18nKey, 'zh')).toBe('nope');
  });

  it('fmt substitutes placeholders', () => {
    expect(fmt('progressFormat', 'zh', { done: 3, total: 9 })).toBe('整页翻译中 3/9');
    expect(fmt('progressFormat', 'en', { done: 1, total: 2 })).toBe('Translating page 1/2');
  });
});
