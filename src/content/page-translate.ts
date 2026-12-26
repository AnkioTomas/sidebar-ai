// Whole-page translation: readability-filtered paragraphs → tagged stream → inline blocks.
import { Readability } from '@mozilla/readability';
import type { ChatStream } from '../shared/stream.js';
import { TagStream } from '../shared/tagstream.js';
import type { PageTranslateMode, Paragraph } from '../shared/types.js';

const TARGET_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, dd, figcaption';
const BATCH_PARAGRAPHS = 25;
const BATCH_CHARS = 6000;
const TRANS_CLASS = 'sai-trans';

interface Para {
  idx: number;
  tag: string;
  text: string;
  el: Element;
}

export type TranslateState = 'idle' | 'running' | 'done' | 'error';

export type StreamFactory = (paragraphs: Paragraph[], target: string) => ChatStream;

export interface PageTranslateHooks {
  onProgress(done: number, total: number): void;
  onState(state: TranslateState, message?: string): void;
}

/**
 * Extracts article paragraphs, translates them in batches through the
 * gateway tag protocol and injects each result after its source paragraph.
 */
export class PageTranslator {
  private paras: Para[] = [];
  private byIdx = new Map<number, Para>();
  private originals = new Map<number, string>();
  private mode: PageTranslateMode = 'bilingual';
  private reverted = false;
  private readonly translations = new Map<number, { tag: string; html: string }>();
  private current: ChatStream | null = null;
  private cancelled = false;
  private total = 0;

  constructor(private readonly hooks: PageTranslateHooks) {}

  hasTranslations(): boolean {
    return this.translations.size > 0;
  }

  /** Re-collect paragraphs and translate everything. */
  async run(createStream: StreamFactory, target: string, mode: PageTranslateMode): Promise<void> {
    this.mode = mode;
    this.cancelled = false;
    this.clearBlocks();
    this.translations.clear();
    this.collect();
    if (this.paras.length === 0) {
      this.hooks.onState('error', 'no-paragraphs');
      return;
    }
    this.total = this.paras.length;
    this.hooks.onProgress(0, this.total);
    this.hooks.onState('running');

    for (const batch of this.batches()) {
      if (this.cancelled) return;
      const ok = await this.translateBatch(batch, createStream, target);
      if (!ok || this.cancelled) return;
    }
    if (!this.cancelled) this.hooks.onState('done');
  }

  cancel(): void {
    this.cancelled = true;
    this.current?.cancel();
    this.current = null;
    this.clearBlocks();
    this.translations.clear();
    this.hooks.onState('idle');
  }

  /** Toggle visibility of injected blocks. Returns true when now hidden. */
  toggle(): boolean {
    if (this.mode === 'replace') {
      this.reverted = !this.reverted;
      for (const [idx, saved] of this.translations) {
        const para = this.byIdx.get(idx);
        if (!para) continue;
        para.el.innerHTML = this.reverted
          ? (this.originals.get(idx) ?? saved.html)
          : saved.html;
      }
      return this.reverted;
    }
    return document.body.classList.toggle('sai-trans-hidden');
  }

  private clearBlocks(): void {
    document.querySelectorAll(`.${TRANS_CLASS}`).forEach((el) => el.remove());
    for (const [idx, html] of this.originals) {
      const para = this.byIdx.get(idx);
      if (para) para.el.innerHTML = html;
    }
    document.body.classList.remove('sai-trans-hidden');
    this.originals.clear();
    this.byIdx.clear();
    this.reverted = false;
  }

  /** Tag candidates on the live DOM, clone, keep what Readability selected. */
  private collect(): void {
    const candidates = new Map<number, Para>();
    document.querySelectorAll(TARGET_SELECTOR).forEach((el, i) => {
      const text = (el.textContent ?? '').trim();
      if (text.length === 0) return;
      el.setAttribute('data-sai-idx', String(i));
      candidates.set(i, { idx: i, tag: el.tagName.toLowerCase(), text, el });
    });

    let kept: Para[] = [];
    try {
      const reader = new Readability(document.cloneNode(true) as Document, { charThreshold: 0 });
      const article = reader.parse();
      if (article?.content) {
        const doc = new DOMParser().parseFromString(article.content, 'text/html');
        doc.querySelectorAll('[data-sai-idx]').forEach((el) => {
          const para = candidates.get(Number(el.getAttribute('data-sai-idx')));
          if (para) kept.push(para);
        });
      }
    } catch {
      kept = [];
    }
    this.paras = kept.length > 0 ? kept : [...candidates.values()];
    this.byIdx.clear();
    for (const p of this.paras) this.byIdx.set(p.idx, p);
  }

  private *batches(): Generator<Para[]> {
    let batch: Para[] = [];
    let chars = 0;
    for (const para of this.paras) {
      batch.push(para);
      chars += para.text.length;
      if (batch.length >= BATCH_PARAGRAPHS || chars >= BATCH_CHARS) {
        yield batch;
        batch = [];
        chars = 0;
      }
    }
    if (batch.length > 0) yield batch;
  }

  private translateBatch(batch: Para[], createStream: StreamFactory, target: string): Promise<boolean> {
    return new Promise((resolve) => {
      const tagStream = new TagStream();
      let settled = false;
      const finish = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        this.current = null;
        resolve(ok && !this.cancelled);
      };
      const paragraphs: Paragraph[] = batch.map((p) => ({ idx: p.idx, tag: p.tag, text: p.text }));
      const stream = createStream(paragraphs, target);
      this.current = stream;
      stream.onChunk((chunk) => {
        for (const block of tagStream.push(chunk)) {
          this.inject(block, batch);
          this.hooks.onProgress(this.translations.size, this.total);
        }
      });
      stream.promise
        .then(() => {
          for (const block of tagStream.flush()) this.inject(block, batch);
          this.hooks.onProgress(this.translations.size, this.total);
          finish(true);
        })
        .catch(() => {
          if (!this.cancelled) this.hooks.onState('error', 'stream-failed');
          finish(false);
        });
    });
  }

  private inject(block: { idx: number; tag: string; html: string }, batch: Para[]): void {
    const para = batch.find((p) => p.idx === block.idx);
    if (!para) return;
    this.translations.set(block.idx, { tag: block.tag, html: block.html });
    if (this.mode === 'replace') {
      if (!this.originals.has(block.idx)) this.originals.set(block.idx, para.el.innerHTML);
      para.el.innerHTML = block.html;
      return;
    }
    para.el.parentElement?.querySelector(`.${TRANS_CLASS}[data-sai-idx="${block.idx}"]`)?.remove();
    const el = document.createElement(block.tag);
    el.className = TRANS_CLASS;
    el.setAttribute('data-sai-idx', String(block.idx));
    el.innerHTML = block.html;
    para.el.after(el);
  }
}
