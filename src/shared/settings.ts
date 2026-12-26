import { DEFAULT_PROMPTS } from './prompts.js';
import type { Settings, ThemeMode, ToolName, TranslateEngine, PageTranslateMode, UiLanguage } from './types.js';

export const SETTINGS_KEY = 'sidebar-ai:settings';

export const DEFAULT_SETTINGS: Settings = {
  apiUrl: 'http://127.0.0.1:18789/v1/chat/completions',
  token: '',
  model: '',
  language: 'auto',
  translateTarget: 'auto',
  theme: 'auto',
  translateEngine: 'edge',
  pageTranslateMode: 'bilingual',
  showSelectionPopup: true,
  prompts: DEFAULT_PROMPTS,
};

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Merge unknown stored data over defaults; garbage in, valid Settings out. */
export function mergeSettings(stored: unknown): Settings {
  const s = (stored ?? {}) as Partial<Settings>;
  const prompts = { ...DEFAULT_PROMPTS };
  const storedPrompts = (s.prompts ?? {}) as Partial<Record<ToolName, Partial<PromptLike>>>;
  for (const tool of Object.keys(DEFAULT_PROMPTS) as ToolName[]) {
    const custom = storedPrompts[tool];
    if (custom) {
      prompts[tool] = {
        system: str(custom.system, DEFAULT_PROMPTS[tool].system),
        user: str(custom.user, DEFAULT_PROMPTS[tool].user),
      };
    }
  }
  // Legacy v1.x stored a bare port; migrate it to a full endpoint.
  const legacyPort = typeof (s as { port?: unknown }).port === 'string'
    ? (s as { port: string }).port.trim()
    : '';
  const apiUrl = str(s.apiUrl, '').trim()
    || (legacyPort ? `http://127.0.0.1:${legacyPort}` : '')
    || DEFAULT_SETTINGS.apiUrl;
  return {
    apiUrl,
    token: str(s.token, ''),
    model: str(s.model, ''),
    language: oneOf(s.language, ['auto', 'zh', 'en'] as const, 'auto'),
    translateTarget: str(s.translateTarget, 'auto'),
    theme: oneOf<ThemeMode>(s.theme, ['auto', 'light', 'dark'] as const, 'auto'),
    translateEngine: oneOf<TranslateEngine>(s.translateEngine, ['edge', 'ai'] as const, 'edge'),
    pageTranslateMode: oneOf<PageTranslateMode>(s.pageTranslateMode, ['bilingual', 'replace'] as const, 'bilingual'),
    showSelectionPopup: typeof s.showSelectionPopup === 'boolean' ? s.showSelectionPopup : true,
    prompts,
  };
}

interface PromptLike {
  system: string;
  user: string;
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return mergeSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}
