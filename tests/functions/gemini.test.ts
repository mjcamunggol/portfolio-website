import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MODEL,
  generateReply,
  MAX_OUTPUT_TOKENS,
  resolveModel,
} from '../../functions/_lib/gemini.ts';
import type { ApiError } from '../../functions/_lib/http.ts';

const CONFIG = { apiKey: 'test-secret-gemini-key' };
const TURNS = [
  { role: 'user', text: 'Hi' },
  { role: 'model', text: 'Hello!' },
  { role: 'user', text: 'What do you build?' },
] as const;

const fetchMock = vi.fn<typeof fetch>();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const reply = (parts: unknown[], finishReason = 'STOP') =>
  json(200, { candidates: [{ content: { role: 'model', parts }, finishReason }] });

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('T-26 gemini.ts (API-01)', () => {
  it('sends the system instruction, the turns and the output cap; key in a header only', async () => {
    fetchMock.mockResolvedValue(reply([{ text: 'I build ' }, { text: 'things.' }]));
    expect(await generateReply(CONFIG, 'SYSTEM', TURNS)).toEqual({
      blocked: false,
      text: 'I build things.',
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`,
    );
    expect(String(url)).not.toContain('test-secret-gemini-key');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('test-secret-gemini-key');

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      systemInstruction: { parts: [{ text: 'SYSTEM' }] },
      contents: [
        { role: 'user', parts: [{ text: 'Hi' }] },
        { role: 'model', parts: [{ text: 'Hello!' }] },
        { role: 'user', parts: [{ text: 'What do you build?' }] },
      ],
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: expect.any(Number) },
    });
    expect(MAX_OUTPUT_TOKENS).toBe(600);
  });

  it('uses the configured model', async () => {
    fetchMock.mockResolvedValue(reply([{ text: 'ok' }]));
    await generateReply({ ...CONFIG, model: 'gemini-x.y-flash' }, 'S', TURNS);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      '/models/gemini-x.y-flash:generateContent',
    );
  });

  it('refuses a model name that could change the URL', () => {
    for (const model of ['../x', 'a/b', 'a?b', 'a:b', '']) {
      expect(() => resolveModel(model)).toThrow();
    }
    expect(resolveModel(undefined)).toBe(DEFAULT_MODEL);
  });

  it('skips thought parts and keeps a reply cut at the token cap', async () => {
    fetchMock.mockResolvedValue(
      reply([{ text: 'thinking…', thought: true }, { text: 'Answer' }], 'MAX_TOKENS'),
    );
    expect(await generateReply(CONFIG, 'S', TURNS)).toEqual({ blocked: false, text: 'Answer' });
  });

  it('reports safety blocks as blocked', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { promptFeedback: { blockReason: 'SAFETY' } }));
    expect(await generateReply(CONFIG, 'S', TURNS)).toEqual({ blocked: true });
    fetchMock.mockResolvedValueOnce(reply([], 'SAFETY'));
    expect(await generateReply(CONFIG, 'S', TURNS)).toEqual({ blocked: true });
  });

  it('maps every other failure to UPSTREAM_ERROR', async () => {
    const responses: (() => Promise<Response>)[] = [
      () => Promise.resolve(json(429, { error: { status: 'RESOURCE_EXHAUSTED' } })),
      () => Promise.resolve(json(400, {})),
      () => Promise.resolve(json(500, {})),
      () => Promise.reject(new TypeError('network down')),
      () => Promise.resolve(new Response('<html>', { status: 200 })),
      () => Promise.resolve(json(200, { candidates: [] })),
      () => Promise.resolve(json(200, { candidates: 'nope' })),
      // Thinking used the whole budget: no text at all.
      () => Promise.resolve(reply([{ text: 'hmm', thought: true }], 'MAX_TOKENS')),
      () => Promise.resolve(reply([{ text: '   ' }])),
    ];
    for (const respond of responses) {
      fetchMock.mockImplementationOnce(respond);
      const err = await rejection(generateReply(CONFIG, 'S', TURNS));
      expect(err.code).toBe('UPSTREAM_ERROR');
      expect(err.message).not.toContain('test-secret-gemini-key');
    }
  });
});
