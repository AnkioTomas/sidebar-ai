import { describe, expect, it } from 'vitest';
import { TagStream } from '../src/shared/tagstream.js';

describe('TagStream', () => {
  it('parses complete tags', () => {
    const stream = new TagStream();
    const blocks = stream.push('<h2 idx="0" tag="h2">Hello</h2><p idx="1" tag="p">World</p>');
    expect(blocks).toEqual([
      { idx: 0, tag: 'h2', html: 'Hello' },
      { idx: 1, tag: 'p', html: 'World' },
    ]);
    expect(stream.flush()).toEqual([]);
  });

  it('buffers tags split across chunks', () => {
    const stream = new TagStream();
    expect(stream.push('<h2 idx="0" ta')).toEqual([]);
    expect(stream.push('g="h2">Hel')).toEqual([]);
    const blocks = stream.push('lo</h2><p idx="1" tag="p">W</p>');
    expect(blocks).toEqual([
      { idx: 0, tag: 'h2', html: 'Hello' },
      { idx: 1, tag: 'p', html: 'W' },
    ]);
  });

  it('emits each block only once across chunks', () => {
    const stream = new TagStream();
    const first = stream.push('<p idx="0" tag="p">A</p><p idx="1" tag="p">B</p');
    const second = stream.push('>');
    const third = stream.push('</p>');
    const all = [...first, ...second, ...third, ...stream.flush()];
    expect(all.map((b) => b.idx)).toEqual([0, 1]);
  });

  it('strips code fences', () => {
    const stream = new TagStream();
    const blocks = stream.push('```html\n<p idx="0" tag="p">A</p>\n```');
    expect(blocks).toEqual([{ idx: 0, tag: 'p', html: 'A' }]);
  });

  it('falls back to p for unknown tags', () => {
    const stream = new TagStream();
    const blocks = stream.push('<script idx="0" tag="script">x</script>');
    expect(blocks).toEqual([{ idx: 0, tag: 'p', html: 'x' }]);
  });

  it('keeps prose between tags out of the output', () => {
    const stream = new TagStream();
    const blocks = stream.push('Sure!\n<p idx="0" tag="p">A</p>\nHope that helps.');
    expect(blocks).toEqual([{ idx: 0, tag: 'p', html: 'A' }]);
  });
});
