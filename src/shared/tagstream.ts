export interface TranslatedBlock {
  idx: number;
  tag: string;
  html: string;
}

const ALLOWED_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'dd', 'dt', 'blockquote',
  'pre', 'td', 'th', 'figcaption', 'strong', 'em', 'code', 'a', 'span', 'div',
]);

const TAG_RE = /<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*\bidx="(\d+)"[^>]*>([\s\S]*?)<\/\1>/g;
const FENCE_RE = /```[a-zA-Z]*[ \t]*\r?\n?/g;

/**
 * Incremental parser for the page-translate output format
 * `<h2 idx="0" tag="h2">text</h2>`. Chunks may split tags anywhere;
 * complete matches are emitted, the remainder stays buffered.
 */
export class TagStream {
  private buffer = '';

  push(chunk: string): TranslatedBlock[] {
    this.buffer += chunk;
    return this.drain();
  }

  flush(): TranslatedBlock[] {
    return this.drain();
  }

  private drain(): TranslatedBlock[] {
    const source = this.buffer.replace(FENCE_RE, '');
    const out: TranslatedBlock[] = [];
    const re = new RegExp(TAG_RE.source, 'g');
    let lastEnd = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(source)) !== null) {
      const tag = m[1]!.toLowerCase();
      out.push({
        idx: Number(m[2]),
        tag: ALLOWED_TAGS.has(tag) ? tag : 'p',
        html: m[3] ?? '',
      });
      lastEnd = re.lastIndex;
    }
    this.buffer = source.slice(lastEnd);
    return out;
  }
}
