import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '../../functions/_lib/http.ts';
import { verifyTurnstile } from '../../functions/_lib/turnstile.ts';

const fetchMock = vi.fn<typeof fetch>();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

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

describe('T-27 turnstile.ts (API-02)', () => {
  it('posts secret, token and IP to siteverify and passes on success', async () => {
    fetchMock.mockResolvedValue(json(200, { success: true }));
    await verifyTurnstile('test-secret-turnstile', 'tok', '203.0.113.7');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    const form = init?.body as URLSearchParams;
    expect(form.get('secret')).toBe('test-secret-turnstile');
    expect(form.get('response')).toBe('tok');
    expect(form.get('remoteip')).toBe('203.0.113.7');
  });

  it('leaves out remoteip when the IP is unknown', async () => {
    fetchMock.mockResolvedValue(json(200, { success: true }));
    await verifyTurnstile('test-secret-turnstile', 'tok', undefined);
    expect((fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams).has('remoteip')).toBe(false);
  });

  it('throws BOT_CHECK_FAILED when Cloudflare refuses the token', async () => {
    fetchMock.mockResolvedValue(
      json(200, { success: false, 'error-codes': ['invalid-input-response'] }),
    );
    const err = await rejection(verifyTurnstile('test-secret-turnstile', 'tok', undefined));
    expect(err.code).toBe('BOT_CHECK_FAILED');
    expect(err.status).toBe(403);
  });

  it('throws UPSTREAM_ERROR when siteverify fails or answers oddly, never passing', async () => {
    const responses: (() => Promise<Response>)[] = [
      () => Promise.reject(new TypeError('network down')),
      () => Promise.resolve(json(500, {})),
      () => Promise.resolve(new Response('<html>', { status: 200 })),
      () => Promise.resolve(json(200, { success: 'yes' })),
      () => Promise.resolve(json(200, {})),
    ];
    for (const respond of responses) {
      fetchMock.mockImplementationOnce(respond);
      const err = await rejection(verifyTurnstile('test-secret-turnstile', 'tok', undefined));
      expect(err.code).toBe('UPSTREAM_ERROR');
    }
  });
});
