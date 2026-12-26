// Content script: floating bubble + result popup + page translation + context provider.
import 'penna-markdown/transformer.css';
import '../styles/material-icons.css';
import './style.css';

import { Readability } from '@mozilla/readability';
import { fmt, resolveLanguage, t } from '../shared/i18n.js';
import type { ResolvedLanguage } from '../shared/i18n.js';
import { createMarkdownView } from '../shared/markdown.js';
import type { MarkdownView } from '../shared/markdown.js';
import { DEFAULT_SETTINGS, loadSettings } from '../shared/settings.js';
import { edgePageStream, edgeTargetName, edgeTranslate } from '../shared/edge.js';
import { chatStream } from '../shared/stream.js';
import { detectPageTheme } from '../shared/theme.js';
import { normalizeColor, rgbTripletToHex } from '../shared/theme.js';
import type { PageTheme } from '../shared/types.js';
import type { ChatStream } from '../shared/stream.js';
import type { PageContext, Settings, ToolName } from '../shared/types.js';
import { PageTranslator } from './page-translate.js';

interface IconEl extends HTMLElement {}

const TOOLS: { tool: ToolName; icon: string; titleKey: 'tabTranslate' | 'tabAsk' }[] = [
  { tool: 'translate', icon: 'translate', titleKey: 'tabTranslate' },
  { tool: 'ask', icon: 'forum', titleKey: 'tabAsk' },
];

// --- DOM scaffolding (document scope, .sai- prefixed) ---
const root = document.createElement('div');
root.className = 'sai-root penna';
root.innerHTML = `
  <div class="sai-bubble" hidden>
    ${TOOLS.map(
      (x) => `<span class="sai-ico" data-tool="${x.tool}" title=""></span>`,
    ).join('')}
  </div>
  <div class="sai-popup" hidden>
    <div class="sai-popup-head">
      <span class="sai-popup-title"></span>
      <span class="sai-grow"></span>
      <span class="sai-ico sai-ico-btn" data-action="copy" title=""></span>
      <span class="sai-ico sai-ico-btn" data-action="panel" title=""></span>
      <span class="sai-ico sai-ico-btn" data-action="close" title=""></span>
    </div>
    <div class="sai-popup-ask" hidden>
      <input class="sai-ask-input" type="text" />
      <span class="sai-ico sai-ico-btn" data-action="send"></span>
    </div>
    <div class="sai-popup-body"></div>
    <p class="sai-popup-status" hidden></p>
  </div>
  <div class="sai-pill" hidden>
    <span class="sai-pill-text"></span>
    <span class="sai-ico sai-ico-btn" data-action="pill" title="" hidden></span>
  </div>
`;
document.documentElement.appendChild(root);

// --- Page theme tracking: the overlay follows the page, not the OS ---
let pageTheme: PageTheme = detectPageTheme();
let pageColorSent: string | null = null;

function pageColor(): string | null {
  // The ThemeSwitcher's own input is the single source of truth: it holds the
  // saved pick or the site default, and it is what the page applies.
  const switcher = document.querySelector('theme-switcher');
  const well = switcher?.shadowRoot?.getElementById('customColorInput') as HTMLInputElement | null | undefined;
  const shown = normalizeColor(well?.value);
  if (shown) return shown;
  try {
    const stored = normalizeColor(localStorage.getItem('color'));
    if (stored) return stored;
  } catch {
    // storage blocked; fall through to computed style
  }
  // The scheme class may sit on html, body or a wrapper; read from whichever
  // element carries it before falling back to the defaults.
  const scoped = document.querySelector('[class*="mdui-custom-color-scheme"]');
  for (const el of [scoped, document.body, document.documentElement]) {
    if (!el) continue;
    const hex = rgbTripletToHex(getComputedStyle(el).getPropertyValue('--mdui-color-primary'));
    if (hex) return hex;
  }
  return null;
}

function resolvedDark(): boolean {
  return pageTheme ? pageTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyPageTheme(): void {
  const dark = resolvedDark();
  root.classList.toggle('sai-dark', dark);
  document.body.classList.toggle('sai-page-dark', dark);
  mdView?.setDark(dark);
}

/** Overlay accent follows the page's chosen color; mdui defaults otherwise. */
function applyAccent(): void {
  const color = pageColor();
  for (const el of [document.documentElement, root]) {
    if (color) el.style.setProperty('--sai-accent', color);
    else el.style.removeProperty('--sai-accent');
  }
}

function pushColor(): void {
  const color = pageColor();
  if (color && color !== pageColorSent) {
    pageColorSent = color;
    chrome.runtime.sendMessage({ type: 'sai-page-theme', theme: pageTheme, color }).catch(() => {});
  }
}

function watchPageTheme(): void {
  const refresh = (): void => {
    const next = detectPageTheme();
    if (next !== pageTheme) {
      pageTheme = next;
      chrome.runtime.sendMessage({ type: 'sai-page-theme', theme: next, color: pageColorSent }).catch(() => {});
    }
    applyPageTheme();
    applyAccent();
    pushColor();
  };
  new MutationObserver(refresh).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
  applyPageTheme();
  applyAccent();
  // The ThemeSwitcher builds its shadow async; poll until it reports a color.
  let tries = 0;
  const poll = setInterval(() => {
    pushColor();
    if (pageColorSent || ++tries >= 10) clearInterval(poll);
  }, 500);
}

const bubbleEl = root.querySelector<HTMLElement>('.sai-bubble')!;
const popupEl = root.querySelector<HTMLElement>('.sai-popup')!;
const popupTitle = root.querySelector<HTMLElement>('.sai-popup-title')!;
const popupAsk = root.querySelector<HTMLElement>('.sai-popup-ask')!;
const askInput = root.querySelector<HTMLInputElement>('.sai-ask-input')!;
const popupBody = root.querySelector<HTMLElement>('.sai-popup-body')!;
const popupStatus = root.querySelector<HTMLParagraphElement>('.sai-popup-status')!;
const pillEl = root.querySelector<HTMLElement>('.sai-pill')!;
const pillText = root.querySelector<HTMLElement>('.sai-pill-text')!;
const pillBtn = root.querySelector<HTMLElement>('[data-action="pill"]')!;

// --- Icons are Material Icons ligatures; set text + titles per language ---
let lang: ResolvedLanguage = 'zh';

function paintI18n(): void {
  lang = resolveLanguageCache;
  for (const el of root.querySelectorAll<IconEl>('.sai-ico[data-tool]')) {
    const spec = TOOLS.find((x) => x.tool === el.dataset.tool);
    if (!spec) continue;
    el.textContent = spec.icon;
    el.setAttribute('title', t(spec.titleKey, lang));
  }
  root.querySelector('[data-action="copy"]')!.textContent = 'content_copy';
  root.querySelector('[data-action="copy"]')!.setAttribute('title', t('copy', lang));
  root.querySelector('[data-action="panel"]')!.textContent = 'open_in_new';
  root.querySelector('[data-action="panel"]')!.setAttribute('title', t('openInPanel', lang));
  root.querySelector('[data-action="close"]')!.textContent = 'close';
  root.querySelector('[data-action="close"]')!.setAttribute('title', t('close', lang));
  root.querySelector('[data-action="send"]')!.textContent = 'send';
  root.querySelector('[data-action="send"]')!.setAttribute('title', t('send', lang));
  askInput.placeholder = t('askPlaceholder', lang);
}

let resolveLanguageCache: ResolvedLanguage = 'zh';
let settingsCache: Settings = DEFAULT_SETTINGS;

// --- Page content extraction (short memo, SPA-safe) ---
// SPA pages render long after document_idle: a permanent cache would freeze
// the empty shell. Memoize briefly, and never memoize thin extractions.
const CONTENT_MEMO_MS = 3000;
const THIN_CONTENT = 200;
let contentMemo: { doc: Document; text: string; at: number } | null = null;

function pageContent(): string {
  const now = Date.now();
  if (contentMemo && contentMemo.doc === document && now - contentMemo.at < CONTENT_MEMO_MS) {
    return contentMemo.text;
  }
  const text = extractContent();
  if (text.length >= THIN_CONTENT) contentMemo = { doc: document, text, at: now };
  return text;
}

function extractContent(): string {
  const MAX = 12000;
  try {
    const reader = new Readability(document.cloneNode(true) as Document, { charThreshold: 0 });
    const article = reader.parse();
    const text = (article?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length >= 200) return text.slice(0, MAX);
  } catch {
    // fall through to body text
  }
  return (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX);
}

function faviconUrl(): string {
  const link =
    document.querySelector<HTMLLinkElement>('link[rel~="icon"][href]') ??
    document.querySelector<HTMLLinkElement>('link[rel~="apple-touch-icon"][href]');
  if (link?.href) return link.href;
  return new URL('/favicon.ico', location.href).href;
}

function currentSelection(): { text: string; rect: DOMRect | null } {
  const sel = window.getSelection();
  const text = (sel?.toString() ?? '').trim();
  if (!text || !sel || sel.rangeCount === 0) return { text: '', rect: null };
  return { text, rect: sel.getRangeAt(0).getBoundingClientRect() };
}

function pageContext(): PageContext {
  return {
    url: location.href,
    title: document.title,
    favicon: faviconUrl(),
    content: pageContent(),
    selectedText: currentSelection().text,
  };
}

// --- Popup streaming state ---
let popupTool: ToolName | null = null;
let popupRun = 0;
let popupStream: ChatStream | null = null;
let popupResultText = '';
let popupSelection = '';
let popupQuestion = '';
let mdView: MarkdownView | null = null;
let pageTranslator: PageTranslator | null = null;

function ensureMdView(): MarkdownView {
  if (!mdView) {
    mdView = createMarkdownView(root, popupBody);
    mdView.setDark(matchMedia('(prefers-color-scheme: dark)').matches);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => mdView?.setDark(e.matches));
  }
  return mdView;
}

function showPopup(tool: ToolName): void {
  popupTool = tool;
  popupRun++;
  popupEl.hidden = false;
  popupStatus.hidden = true;
  popupAsk.hidden = tool !== 'ask';
  popupTitle.textContent = t(tool === 'translate' ? 'resultTranslate' : 'tabAsk', lang);
  ensureMdView().renderer.renderFull('');
  popupResultText = '';
  positionPopup();
}

function hidePopup(): void {
  popupRun++;
  popupStream?.cancel();
  popupStream = null;
  popupEl.hidden = true;
  popupTool = null;
}

function positionBubble(rect: DOMRect): void {
  bubbleEl.hidden = false;
  const bw = bubbleEl.offsetWidth;
  const bh = bubbleEl.offsetHeight;
  let left = rect.left + rect.width / 2 - bw / 2;
  left = Math.max(8, Math.min(left, innerWidth - bw - 8));
  let top = rect.bottom + 8;
  if (top + bh > innerHeight - 8) top = Math.max(8, rect.top - bh - 8);
  bubbleEl.style.left = `${left}px`;
  bubbleEl.style.top = `${top}px`;
}

function positionPopup(): void {
  // Popup anchors under the bubble when visible, else under last rect.
  if (!bubbleEl.hidden) {
    const br = bubbleEl.getBoundingClientRect();
    const pw = popupEl.offsetWidth || 340;
    let left = br.left;
    left = Math.max(8, Math.min(left, innerWidth - pw - 8));
    let top = br.bottom + 8;
    const ph = Math.min(popupEl.offsetHeight || 200, innerHeight - top - 8);
    if (top + ph > innerHeight - 8) top = Math.max(8, br.top - ph - 8);
    popupEl.style.left = `${left}px`;
    popupEl.style.top = `${top}px`;
  }
}

// --- Tool execution ---
async function runTool(tool: ToolName): Promise<void> {
  const settings = await loadSettings();
  if (tool === 'pageTranslate') {
    void runPageTranslate(settings);
    return;
  }
  popupSelection = currentSelection().text;
  showPopup(tool);
  if (tool === 'translate') void runPopupTranslate(settings);
  // ask waits for the question input
}

/** Edge first, gateway as fallback. */
async function runPopupTranslate(settings: Settings): Promise<void> {
  const view = ensureMdView();
  view.renderer.renderFull('');
  popupResultText = '';
  const run = popupRun;
  if (settings.translateEngine === 'edge') {
    try {
      const outs = await edgeTranslate(
        [popupSelection],
        edgeTargetName(settings.translateTarget, document.documentElement.lang),
      );
      if (run !== popupRun) return;
      popupResultText = outs[0] ?? '';
      view.renderer.renderFull(popupResultText);
      return;
    } catch {
      // gateway fallback below
    }
  }
  popupStream = chatStream('translate', {
    text: popupSelection,
    target: settings.translateTarget,
    context: pageContext(),
  });
  bindPopupStream(popupStream);
}

function bindPopupStream(stream: ChatStream): void {
  const view = ensureMdView();
  let acc = '';
  let pending = '';
  let queued = false;
  stream.onChunk((delta) => {
    acc += delta;
    pending += delta;
    popupResultText = acc;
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
  stream.promise
    .then((full) => {
      view.renderer.renderFull(full);
    })
    .catch((err: unknown) => {
      popupStatus.textContent = err instanceof Error ? err.message : String(err);
      popupStatus.hidden = false;
    });
}

async function sendPopupQuestion(): Promise<void> {
  const question = askInput.value.trim();
  if (!question || popupTool !== 'ask' || popupStream) return;
  askInput.value = '';
  popupQuestion = question;
  popupStream = chatStream('ask', {
    question,
    history: [],
    context: { ...pageContext(), selectedText: popupSelection },
  });
  bindPopupStream(popupStream);
}

// --- Page translation ---
async function runPageTranslate(settings: Awaited<ReturnType<typeof loadSettings>>): Promise<void> {
  hidePopup();
  if (!pageTranslator) {
    pageTranslator = new PageTranslator({
      onProgress: (done, total) => {
        pillEl.hidden = false;
        pillBtn.hidden = false;
        pillBtn.textContent = 'close';
        pillBtn.setAttribute('title', t('stop', lang));
        pillBtn.dataset.state = 'cancel';
        pillText.textContent = fmt('progressFormat', lang, { done, total });
      },
      onState: (state, message) => {
        pillEl.hidden = false;
        if (state === 'running') return;
        if (state === 'done') {
          pillText.textContent = t('showTranslation', lang);
          pillBtn.hidden = false;
          pillBtn.textContent = 'translate';
          pillBtn.dataset.state = 'toggle';
          pillBtn.setAttribute('title', t('restoreOriginal', lang));
          return;
        }
        if (state === 'error') {
          pillText.textContent = message === 'no-paragraphs' ? t('noParagraphs', lang) : (message ?? '');
          pillBtn.hidden = false;
          pillBtn.textContent = 'close';
          pillBtn.dataset.state = 'cancel';
        }
      },
    });
  }
  pillEl.hidden = false;
  pillText.textContent = fmt('progressFormat', lang, { done: 0, total: 0 });
  await pageTranslator.run(
    (paragraphs, target) =>
      settings.translateEngine === 'edge'
        ? edgePageStream(paragraphs, edgeTargetName(target, document.documentElement.lang))
        : chatStream('pageTranslate', { paragraphs, target }),
    settings.translateTarget,
    settings.pageTranslateMode,
  );
}

// --- Events ---
let selectTimer: ReturnType<typeof setTimeout> | undefined;

function onMouseUp(e: MouseEvent): void {
  if (root.contains(e.target as Node)) return;
  if (!settingsCache.showSelectionPopup) {
    bubbleEl.hidden = true;
    return;
  }
  clearTimeout(selectTimer);
  selectTimer = setTimeout(() => {
    const { text, rect } = currentSelection();
    if (text.length >= 2 && rect) {
      popupSelection = text;
      hidePopup();
      positionBubble(rect);
    } else if (popupEl.hidden) {
      bubbleEl.hidden = true;
    }
  }, 120);
}

bubbleEl.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]');
  if (target?.dataset.tool) void runTool(target.dataset.tool as ToolName);
});

popupEl.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
  if (!action) return;
  if (action === 'close') hidePopup();
  else if (action === 'copy' && popupResultText) {
    void navigator.clipboard.writeText(popupResultText).then(() => {
      popupStatus.textContent = t('copied', lang);
      popupStatus.hidden = false;
      setTimeout(() => { popupStatus.hidden = true; }, 1500);
    });
  } else if (action === 'panel' && popupTool) {
    void chrome.runtime.sendMessage({
      type: 'sai-open-panel',
      tool: popupTool,
      text: popupSelection,
      question: popupQuestion,
    });
  } else if (action === 'send') {
    void sendPopupQuestion();
  }
});

askInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    void sendPopupQuestion();
  }
});

pillEl.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action="pill"]');
  if (!action || !pageTranslator) return;
  if (action.dataset.state === 'cancel') {
    pageTranslator.cancel();
    pillEl.hidden = true;
  } else if (action.dataset.state === 'toggle') {
    const hidden = pageTranslator.toggle();
    action.setAttribute('title', hidden ? t('showTranslation', lang) : t('restoreOriginal', lang));
  }
});

document.addEventListener('mouseup', onMouseUp);
document.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') return;
  onMouseUp(e as unknown as MouseEvent);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hidePopup();
    bubbleEl.hidden = true;
  }
});
addEventListener('scroll', () => { bubbleEl.hidden = true; }, { capture: true, passive: true });
addEventListener('resize', () => { bubbleEl.hidden = true; });

// --- Context provider for the side panel ---
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'sai-page-translate') {
    void loadSettings().then(runPageTranslate);
    return undefined;
  }
  if (msg?.type !== 'sai-context') return undefined;
  if (msg.refresh) contentMemo = null;
  sendResponse({
    url: location.href,
    title: document.title,
    favicon: faviconUrl(),
    content: pageContent(),
    selectedText: currentSelection().text,
    pageTheme,
    lang: document.documentElement.lang || undefined,
    color: pageColor() ?? undefined,
  });
  return undefined;
});

// --- Boot ---
watchPageTheme();
void loadSettings().then((settings) => {
  settingsCache = settings;
  resolveLanguageCache = resolveLanguage(settings);
  paintI18n();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !('sidebar-ai:settings' in changes)) return;
  void loadSettings().then((s) => {
    settingsCache = s;
    resolveLanguageCache = resolveLanguage(s);
    paintI18n();
  });
});
