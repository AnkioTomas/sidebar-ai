// Side panel application: translate / summarize / ask / settings.
import { confirm } from 'mdui/functions/confirm.js';
import { snackbar } from 'mdui/functions/snackbar.js';
import { Scheme, argbFromHex, blueFromArgb, greenFromArgb, redFromArgb } from '@material/material-color-utilities';
import { applyI18n, fmt, resolveLanguage, t } from '../shared/i18n.js';
import type { ResolvedLanguage } from '../shared/i18n.js';
import { createMarkdownView } from '../shared/markdown.js';
import type { MarkdownView } from '../shared/markdown.js';
import { DEFAULT_PROMPTS } from '../shared/prompts.js';
import { edgeTargetName, edgeTranslate } from '../shared/edge.js';
import { loadSettings, saveSettings } from '../shared/settings.js';
import { sessionStore } from '../shared/storage.js';
import { resolveTheme } from '../shared/theme.js';
import { chatStream } from '../shared/stream.js';
import type { ChatStream } from '../shared/stream.js';
import type { ChatSession, PageContext, PageTheme, Settings, ToolName } from '../shared/types.js';

// Minimal typings for the mdui elements we touch.
interface FieldEl extends HTMLElement {
  value: string;
  disabled: boolean;
}
interface ButtonIconEl extends HTMLElement {
  icon?: string;
}
interface SwitchEl extends HTMLElement {
  checked: boolean;
}
const PENDING_KEY = 'sidebar-ai:pending';
const RESULTS_KEY = 'sidebar-ai:results';
const MAX_RESULTS = 30;

function $<T extends HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// --- State ---
let settings: Settings;
let lang: ResolvedLanguage;
// Conversations live in memory per tab+URL: no history storage by design.
const sessions = new Map<string, ChatSession>();
let activeSession: ChatSession | null = null;

function newSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function urlKey(url: string): string {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function sessionKey(tabId: number, url: string): string {
  return `${tabId}:${urlKey(url)}`;
}
let pageData: PageContext = { url: '', title: '', favicon: '', content: '', selectedText: '' };
let pageTheme: PageTheme = null;
let pageColor: string | null = null;
let appliedColor: string | null = '';
let ctxReady = false;
let isDark = false;

const mdViews = new Map<HTMLElement, MarkdownView>();

// --- Elements ---
const appRoot = $('#app');
const tabsEl = $<HTMLElement & { value?: string }>('#tabs');
const contextCard = $('#contextCard');
const ctxFavicon = $<HTMLImageElement>('#ctxFavicon');
const ctxTitle = $('#ctxTitle');
const ctxUrl = $('#ctxUrl');
const ctxSelected = $('#ctxSelected');
const ctxSelectedText = $('#ctxSelectedText');
const ctxRefreshBtn = $('#ctxRefreshBtn');

const trInput = $<FieldEl>('#trInput');
const trTarget = $<FieldEl>('#trTarget');
const trBtn = $('#trBtn');
const trPageBtn = $('#trPageBtn');
const trResult = $('#trResult');
const trOut = $('#trOut');
const trStatus = $('#trStatus');

const sumBtn = $('#sumBtn');
const sumResult = $('#sumResult');
const sumOut = $('#sumOut');
const sumStatus = $('#sumStatus');

const askPanel = tabsEl.querySelector<HTMLElement>('mdui-tab-panel[value="ask"]')!;
const chatList = $('#chatList');
const chatEmpty = $('#chatEmpty');
const askInput = $<FieldEl>('#askInput');
const askSendBtn = $<ButtonIconEl>('#askSendBtn');
const askClearBtn = $('#askClearBtn');

const setApiUrl = $<FieldEl>('#setApiUrl');
const setToken = $<FieldEl>('#setToken');
const setModel = $<FieldEl>('#setModel');
const setModelsBtn = $('#setModelsBtn');
const setTheme = $<FieldEl>('#setTheme');
const setLang = $<FieldEl>('#setLang');
const setEngine = $<FieldEl>('#setEngine');
const setPopup = $<SwitchEl>('#setPopup');
const setPageMode = $<FieldEl>('#setPageMode');

let trView: MarkdownView;
let sumView: MarkdownView;
let trStream: ChatStream | null = null;
let sumStream: ChatStream | null = null;
let askStream: ChatStream | null = null;
let trRun = 0;
let trResultText = '';
let sumResultText = '';

// --- Theme ---
function applyTheme(): void {
  // Auto resolves through the page theme (then the OS); the mdui class is
  // always explicit so component styles follow the same decision as penna.
  const resolved = resolveTheme(settings.theme, pageTheme);
  // classList, not className: the custom color scheme class must survive.
  const el = document.documentElement;
  el.classList.remove('mdui-theme-auto', 'mdui-theme-light', 'mdui-theme-dark');
  el.classList.add(`mdui-theme-${resolved}`);
  isDark = resolved === 'dark';
  mdViews.forEach((view) => view.setDark(isDark));
  applyColorScheme();
}

/** The panel accent follows the seed color the page's ThemeSwitcher chose. */
function applyColorScheme(): void {
  if (pageColor === appliedColor) return;
  appliedColor = pageColor;
  for (const name of SCHEME_TOKENS) {
    document.documentElement.style.removeProperty(`--mdui-color-${name}`);
  }
  if (!pageColor) return;
  const scheme = (isDark ? Scheme.dark : Scheme.light)(argbFromHex(pageColor));
  const vars = scheme.toJSON() as Record<string, number>;
  for (const name of SCHEME_TOKENS) {
    const key = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    const argb = vars[key];
    if (argb === undefined) continue;
    const rgb = `${redFromArgb(argb)}, ${greenFromArgb(argb)}, ${blueFromArgb(argb)}`;
    document.documentElement.style.setProperty(`--mdui-color-${name}`, rgb);
  }
}

const SCHEME_TOKENS = [
  'primary', 'on-primary', 'primary-container', 'on-primary-container',
  'secondary', 'on-secondary', 'secondary-container', 'on-secondary-container',
  'surface', 'surface-dim', 'surface-bright', 'surface-container-lowest',
  'surface-container-low', 'surface-container', 'surface-container-high',
  'surface-container-highest', 'background', 'on-background',
  'on-surface', 'on-surface-variant', 'outline', 'outline-variant',
];

darkQueryListener();
function darkQueryListener(): void {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (settings.theme === 'auto') applyTheme();
  });
}

// --- Context ---
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refreshContext(), 300);
}

async function refreshContext(force = false): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const base: PageContext = {
    url: tab?.url ?? '',
    title: tab?.title ?? '',
    favicon: tab?.favIconUrl ?? '',
    content: '',
    selectedText: '',
  };
  let fromPage: Partial<PageContext> | null = null;
  if (tab?.id != null && /^https?:/.test(base.url)) {
    fromPage = await chrome.tabs.sendMessage(tab.id, { type: 'sai-context', refresh: force }).catch(() => null);
  }
  pageData = { ...base, ...(fromPage ?? {}) };
  if (!pageData.title) pageData.title = pageData.url;
  // A failed sendMessage (content not ready yet) must not wipe what we know.
  if (fromPage) {
    pageTheme = fromPage.pageTheme ?? null;
    pageColor = fromPage.color ?? null;
  }
  applyTheme();
  renderContextCard();
  await syncSession();
}

function renderContextCard(): void {
  ctxTitle.textContent = pageData.title || t('untitled', lang);
  ctxUrl.textContent = pageData.url;
  if (pageData.favicon) {
    ctxFavicon.src = pageData.favicon;
    ctxFavicon.hidden = false;
  } else {
    ctxFavicon.hidden = true;
  }
  const sel = pageData.selectedText.trim();
  ctxSelected.hidden = sel.length === 0;
  ctxSelectedText.textContent = sel.length > 160 ? `${sel.slice(0, 160)}…` : sel;
}

// --- Session ---
async function syncSession(): Promise<void> {
  const tabId = (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId == null) return;
  const url = pageData.url;
  if (activeSession && activeSession.tabId === tabId && activeSession.url === url) {
    activeSession.title = pageData.title;
    activeSession.favicon = pageData.favicon;
    return;
  }
  const key = sessionKey(tabId, url);
  activeSession = sessions.get(key) ?? {
    id: newSessionId(),
    tabId,
    url,
    title: pageData.title,
    favicon: pageData.favicon,
    updatedAt: Date.now(),
    messages: [],
  };
  sessions.set(key, activeSession);
  renderChat();
}

// --- Chat UI ---
function addUserMessage(text: string): void {
  const el = document.createElement('div');
  el.className = 'msg user';
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.textContent = text;
  el.appendChild(body);
  chatList.appendChild(el);
}

function addAssistantMessage(): { el: HTMLElement; mount: HTMLElement; view: MarkdownView } {
  const el = document.createElement('div');
  el.className = 'msg assistant';
  const mount = document.createElement('div');
  mount.className = 'msg-body';
  el.appendChild(mount);
  chatList.appendChild(el);
  const view = createMarkdownView(appRoot, mount);
  view.setDark(isDark);
  mdViews.set(mount, view);
  return { el, mount, view };
}

function renderChat(): void {
  mdViews.forEach((view) => view.destroy());
  mdViews.clear();
  chatList.replaceChildren();
  const messages = activeSession?.messages ?? [];
  chatEmpty.hidden = messages.length > 0;
  chatList.hidden = messages.length === 0;
  for (const m of messages) {
    if (m.role === 'user') addUserMessage(m.content);
    else addAssistantMessage().view.renderer.renderFull(m.content);
  }
  scrollChatBottom();
}

function scrollChatBottom(): void {
  askPanel.scrollTop = askPanel.scrollHeight;
}

function nearBottom(): boolean {
  return askPanel.scrollHeight - askPanel.scrollTop - askPanel.clientHeight < 120;
}

async function sendAsk(): Promise<void> {
  const question = askInput.value.trim();
  if (!question || askStream) return;
  askInput.value = '';
  await syncSession();
  const session = activeSession;
  if (!session) return;
  const history = session.messages.slice();

  chatEmpty.hidden = true;
  chatList.hidden = false;
  addUserMessage(question);
  const { el, mount, view } = addAssistantMessage();
  scrollChatBottom();

  askStream = chatStream('ask', { question, history, context: { ...pageData } });
  const finalize = bindStreamMarkdown(askStream, view, () => {
    if (nearBottom()) scrollChatBottom();
  });
  setSendBusy(true);
  try {
    const full = await askStream.promise;
    finalize();
    session.messages.push(
      { role: 'user', content: question },
      { role: 'assistant', content: full },
    );
    session.updatedAt = Date.now();
    if (!session.title) session.title = pageData.title;
  } catch (err) {
    el.remove();
    mdViews.get(mount)?.destroy();
    mdViews.delete(mount);
    if (session.messages.length === 0) renderChat();
    snackbar({ message: errMessage(err) });
  } finally {
    askStream = null;
    setSendBusy(false);
  }
}

function setSendBusy(busy: boolean): void {
  askSendBtn.icon = busy ? 'stop--outlined' : 'send--outlined';
}

// --- Streaming → markdown ---
function bindStreamMarkdown(
  stream: ChatStream,
  view: MarkdownView,
  onText?: (full: string) => void,
): () => void {
  let acc = '';
  let pending = '';
  let queued = false;
  stream.onChunk((delta) => {
    acc += delta;
    pending += delta;
    onText?.(acc);
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const d = pending;
        pending = '';
        if (d) view.renderer.append(d);
      });
    }
  });
  return () => view.renderer.renderFull(acc);
}

// --- Tools: translate / summarize ---
function setStatus(el: HTMLElement, text: string): void {
  el.textContent = text;
  el.hidden = text.length === 0;
}

async function runTranslate(): Promise<void> {
  const text = trInput.value.trim();
  if (!text) {
    snackbar({ message: t('emptyTranslateInput', lang) });
    return;
  }
  if (trStream) {
    trStream.cancel();
    return;
  }
  const run = ++trRun;
  trResult.hidden = false;
  setStatus(trStatus, '');
  trView.renderer.renderFull('');
  trResultText = '';

  if (settings.translateEngine === 'edge') {
    trBtn.textContent = t('stop', lang);
    try {
      const outs = await edgeTranslate([text], edgeTargetName(trTarget.value || 'auto', pageData.lang));
      if (run !== trRun) return;
      trResultText = outs[0] ?? '';
      trView.renderer.renderFull(trResultText);
      return;
    } catch {
      // gateway fallback below
    }
    if (run !== trRun) return;
  }

  trBtn.textContent = t('stop', lang);
  trStream = chatStream('translate', { text, target: trTarget.value || 'auto', context: { ...pageData } });
  const finalize = bindStreamMarkdown(trStream, trView);
  try {
    trResultText = await trStream.promise;
    finalize();
  } catch (err) {
    setStatus(trStatus, errMessage(err));
  } finally {
    trStream = null;
    trBtn.textContent = t('btnTranslate', lang);
  }
}

function sumCacheKey(): string {
  return `sum:${activeSession?.tabId ?? -1}:${urlKey(pageData.url)}`;
}

async function readResult(key: string): Promise<string | null> {
  const stored = await sessionStore.get(RESULTS_KEY);
  const map = (stored[RESULTS_KEY] ?? {}) as Record<string, string>;
  return map[key] ?? null;
}

async function writeResult(key: string, text: string): Promise<void> {
  const stored = await sessionStore.get(RESULTS_KEY);
  const map = (stored[RESULTS_KEY] ?? {}) as Record<string, string>;
  map[key] = text;
  const keys = Object.keys(map);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_RESULTS))) delete map[k];
  await sessionStore.set({ [RESULTS_KEY]: map });
}

async function runSummarize(): Promise<void> {
  if (sumStream) {
    sumStream.cancel();
    return;
  }
  sumResult.hidden = false;
  setStatus(sumStatus, '');
  sumView.renderer.renderFull('');
  sumResultText = '';
  sumBtn.textContent = t('stop', lang);

  sumStream = chatStream('summarize', { text: pageData.selectedText.trim(), context: { ...pageData } });
  const finalize = bindStreamMarkdown(sumStream, sumView);
  try {
    sumResultText = await sumStream.promise;
    finalize();
    await writeResult(sumCacheKey(), sumResultText);
  } catch (err) {
    setStatus(sumStatus, errMessage(err));
  } finally {
    sumStream = null;
    sumBtn.textContent = t('btnSummarize', lang);
  }
}

/** Show cached summary if any, otherwise auto-summarize a real page. */
async function initSummarize(): Promise<void> {
  const cached = await readResult(sumCacheKey());
  if (cached) {
    sumResultText = cached;
    sumResult.hidden = false;
    sumView.renderer.renderFull(cached);
    return;
  }
  if (pageData.content.trim().length > 0) {
    await runSummarize();
    return;
  }
  // SPA pages render after load: force one re-extract and retry once.
  setTimeout(() => {
    void refreshContext(true).then(() => {
      if (pageData.content.trim().length > 0 && sumResult.hidden && !sumStream) {
        void runSummarize();
      }
    });
  }, 2500);
}

// --- Settings ---
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveSettings(settings), 400);
}

interface ModelsWaiter {
  resolve(models: string[]): void;
  reject(err: Error): void;
}
const modelsWaiters = new Map<string, ModelsWaiter>();
let modelsSeq = 0;

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'sai-page-theme') {
    pageTheme = msg.theme ?? null;
    pageColor = msg.color ?? null;
    applyTheme();
    return;
  }
  const waiter = modelsWaiters.get(msg?.requestId);
  if (!waiter) return;
  modelsWaiters.delete(msg.requestId);
  if (msg.type === 'sai-models') waiter.resolve(msg.models);
  else if (msg.type === 'sai-models-error') waiter.reject(new Error(msg.message));
});

function fetchModels(): Promise<string[]> {
  const id = `models-${++modelsSeq}`;
  return new Promise((resolve, reject) => {
    modelsWaiters.set(id, { resolve, reject });
    chrome.runtime.sendMessage({ type: 'sai-models', requestId: id });
  });
}

function fillModelSelect(models: string[]): void {
  const current = setModel.value;
  for (const item of [...setModel.querySelectorAll('mdui-menu-item')]) {
    if (item.getAttribute('value') !== '') item.remove();
  }
  for (const id of models) {
    const item = document.createElement('mdui-menu-item');
    item.setAttribute('value', id);
    item.textContent = id;
    setModel.appendChild(item);
  }
  if ([...setModel.querySelectorAll('mdui-menu-item')].some((i) => i.getAttribute('value') === current)) {
    setModel.value = current;
  }
}

function wireSettings(): void {
  setApiUrl.value = settings.apiUrl;
  setToken.value = settings.token;
  setModel.value = settings.model;
  setTheme.value = settings.theme;
  setLang.value = settings.language;
  setEngine.value = settings.translateEngine;
  setPopup.checked = settings.showSelectionPopup;
  setPageMode.value = settings.pageTranslateMode;
  trTarget.value = settings.translateTarget;

  setApiUrl.addEventListener('input', () => {
    settings.apiUrl = setApiUrl.value;
    scheduleSave();
  });
  setToken.addEventListener('input', () => {
    settings.token = setToken.value;
    scheduleSave();
  });
  setModel.addEventListener('change', () => {
    settings.model = setModel.value;
    scheduleSave();
  });
  setTheme.addEventListener('change', () => {
    settings.theme = setTheme.value as Settings['theme'];
    applyTheme();
    scheduleSave();
  });
  setLang.addEventListener('change', () => {
    settings.language = setLang.value as Settings['language'];
    lang = resolveLanguage(settings);
    applyI18n(document.body, lang);
    refreshStaticLabels();
    scheduleSave();
  });
  setEngine.addEventListener('change', () => {
    settings.translateEngine = setEngine.value as Settings['translateEngine'];
    scheduleSave();
  });
  setPopup.addEventListener('change', () => {
    settings.showSelectionPopup = setPopup.checked;
    scheduleSave();
  });
  setPageMode.addEventListener('change', () => {
    settings.pageTranslateMode = setPageMode.value as Settings['pageTranslateMode'];
    scheduleSave();
  });
  trTarget.addEventListener('change', () => {
    settings.translateTarget = trTarget.value;
    scheduleSave();
  });

  setModelsBtn.addEventListener('click', () => {
    void fetchModels()
      .then((models) => {
        fillModelSelect(models);
        snackbar({ message: fmt('modelsUpdated', lang, { n: models.length }) });
      })
      .catch((err: unknown) => snackbar({ message: errMessage(err) }));
  });

  for (const box of document.querySelectorAll<HTMLElement>('.prompt-edit')) {
    const tool = box.dataset.tool as ToolName;
    const fields = box.querySelectorAll<FieldEl>('mdui-text-field');
    const sysField = fields[0];
    const userField = fields[1];
    if (!sysField || !userField) continue;
    const fill = (): void => {
      sysField.value = settings.prompts[tool].system;
      userField.value = settings.prompts[tool].user;
    };
    fill();
    sysField.addEventListener('input', () => {
      settings.prompts[tool] = { system: sysField.value, user: userField.value };
      scheduleSave();
    });
    userField.addEventListener('input', () => {
      settings.prompts[tool] = { system: sysField.value, user: userField.value };
      scheduleSave();
    });
    box.querySelector('.prompt-reset')?.addEventListener('click', () => {
      settings.prompts[tool] = { ...DEFAULT_PROMPTS[tool] };
      fill();
      scheduleSave();
    });
  }
}

/** Re-apply labels that depend on language outside data-i18n attributes. */
function refreshStaticLabels(): void {
  if (!trStream) trBtn.textContent = t('btnTranslate', lang);
  if (!sumStream) sumBtn.textContent = t('btnSummarize', lang);
  trInput.setAttribute('label', t('trInputLabel', lang));
  applyI18n(document.body, lang);
}

// --- Pending handoff from content popup ---
async function consumePending(): Promise<void> {
  if (!ctxReady) return;
  const stored = await sessionStore.get(PENDING_KEY);
  const pending = stored[PENDING_KEY] as
    | { tool: ToolName; tabId: number; text: string; question: string }
    | undefined;
  if (!pending) return;
  await sessionStore.remove(PENDING_KEY);
  if (pending.tool === 'translate') {
    trInput.value = pending.text;
    tabsEl.value = 'translate';
    await runTranslate();
  } else if (pending.tool === 'summarize') {
    tabsEl.value = 'summarize';
    await runSummarize();
  } else if (pending.tool === 'ask') {
    askInput.value = pending.question || pending.text;
    tabsEl.value = 'ask';
    askInput.focus();
  }
}

// --- Wiring ---
function wireEvents(): void {
  ctxRefreshBtn.addEventListener('click', () => void refreshContext(true));

  trPageBtn.addEventListener('click', () => {
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab?.id == null) return;
        return chrome.tabs.sendMessage(tab.id, { type: 'sai-page-translate' });
      })
      .catch((err: unknown) => snackbar({ message: errMessage(err) }));
  });

  tabsEl.addEventListener('change', () => {
    contextCard.hidden = tabsEl.value === 'settings';
  });

  trBtn.addEventListener('click', () => void runTranslate());
  sumBtn.addEventListener('click', () => void runSummarize());

  for (const [btn, card, get] of [
    [trResult.querySelector('.copy-btn'), trResult, () => trResultText],
    [sumResult.querySelector('.copy-btn'), sumResult, () => sumResultText],
  ] as [HTMLElement | null, HTMLElement, () => string][]) {
    btn?.addEventListener('click', () => {
      const text = get();
      if (!text) return;
      void navigator.clipboard.writeText(text).then(() => snackbar({ message: t('copied', lang) }));
    });
  }

  askSendBtn.addEventListener('click', () => {
    if (askStream) askStream.cancel();
    else void sendAsk();
  });
  askInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void sendAsk();
    }
  });
  askClearBtn.addEventListener('click', () => {
    if (!activeSession || activeSession.messages.length === 0) return;
    void confirm({
      headline: t('confirmClear', lang),
      description: t('confirmClearDesc', lang),
      confirmText: t('ok', lang),
      cancelText: t('cancel', lang),
      onConfirm: () => {
        if (activeSession) {
          sessions.delete(sessionKey(activeSession.tabId, activeSession.url));
          activeSession.messages = [];
        }
        renderChat();
      },
    });
  });

  chrome.tabs.onActivated.addListener(() => scheduleRefresh());
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (changeInfo.url || changeInfo.status === 'complete') scheduleRefresh();
  });
  sessionStore.onChanged.addListener((changes) => {
    if (PENDING_KEY in changes) void consumePending();
  });
}

export async function startApp(): Promise<void> {
  settings = await loadSettings();
  lang = resolveLanguage(settings);

  trView = createMarkdownView(appRoot, trOut);
  sumView = createMarkdownView(appRoot, sumOut);
  mdViews.set(trOut, trView);
  mdViews.set(sumOut, sumView);

  applyTheme();
  applyI18n(document.body, lang);

  wireEvents();
  wireSettings();

  await refreshContext();
  ctxReady = true;
  await initSummarize();
  await consumePending();
}
