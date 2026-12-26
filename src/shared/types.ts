export type PageTheme = 'light' | 'dark' | null;

export interface PageContext {
  url: string;
  title: string;
  favicon: string;
  /** Readability-extracted page text, truncated */
  content: string;
  selectedText: string;
  /** Theme the page declares for itself, null when silent */
  pageTheme?: PageTheme;
  /** document.documentElement.lang of the page */
  lang?: string;
  /** Accent seed hex chosen on the page (Nova ThemeSwitcher), undefined when silent */
  color?: string;
}

export type ToolName = 'translate' | 'summarize' | 'ask' | 'pageTranslate';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type UiLanguage = 'auto' | 'zh' | 'en';
/** 'edge' = free Edge endpoint with AI fallback; 'ai' = gateway only. */
export type TranslateEngine = 'edge' | 'ai';
/** Page translation output: keep the source and add translations, or swap them. */
export type PageTranslateMode = 'bilingual' | 'replace';

export interface PromptTemplate {
  system: string;
  user: string;
}

export interface Settings {
  /** OpenAI-compatible chat API endpoint, base URL or host:port */
  apiUrl: string;
  token: string;
  /** Empty = gateway default model */
  model: string;
  language: UiLanguage;
  /** 'auto' or a language name passed to the model */
  translateTarget: string;
  theme: ThemeMode;
  translateEngine: TranslateEngine;
  pageTranslateMode: PageTranslateMode;
  /** Show the floating bubble on text selection */
  showSelectionPopup: boolean;
  prompts: Record<ToolName, PromptTemplate>;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatSession {
  id: string;
  tabId: number;
  url: string;
  title: string;
  favicon: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface Paragraph {
  idx: number;
  tag: string;
  text: string;
}

export type ChatPayloadMap = {
  translate: { text: string; target: string; context: PageContext };
  summarize: { text: string; context: PageContext };
  ask: { question: string; history: ChatMessage[]; context: PageContext };
  pageTranslate: { paragraphs: Paragraph[]; target: string };
};

