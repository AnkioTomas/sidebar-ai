import type { Settings } from './types.js';

const zh = {
  tabTranslate: '翻译',
  tabSummarize: '总结',
  tabAsk: '提问',
  tabSettings: '设置',
  refresh: '刷新',
  trInputLabel: '要翻译的文本',
  trInputPlaceholder: '输入或选中文本后填入',
  targetLang: '目标语言',
  langAuto: '自动',
  btnTranslate: '翻译',
  btnPageTranslate: '全文翻译',
  resultTranslate: '翻译结果',
  btnSummarize: '总结当前页面',
  resultSummary: '总结结果',
  copy: '复制',
  copied: '已复制',
  openInPanel: '在侧边栏打开',
  close: '关闭',
  stop: '停止',
  askAbout: '关于当前页面',
  askPlaceholder: '就当前页面提问，Enter 发送',
  send: '发送',
  clearChat: '清空对话',
  emptyChat: '就当前页面提问',
  confirmClear: '确定清空?',
  confirmClearDesc: '清空后不可恢复。',
  ok: '确定',
  cancel: '取消',
  emptyTranslateInput: '请先输入要翻译的文本',
  secGateway: '网关',
  apiUrlLabel: 'API 地址',
  apiUrlHelper: 'OpenAI 兼容接口:.../v1/chat/completions、.../v1 或 host:port',
  apiUrlPlaceholder: 'http://127.0.0.1:18789/v1/chat/completions',
  tokenLabel: 'Token',
  modelLabel: '模型',
  modelDefault: '网关默认',
  refreshModels: '刷新模型列表',
  modelsUpdated: '已获取 {n} 个模型',
  engineLabel: '翻译引擎',
  engineEdge: 'Edge 直连',
  engineAi: 'AI 网关',
  secAppearance: '外观',
  themeLabel: '主题',
  themeFollowPage: '跟随页面',
  themeLight: '浅色',
  themeDark: '深色',
  langLabel: '界面语言',
  popupLabel: '选词弹窗',
  pageModeLabel: '全文翻译',
  pageModeBilingual: '双语对照',
  pageModeReplace: '替换原文',
  secPrompts: '快捷提示词',
  promptTranslate: '翻译',
  promptSummarize: '总结',
  promptAsk: '提问',
  promptPageTranslate: '整页翻译',
  promptSystem: 'System 提示词',
  promptUser: 'User 提示词',
  resetPrompt: '恢复默认',
  untitled: '未命名页面',
  selectedTextLabel: '选中文本',
  progressFormat: '整页翻译中 {done}/{total}',
  restoreOriginal: '恢复原文',
  showTranslation: '显示译文',
  noParagraphs: '没有找到可翻译的段落',
} as const;

export type I18nKey = keyof typeof zh;

const en: Record<I18nKey, string> = {
  tabTranslate: 'Translate',
  tabSummarize: 'Summarize',
  tabAsk: 'Ask',
  tabSettings: 'Settings',
  refresh: 'Refresh',
  trInputLabel: 'Text to translate',
  trInputPlaceholder: 'Type or pick text from the page',
  targetLang: 'Target language',
  langAuto: 'Auto',
  btnTranslate: 'Translate',
  btnPageTranslate: 'Translate page',
  resultTranslate: 'Translation',
  btnSummarize: 'Summarize page',
  resultSummary: 'Summary',
  copy: 'Copy',
  copied: 'Copied',
  openInPanel: 'Open in side panel',
  close: 'Close',
  stop: 'Stop',
  askAbout: 'About this page',
  askPlaceholder: 'Ask about this page, Enter to send',
  send: 'Send',
  clearChat: 'Clear chat',
  emptyChat: 'Ask something about this page',
  confirmClear: 'Clear?',
  confirmClearDesc: 'This cannot be undone.',
  ok: 'OK',
  cancel: 'Cancel',
  emptyTranslateInput: 'Enter text to translate first',
  secGateway: 'Gateway',
  apiUrlLabel: 'API endpoint',
  apiUrlHelper: 'OpenAI-compatible: .../v1/chat/completions, .../v1 or host:port',
  apiUrlPlaceholder: 'http://127.0.0.1:18789/v1/chat/completions',
  tokenLabel: 'Token',
  modelLabel: 'Model',
  modelDefault: 'Gateway default',
  refreshModels: 'Refresh models',
  modelsUpdated: '{n} models loaded',
  engineLabel: 'Translation engine',
  engineEdge: 'Edge direct',
  engineAi: 'AI gateway',
  secAppearance: 'Appearance',
  themeLabel: 'Theme',
  themeFollowPage: 'Follow page',
  themeLight: 'Light',
  themeDark: 'Dark',
  langLabel: 'Interface language',
  popupLabel: 'Selection popup',
  pageModeLabel: 'Page translation',
  pageModeBilingual: 'Bilingual',
  pageModeReplace: 'Replace original',
  secPrompts: 'Quick prompts',
  promptTranslate: 'Translate',
  promptSummarize: 'Summarize',
  promptAsk: 'Ask',
  promptPageTranslate: 'Page translate',
  promptSystem: 'System prompt',
  promptUser: 'User prompt',
  resetPrompt: 'Reset',
  untitled: 'Untitled page',
  selectedTextLabel: 'Selected text',
  progressFormat: 'Translating page {done}/{total}',
  restoreOriginal: 'Show original',
  showTranslation: 'Show translation',
  noParagraphs: 'No paragraphs found',
};

const DICTS = { zh, en };

export type ResolvedLanguage = 'zh' | 'en';

export function resolveLanguage(settings: Settings): ResolvedLanguage {
  if (settings.language !== 'auto') return settings.language;
  return ((globalThis.navigator?.language ?? 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en');
}

export function t(key: I18nKey, lang: ResolvedLanguage): string {
  return DICTS[lang][key] ?? DICTS.en[key] ?? key;
}

/** t() with {placeholder} substitution. */
export function fmt(key: I18nKey, lang: ResolvedLanguage, vars: Record<string, string | number>): string {
  return t(key, lang).replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
}

/** Apply dictionary to [data-i18n*] attributes under root. */
export function applyI18n(root: ParentNode, lang: ResolvedLanguage): void {
  const map: [string, (el: HTMLElement, v: string) => void][] = [
    ['data-i18n', (el, v) => { el.textContent = v; }],
    ['data-i18n-title', (el, v) => el.setAttribute('title', v)],
    ['data-i18n-placeholder', (el, v) => el.setAttribute('placeholder', v)],
    ['data-i18n-label', (el, v) => el.setAttribute('label', v)],
    ['data-i18n-helper', (el, v) => el.setAttribute('helper', v)],
  ];
  for (const [attr, apply] of map) {
    root.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((el) => {
      const key = el.getAttribute(attr) as I18nKey | null;
      if (key) apply(el, t(key, lang));
    });
  }
}
