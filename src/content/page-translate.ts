// Whole-page translation: every visible text run → tagged stream → inline blocks.
// Units are Text nodes, so inline UI text (links, buttons, spans, cells)
// translates alongside paragraphs. A MutationObserver re-applies translations
// after SPA re-renders clobber them and picks up nodes rendered late.
import type { ChatStream } from '../shared/stream.js';
import { TagStream } from '../shared/tagstream.js';
import type { PageTranslateMode, Paragraph } from '../shared/types.js';

const BATCH_UNITS = 25;
const BATCH_CHARS = 6000;
const TRANS_CLASS = 'sai-trans';
const SKIP_SEL = 'script, style, noscript, textarea, template, .sai-root, .sai-trans';

interface Unit {
  node: Text;
  text: string;
}

export type TranslateState = 'idle' | 'running' | 'done' | 'error';

export type StreamFactory = (paragraphs: Paragraph[], target: string) => ChatStream;

export interface PageTranslateHooks {
  onProgress(done: number, total: number): void;
  onState(state: TranslateState, message?: string): void;
}

/** TagStream blocks carry escaped html; inline injection needs plain text. */
function decodeHtml(html: string): string {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el.textContent ?? '';
}

/** Keep the source node's edge whitespace around a translation. */
function pad(raw: string, translated: string): string {
  const lead = raw.slice(0, raw.length - raw.trimStart().length);
  const tail = raw.slice(raw.trimEnd().length);
  return lead + translated + tail;
}

export class PageTranslator {
  private mode: PageTranslateMode = 'bilingual';
  private readonly translated = new Map<Text, string>();
  private readonly originals = new Map<Text, string>();
  private readonly spans = new Map<Text, HTMLElement>();
  private current: ChatStream | null = null;
  private factory: StreamFactory | null = null;
  private target = '';
  private cancelled = false;
  private failed = false;
  private reverted = false;
  private passing = false;
  private dirty = false;
  private total = 0;
  private observer: MutationObserver | null = null;
  private obsTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly hooks: PageTranslateHooks) {}

  /** Re-collect every visible text run and translate them. */
  async run(createStream: StreamFactory, target: string, mode: PageTranslateMode): Promise<void> {
    this.mode = mode;
    this.cancelled = false;
    this.failed = false;
    this.factory = createStream;
    this.target = target;
    this.clearBlocks();
    this.translated.clear();
    this.total = 0;
    this.watch();
    this.hooks.onProgress(0, 0);
    this.hooks.onState('running');
    await this.pass(true);
    if (!this.cancelled && !this.failed) this.hooks.onState('done');
  }

  cancel(): void {
    this.cancelled = true;
    this.current?.cancel();
    this.current = null;
    this.observer?.disconnect();
    this.observer = null;
    clearTimeout(this.obsTimer);
    this.clearBlocks();
    this.translated.clear();
    this.hooks.onState('idle');
  }

  /** Toggle visibility of injected blocks. Returns true when now hidden. */
  toggle(): boolean {
    if (this.mode === 'replace') {
      this.reverted = !this.reverted;
      for (const [node, text] of this.translated) {
        const raw = this.originals.get(node);
        if (raw !== undefined && node.isConnected) node.nodeValue = this.reverted ? raw : pad(raw, text);
      }
      return this.reverted;
    }
    return document.body.classList.toggle('sai-trans-hidden');
  }

  private clearBlocks(): void {
    for (const span of this.spans.values()) span.remove();
    for (const [node, html] of this.originals) if (node.isConnected) node.nodeValue = html;
    this.spans.clear();
    this.originals.clear();
    this.reverted = false;
  }

  // --- DOM watching: re-apply after re-renders, translate nodes rendered late ---
  private watch(): void {
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => this.schedulePass());
    this.observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  private schedulePass(): void {
    if (this.cancelled) return;
    this.dirty = true;
    clearTimeout(this.obsTimer);
    this.obsTimer = setTimeout(() => {
      this.dirty = false;
      void this.pass(false);
    }, 400);
  }

  /** Visible text runs without a translation yet: everything on the first pass. */
  private collect(): Unit[] {
    const visibleCache = new Map<Element, boolean>();
    const units: Unit[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode() as Text | null;
    while (node) {
      const raw = node.nodeValue ?? '';
      const text = raw.trim();
      const parent = node.parentElement;
      if (text && parent) {
        let visible = visibleCache.get(parent);
        if (visible === undefined) {
          visible = !parent.closest(SKIP_SEL) && parent.getClientRects().length > 0;
          visibleCache.set(parent, visible);
        }
        if (visible && !this.translated.has(node)) units.push({ node, text });
      }
      node = walker.nextNode() as Text | null;
    }
    return units;
  }

  /** Re-apply translations a re-render clobbered and rebuild lost bilingual spans. */
  private revive(): void {
    for (const [node, text] of [...this.translated]) {
      if (!node.isConnected) {
        this.translated.delete(node);
        continue;
      }
      const raw = this.originals.get(node);
      if (this.mode === 'replace') {
        if (raw !== undefined && node.nodeValue !== (this.reverted ? raw : pad(raw, text))) {
          node.nodeValue = this.reverted ? raw : pad(raw, text);
        }
      } else if (!this.spans.get(node)?.isConnected) {
        const span = document.createElement('span');
        span.className = TRANS_CLASS;
        node.after(span);
        this.spans.set(node, span);
        span.textContent = text;
      }
    }
    for (const [node, span] of [...this.spans]) if (!span.isConnected) this.spans.delete(node);
  }

  private *batches(units: Unit[]): Generator<Unit[]> {
    let batch: Unit[] = [];
    let chars = 0;
    for (const unit of units) {
      batch.push(unit);
      chars += unit.text.length;
      if (batch.length >= BATCH_UNITS || chars >= BATCH_CHARS) {
        yield batch;
        batch = [];
        chars = 0;
      }
    }
    if (batch.length > 0) yield batch;
  }

  private async pass(full: boolean): Promise<void> {
    if (this.passing || this.cancelled) return;
    this.passing = true;
    try {
      this.revive();
      const units = this.collect();
      if (units.length === 0) {
        if (full) this.failed = true;
        return;
      }
      this.total += units.length;
      this.hooks.onProgress(this.translated.size, this.total);
      for (const batch of this.batches(units)) {
        if (this.cancelled) return;
        const ok = await this.translateBatch(batch);
        if (!ok || this.cancelled) return;
      }
    } finally {
      this.passing = false;
      if (this.dirty && this.observer) this.schedulePass();
    }
  }

  private translateBatch(batch: Unit[]): Promise<boolean> {
    return new Promise((resolve) => {
      const tagStream = new TagStream();
      let settled = false;
      const finish = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        this.current = null;
        resolve(ok && !this.cancelled);
      };
      const paragraphs: Paragraph[] = batch.map((unit, i) => ({ idx: i, tag: 'span', text: unit.text }));
      const stream = (this.factory as StreamFactory)(paragraphs, this.target);
      this.current = stream;
      stream.onChunk((chunk) => {
        for (const block of tagStream.push(chunk)) this.apply(batch, block);
        this.hooks.onProgress(this.translated.size, this.total);
      });
      stream.promise
        .then(() => {
          for (const block of tagStream.flush()) this.apply(batch, block);
          this.hooks.onProgress(this.translated.size, this.total);
          finish(true);
        })
        .catch(() => {
          if (!this.cancelled) {
            this.failed = true;
            this.hooks.onState('error', 'stream-failed');
          }
          finish(false);
        });
    });
  }

  private apply(batch: Unit[], block: { idx: number; html: string }): void {
    const unit = batch[block.idx];
    if (!unit || !unit.node.isConnected) return;
    const text = decodeHtml(block.html);
    this.translated.set(unit.node, text);
    if (this.mode === 'replace') {
      const raw = unit.node.nodeValue ?? '';
      if (!this.originals.has(unit.node)) this.originals.set(unit.node, raw);
      unit.node.nodeValue = pad(raw, text);
    } else {
      let span = this.spans.get(unit.node);
      if (!span || !span.isConnected) {
        span = document.createElement('span');
        span.className = TRANS_CLASS;
        unit.node.after(span);
        this.spans.set(unit.node, span);
      }
      span.textContent = text;
    }
  }
}
