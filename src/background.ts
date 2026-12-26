// Service worker: the only place that talks to the gateway.
// Builds prompts from settings + request payload, streams SSE back as broadcast events.
import { listModels, streamChat } from './shared/gateway.js';
import type { GatewayMessage } from './shared/gateway.js';
import { edgeFetch } from './shared/edge.js';
import { sessionStore } from './shared/storage.js';
import { applyTemplate } from './shared/prompts.js';
import { loadSettings } from './shared/settings.js';
import type { ChatPayloadMap, Settings, ToolName } from './shared/types.js';

const PENDING_KEY = 'sidebar-ai:pending';
const aborts = new Map<string, AbortController>();

void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

/** Side panel where available, a dedicated window otherwise (Firefox fallback). */
async function openPanel(windowId: number): Promise<void> {
  if (chrome.sidePanel) {
    await chrome.sidePanel.open({ windowId });
    return;
  }
  await chrome.windows.create({
    url: chrome.runtime.getURL('pages/sidepanel.html'),
    width: 420,
    height: 800,
  });
}

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-panel') return;
  void chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      if (tab?.windowId != null) return openPanel(tab.windowId);
    })
    .catch(() => {});
});

function broadcast(msg: unknown): void {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Output language for summarize/ask answers. 'auto' lets the model decide. */
function outputLang(settings: Settings): string {
  if (settings.language === 'zh') return '简体中文';
  if (settings.language === 'en') return 'English';
  return 'auto';
}

type Builders = {
  [K in ToolName]: (payload: ChatPayloadMap[K], settings: Settings) => GatewayMessage[];
};

const builders: Builders = {
  translate: (payload, settings) => {
    const ctx = payload.context;
    const tpl = settings.prompts.translate;
    return withSystem(
      tpl.system,
      applyTemplate(tpl.user, {
        lang: payload.target,
        title: ctx.title,
        url: ctx.url,
        text: payload.text,
      }),
    );
  },
  summarize: (payload, settings) => {
    const ctx = payload.context;
    const tpl = settings.prompts.summarize;
    return withSystem(
      tpl.system,
      applyTemplate(tpl.user, {
        lang: outputLang(settings),
        title: ctx.title,
        url: ctx.url,
        content: ctx.content,
        text: payload.text,
      }),
    );
  },
  ask: (payload, settings) => {
    const ctx = payload.context;
    const head = ctx.content.trim() || ctx.selectedText.trim();
    // Follow-up turns reuse the page context already present in history.
    const user = head
      ? applyTemplate(settings.prompts.ask.user, {
          title: ctx.title,
          url: ctx.url,
          selectedText: ctx.selectedText,
          content: ctx.content,
          question: payload.question,
        })
      : payload.question;
    return [
      ...(settings.prompts.ask.system.trim()
        ? [{ role: 'system' as const, content: settings.prompts.ask.system }]
        : []),
      ...payload.history,
      { role: 'user' as const, content: user },
    ];
  },
  pageTranslate: (payload, settings) => {
    const tpl = settings.prompts.pageTranslate;
    const paragraphs = payload.paragraphs
      .map((p) => `<${p.tag} idx="${p.idx}" tag="${p.tag}">${p.text}</${p.tag}>`)
      .join('\n');
    return withSystem(tpl.system, applyTemplate(tpl.user, { lang: payload.target, paragraphs }));
  },
};

function withSystem(system: string, user: string): GatewayMessage[] {
  return system.trim()
    ? [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ]
    : [{ role: 'user', content: user }];
}

function buildMessages<T extends ToolName>(
  tool: T,
  payload: ChatPayloadMap[T],
  settings: Settings,
): GatewayMessage[] {
  return builders[tool](payload, settings);
}

function startChat<T extends ToolName>(requestId: string, tool: T, payload: ChatPayloadMap[T]): void {
  const controller = new AbortController();
  aborts.set(requestId, controller);
  void loadSettings()
    .then((settings) =>
      streamChat({
        apiUrl: settings.apiUrl,
        token: settings.token,
        model: settings.model,
        messages: buildMessages(tool, payload, settings),
        signal: controller.signal,
        onChunk: (chunk) => broadcast({ type: 'sai-stream', requestId, chunk }),
      }),
    )
    .then((text) => broadcast({ type: 'sai-done', requestId, text }))
    .catch((err: unknown) => {
      if (!controller.signal.aborted) {
        broadcast({ type: 'sai-error', requestId, message: errMessage(err) });
      }
    })
    .finally(() => aborts.delete(requestId));
}

interface AnyMessage {
  type?: string;
  requestId?: string;
  tool?: ToolName;
  payload?: ChatPayloadMap[ToolName];
  text?: string;
  question?: string;
  tabId?: number;
  texts?: string[];
  to?: string;
}

chrome.runtime.onMessage.addListener((msg: AnyMessage, _sender, sendResponse) => {
  switch (msg?.type) {
    case 'sai-chat':
      if (msg.requestId && msg.tool && msg.payload) {
        // Payload shape is validated by the sender; ToolName keys the map.
        startChat(msg.requestId, msg.tool, msg.payload as ChatPayloadMap[typeof msg.tool]);
        sendResponse({ ok: true });
      }
      return true;
    case 'sai-cancel':
      if (msg.requestId) aborts.get(msg.requestId)?.abort();
      return;
    case 'sai-models': {
      const requestId = msg.requestId ?? '';
      void loadSettings()
        .then((s) => listModels(s.apiUrl, s.token))
        .then((models) => broadcast({ type: 'sai-models', requestId, models }))
        .catch((err: unknown) => broadcast({ type: 'sai-models-error', requestId, message: errMessage(err) }));
      return;
    }
    case 'sai-edge-translate': {
      edgeFetch(msg.texts ?? [], msg.to ?? 'zh-Hans')
        .then((texts) => sendResponse({ requestId: msg.requestId, texts }))
        .catch((err: unknown) => sendResponse({ requestId: msg.requestId, error: errMessage(err) }));
      return true;
    }
    case 'sai-open-panel': {
      const pending = {
        tool: msg.tool ?? 'translate',
        tabId: msg.tabId ?? -1,
        text: msg.text ?? '',
        question: msg.question ?? '',
      };
      void sessionStore.set({ [PENDING_KEY]: pending });
      void chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          if (tab?.windowId != null) return openPanel(tab.windowId);
        })
        .catch(() => {});
      return;
    }
    default:
      return undefined;
  }
});
