import { describe, expect, it, vi } from 'vitest';
import { historyForRequest, sendChat, type ChatMessage } from '../../src/lib/chat-client.ts';
import { parseReply } from '../../src/lib/chat-markdown.ts';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

describe('T-44 chat client (FR-08, API-01)', () => {
  it('posts the history and returns the reply', async () => {
    const fetchImpl = vi.fn(async () => json(200, { ok: true, data: { reply: 'Hello' } }));
    const messages: ChatMessage[] = [{ role: 'user', content: 'Hi' }];
    await expect(sendChat(messages, fetchImpl)).resolves.toEqual({ ok: true, reply: 'Hello' });
    expect(fetchImpl).toHaveBeenCalledWith('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
    });
  });

  it('maps 429 to rate-limited with retryAfter', async () => {
    const fetchImpl = vi.fn(async () =>
      json(429, { ok: false, error: { code: 'RATE_LIMITED', message: 'x', retryAfter: 120 } }),
    );
    await expect(sendChat([{ role: 'user', content: 'Hi' }], fetchImpl)).resolves.toEqual({
      ok: false,
      kind: 'rate-limited',
      retryAfter: 120,
    });
  });

  it('maps upstream, config and unknown failures to unavailable', async () => {
    for (const [status, code] of [
      [502, 'UPSTREAM_ERROR'],
      [503, 'MISCONFIGURED'],
      [500, 'INTERNAL'],
    ] as const) {
      const fetchImpl = vi.fn(async () =>
        json(status, { ok: false, error: { code, message: 'x' } }),
      );
      await expect(sendChat([{ role: 'user', content: 'Hi' }], fetchImpl)).resolves.toEqual({
        ok: false,
        kind: 'unavailable',
      });
    }
    const html = vi.fn(async () => new Response('<html>', { status: 200 }));
    await expect(sendChat([{ role: 'user', content: 'Hi' }], html)).resolves.toEqual({
      ok: false,
      kind: 'unavailable',
    });
  });

  it('maps a network failure to offline', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(sendChat([{ role: 'user', content: 'Hi' }], fetchImpl)).resolves.toEqual({
      ok: false,
      kind: 'offline',
    });
  });

  it('keeps at most 10 messages, starting with a user turn', () => {
    const messages: ChatMessage[] = Array.from({ length: 13 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `m${i}`,
    }));
    const out = historyForRequest(messages);
    expect(out.length).toBeLessThanOrEqual(10);
    expect(out[0]?.role).toBe('user');
    expect(out.at(-1)).toEqual(messages.at(-1));
  });
});

describe('T-44 reply formatting (API-01 light markdown, rendered as text)', () => {
  it('splits paragraphs and bullet lists', () => {
    expect(parseReply('First line.\n\n- one\n- two\n\nLast.')).toEqual([
      { type: 'p', parts: [{ type: 'text', text: 'First line.' }] },
      {
        type: 'ul',
        items: [[{ type: 'text', text: 'one' }], [{ type: 'text', text: 'two' }]],
      },
      { type: 'p', parts: [{ type: 'text', text: 'Last.' }] },
    ]);
  });

  it('keeps bold and safe links, and leaves anything else as plain text', () => {
    expect(parseReply('See **Tindahan POS** at [the page](/projects/tindahan-pos).')).toEqual([
      {
        type: 'p',
        parts: [
          { type: 'text', text: 'See ' },
          { type: 'strong', text: 'Tindahan POS' },
          { type: 'text', text: ' at ' },
          { type: 'link', text: 'the page', href: '/projects/tindahan-pos' },
          { type: 'text', text: '.' },
        ],
      },
    ]);
    expect(parseReply('[x](javascript:alert(1)) <b>hi</b>')).toEqual([
      { type: 'p', parts: [{ type: 'text', text: '[x](javascript:alert(1)) <b>hi</b>' }] },
    ]);
  });

  it('links bare https URLs and site paths like /#contact', () => {
    const parts = parseReply('Use https://example.com/a or /#contact.')[0];
    expect(parts).toEqual({
      type: 'p',
      parts: [
        { type: 'text', text: 'Use ' },
        { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
        { type: 'text', text: ' or ' },
        { type: 'link', text: '/#contact', href: '/#contact' },
        { type: 'text', text: '.' },
      ],
    });
  });
});
