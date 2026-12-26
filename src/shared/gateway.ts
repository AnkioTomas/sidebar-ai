/** Message shape accepted by the gateway (superset of ChatMessage). */
export interface GatewayMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Derive the chat-completions and models URLs from whatever the user typed:
 * a full `.../v1/chat/completions` (or `/v1/models`) URL, a base like
 * `.../v1`, or a bare `host:port` origin.
 */
export function endpoints(apiUrl: string): { chat: string; models: string } {
  const url = apiUrl.trim().replace(/\/+$/, '');
  if (url.endsWith('/chat/completions')) {
    return { chat: url, models: `${url.slice(0, -'chat/completions'.length)}models` };
  }
  if (url.endsWith('/models')) {
    return { chat: `${url.slice(0, -'models'.length)}chat/completions`, models: url };
  }
  const base = new URL(url).pathname === '/' ? `${url}/v1` : url;
  return { chat: `${base}/chat/completions`, models: `${base}/models` };
}

export function authHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const t = token.trim();
  if (t) headers['Authorization'] = `Bearer ${t}`;
  return headers;
}

export interface SseParseResult {
  /** Raw `data:` payloads, `[DONE]` and comments already dropped */
  events: string[];
  /** Un-terminated trailing line, feed back with the next read */
  rest: string;
}

/** Split an SSE buffer into complete `data:` events + the trailing partial line. */
export function parseSse(buffer: string): SseParseResult {
  const lines = buffer.split('\n');
  const rest = lines.pop() ?? '';
  const events: string[] = [];
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    events.push(data);
  }
  return { events, rest };
}

/** Extract `choices[0].delta.content` from one SSE event payload. */
export function extractDelta(json: string): string {
  try {
    const obj = JSON.parse(json) as { choices?: { delta?: { content?: string } }[] };
    return obj.choices?.[0]?.delta?.content ?? '';
  } catch {
    return '';
  }
}

export interface StreamChatOptions {
  apiUrl: string;
  token: string;
  model: string;
  messages: GatewayMessage[];
  signal?: AbortSignal;
  onChunk: (delta: string) => void;
}

/** POST /v1/chat/completions with stream:true. Resolves with the full text. */
export async function streamChat(opts: StreamChatOptions): Promise<string> {
  const body: Record<string, unknown> = { messages: opts.messages, stream: true };
  const model = opts.model.trim();
  if (model) body['model'] = model;

  const res = await fetch(endpoints(opts.apiUrl).chat, {
    method: 'POST',
    headers: authHeaders(opts.token),
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse(buffer);
    buffer = rest;
    for (const event of events) {
      const delta = extractDelta(event);
      if (delta) {
        full += delta;
        opts.onChunk(delta);
      }
    }
  }
  return full;
}

/** GET /v1/models → model ids. */
export async function listModels(apiUrl: string, token: string): Promise<string[]> {
  const res = await fetch(endpoints(apiUrl).models, { headers: authHeaders(token) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { data?: { id?: string }[] };
  const models = Array.isArray(data.data) ? data.data : [];
  return models.map((m) => m?.id).filter((id): id is string => typeof id === 'string' && id.length > 0);
}
