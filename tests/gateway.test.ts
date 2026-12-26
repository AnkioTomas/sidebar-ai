import { describe, expect, it } from 'vitest';
import { authHeaders, endpoints, extractDelta, parseSse } from '../src/shared/gateway.js';

describe('endpoints', () => {
  it('keeps a full chat-completions URL and derives models', () => {
    expect(endpoints('http://127.0.0.1:18789/v1/chat/completions')).toEqual({
      chat: 'http://127.0.0.1:18789/v1/chat/completions',
      models: 'http://127.0.0.1:18789/v1/models',
    });
  });
  it('derives chat from a models URL', () => {
    expect(endpoints('http://127.0.0.1:11434/v1/models').chat).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });
  it('appends to a base path', () => {
    expect(endpoints('https://api.openai.com/v1/')).toEqual({
      chat: 'https://api.openai.com/v1/chat/completions',
      models: 'https://api.openai.com/v1/models',
    });
  });
  it('treats a bare origin as needing /v1', () => {
    expect(endpoints('http://127.0.0.1:11434')).toEqual({
      chat: 'http://127.0.0.1:11434/v1/chat/completions',
      models: 'http://127.0.0.1:11434/v1/models',
    });
  });
  it('trims whitespace and trailing slashes', () => {
    expect(endpoints('  http://127.0.0.1:18789/v1///  ').chat).toBe(
      'http://127.0.0.1:18789/v1/chat/completions',
    );
  });
});

describe('authHeaders', () => {
  it('omits Authorization when token is empty', () => {
    expect(authHeaders('')).toEqual({ 'Content-Type': 'application/json' });
    expect(authHeaders('  ')).toEqual({ 'Content-Type': 'application/json' });
  });
  it('adds a Bearer token', () => {
    expect(authHeaders(' abc ').Authorization).toBe('Bearer abc');
  });
});

describe('parseSse', () => {
  it('collects data events and keeps the partial tail', () => {
    const buffer = 'data: {"a":1}\ndata: {"b":2}\ndata: {"c":';
    const { events, rest } = parseSse(buffer);
    expect(events).toEqual(['{"a":1}', '{"b":2}']);
    expect(rest).toBe('data: {"c":');
  });
  it('drops [DONE], comments and blank data', () => {
    const buffer = ': comment\ndata: [DONE]\ndata:   \ndata: {"x":1}\n';
    const { events, rest } = parseSse(buffer);
    expect(events).toEqual(['{"x":1}']);
    expect(rest).toBe('');
  });
  it('handles CRLF line endings', () => {
    const { events } = parseSse('data: {"a":1}\r\ndata: {"b":2}\r\n');
    expect(events).toEqual(['{"a":1}', '{"b":2}']);
  });
});

describe('extractDelta', () => {
  it('reads choices[0].delta.content', () => {
    expect(extractDelta('{"choices":[{"delta":{"content":"hi"}}]}')).toBe('hi');
  });
  it('returns empty string for junk or missing fields', () => {
    expect(extractDelta('not json')).toBe('');
    expect(extractDelta('{"choices":[]}')).toBe('');
    expect(extractDelta('{}')).toBe('');
  });
});
