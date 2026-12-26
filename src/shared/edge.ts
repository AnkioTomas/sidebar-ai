// Edge Translate: free direct endpoint (no key). Fetched by the background
// worker to dodge page CORS; content script and panel go through messaging.
import type { ChatStream } from './stream.js';
import type { Paragraph } from './types.js';

const ENDPOINT = 'https://edge.microsoft.com/translate/translatetext';

const NAME_TO_CODE: Record<string, string> = {
  简体中文: 'zh-Hans',
  繁體中文: 'zh-Hant',
  english: 'en',
  日本語: 'ja',
  한국어: 'ko',
  français: 'fr',
  deutsch: 'de',
  español: 'es',
  português: 'pt',
  русский: 'ru',
};

/** Maps a display name (or 'auto') to an Edge language code. */
export function edgeTargetName(target: string, pageLang?: string): string {
  const key = target.trim();
  if (!key || key.toLowerCase() === 'auto') {
    return (pageLang ?? '').toLowerCase().startsWith('zh') ? 'en' : 'zh-Hans';
  }
  return NAME_TO_CODE[key.toLowerCase()] ?? key;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Builds the tag-protocol output PageTranslator/TagStream already consume. */
export function buildTaggedHtml(paragraphs: Paragraph[], texts: string[]): string {
  const blocks: string[] = [];
  texts.forEach((text, i) => {
    const p = paragraphs[i];
    if (p) blocks.push(`<${p.tag} idx="${p.idx}" tag="${p.tag}">${escapeHtml(text)}</${p.tag}>`);
  });
  return blocks.join('\n');
}

/** Raw fetch, used inside the service worker. */
export async function edgeFetch(texts: string[], to: string): Promise<string[]> {
  const url = `${ENDPOINT}?from=&to=${encodeURIComponent(to)}&isEnterpriseClient=false`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(texts),
  });
  if (!res.ok) throw new Error(`Edge translate HTTP ${res.status}`);
  const data = (await res.json()) as { translations?: { text?: string }[] }[];
  return texts.map((_, i) => data[i]?.translations?.[0]?.text ?? '');
}

let seq = 0;

/** Translates via the background worker (Edge endpoint). */
export function edgeTranslate(texts: string[], to: string): Promise<string[]> {
  const requestId = `edge-${++seq}-${Date.now()}`;
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'sai-edge-translate', requestId, texts, to }, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (resp?.error) reject(new Error(String(resp.error)));
      else resolve((resp?.texts ?? []) as string[]);
    });
  });
}

/** ChatStream adapter so PageTranslator reuses the tag pipeline unchanged. */
export function edgePageStream(paragraphs: Paragraph[], to: string): ChatStream {
  let chunkCb: ((delta: string) => void) | undefined;
  let cancelled = false;
  const promise = edgeTranslate(
    paragraphs.map((p) => p.text),
    to,
  ).then((texts) => {
    const tagged = buildTaggedHtml(paragraphs, texts);
    if (!cancelled) chunkCb?.(tagged);
    return tagged;
  });
  return {
    id: `edge-stream-${++seq}`,
    promise,
    cancel: () => {
      cancelled = true;
    },
    onChunk: (cb) => {
      chunkCb = cb;
    },
  };
}
