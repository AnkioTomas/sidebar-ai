// Shared streaming client: one chat request → correlated sai-* events.
// Used by the side panel and the content-script popup alike.
import type { ChatPayloadMap, ToolName } from './types.js';

export interface ChatStream {
  id: string;
  /** Resolves with full text; resolves early with '' when cancelled. */
  promise: Promise<string>;
  cancel(): void;
  onChunk(cb: (delta: string) => void): void;
}

interface Handlers {
  onChunk?: (delta: string) => void;
  onDone?: (text: string) => void;
  onError?: (message: string) => void;
}

const streams = new Map<string, Handlers>();
let seq = 0;

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || typeof msg.requestId !== 'string') return;
  const h = streams.get(msg.requestId);
  if (!h) return;
  if (msg.type === 'sai-stream') h.onChunk?.(msg.chunk);
  else if (msg.type === 'sai-done') {
    streams.delete(msg.requestId);
    h.onDone?.(msg.text);
  } else if (msg.type === 'sai-error') {
    streams.delete(msg.requestId);
    h.onError?.(msg.message);
  }
});

export function chatStream<T extends ToolName>(tool: T, payload: ChatPayloadMap[T]): ChatStream {
  const id = `req-${++seq}-${Date.now()}`;
  let chunkCb: ((delta: string) => void) | undefined;
  let settle!: (text: string) => void;
  const promise = new Promise<string>((resolve, reject) => {
    settle = resolve;
    streams.set(id, {
      onChunk: (d) => chunkCb?.(d),
      onDone: resolve,
      onError: (m) => reject(new Error(m)),
    });
  });
  chrome.runtime.sendMessage({ type: 'sai-chat', requestId: id, tool, payload });
  return {
    id,
    promise,
    onChunk: (cb) => {
      chunkCb = cb;
    },
    cancel: () => {
      streams.delete(id);
      settle('');
      chrome.runtime.sendMessage({ type: 'sai-cancel', requestId: id });
    },
  };
}
