import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ApiError,
  ERROR_STATUS,
  assertMethod,
  fail,
  handle,
  ok,
  parseWith,
  readJson,
  readText,
  redirect,
  type ErrorCode,
  type ErrorEnvelope,
} from '../../functions/_lib/http.ts';

const REQ_ID = 'test-req-id';

function expectCommonHeaders(res: Response, reqId = REQ_ID): void {
  expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('X-Request-Id')).toBe(reqId);
}

function post(body: BodyInit | null, headers: HeadersInit = {}): Request {
  return new Request('https://example.test/api/x', { method: 'POST', body, headers });
}

/** A body stream with no Content-Length, as a chunked upload would arrive. */
function streamed(text: string): Request {
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 4) controller.enqueue(bytes.slice(i, i + 4));
      controller.close();
    },
  });
  return new Request('https://example.test/api/x', {
    method: 'POST',
    body: stream,
    duplex: 'half',
  } as RequestInit);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T-20 SRS §4.1 envelope', () => {
  it('wraps data in { ok: true, data } with the common headers', async () => {
    const res = ok(REQ_ID, { reply: 'hi' });
    expect(res.status).toBe(200);
    expectCommonHeaders(res);
    expect(await res.json()).toEqual({ ok: true, data: { reply: 'hi' } });
  });

  it('keeps extra headers but never lets them override the §4.1 headers', () => {
    const res = ok(REQ_ID, {}, { headers: { 'Set-Cookie': 'a=b', 'Cache-Control': 'public' } });
    expect(res.headers.get('Set-Cookie')).toBe('a=b');
    expectCommonHeaders(res);
  });

  it.each(Object.entries(ERROR_STATUS) as [ErrorCode, number][])(
    '%s maps to HTTP %i with a safe message',
    async (code, status) => {
      const res = fail(REQ_ID, new ApiError(code));
      expect(res.status).toBe(status);
      expectCommonHeaders(res);
      const body = (await res.json()) as ErrorEnvelope;
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe(code);
      expect(body.error.message.length).toBeGreaterThan(0);
      expect(body.error).not.toHaveProperty('retryAfter');
      expect(body.error).not.toHaveProperty('fields');
    },
  );

  it('RATE_LIMITED sets Retry-After and retryAfter (whole seconds)', async () => {
    const res = fail(REQ_ID, new ApiError('RATE_LIMITED', { retryAfter: 119.2 }));
    expect(res.headers.get('Retry-After')).toBe('120');
    expect(((await res.json()) as ErrorEnvelope).error.retryAfter).toBe(120);
  });

  it('VALIDATION_FAILED carries fields', async () => {
    const res = fail(
      REQ_ID,
      new ApiError('VALIDATION_FAILED', { fields: { email: 'Invalid email' } }),
    );
    expect(((await res.json()) as ErrorEnvelope).error.fields).toEqual({ email: 'Invalid email' });
  });
});

describe('T-20 method guard', () => {
  it('passes a listed method, case-insensitively', () => {
    expect(() =>
      assertMethod(new Request('https://example.test', { method: 'post' }), ['POST']),
    ).not.toThrow();
  });

  it('throws METHOD_NOT_ALLOWED with the Allow header', async () => {
    let caught: unknown;
    try {
      assertMethod(new Request('https://example.test', { method: 'PUT' }), ['GET', 'POST']);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    const res = fail(REQ_ID, caught as ApiError);
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, POST');
  });
});

describe('T-20 body size limit and parsing', () => {
  it('reads a body within the limit', async () => {
    expect(await readText(post('hello'), 5)).toBe('hello');
  });

  it('rejects by Content-Length before reading', async () => {
    await expect(readText(post('x'.repeat(10)), 5)).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('rejects a streamed body without Content-Length once it passes the limit', async () => {
    await expect(readText(streamed('x'.repeat(20)), 10)).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('counts bytes, not characters', async () => {
    await expect(readText(streamed('ññññ'), 6)).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
    expect(await readText(streamed('ññññ'), 8)).toBe('ññññ');
  });

  it('returns an empty string for no body', async () => {
    expect(await readText(post(null), 5)).toBe('');
  });

  it('malformed JSON is VALIDATION_FAILED', async () => {
    await expect(readJson(post('{nope'), 100)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('parseWith returns data or VALIDATION_FAILED with field paths', () => {
    const schema = z.object({ email: z.email(), items: z.array(z.object({ n: z.number() })) });
    expect(parseWith(schema, { email: 'a@b.co', items: [] })).toEqual({
      email: 'a@b.co',
      items: [],
    });

    let caught: unknown;
    try {
      parseWith(schema, { email: 'nope', items: [{ n: 'x' }] });
    } catch (err) {
      caught = err;
    }
    expect(caught).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(Object.keys((caught as ApiError).fields ?? {}).sort()).toEqual(['email', 'items.0.n']);
  });

  it('reports root-level failures under $', () => {
    expect(() => parseWith(z.object({}), 'str')).toThrow(ApiError);
    try {
      parseWith(z.object({}), 'str');
    } catch (err) {
      expect((err as ApiError).fields).toHaveProperty('$');
    }
  });
});

describe('T-20 handle wrapper', () => {
  it('passes a request ID, and logs only reqId, route, status and ms', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fn = handle('test', ({ reqId }) => ok(reqId, { done: true }));
    const res = await fn({ request: post('secret body') });

    const reqId = res.headers.get('X-Request-Id');
    expect(reqId).toMatch(/^[0-9a-f-]{36}$/);
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(log.mock.calls[0]![0])) as Record<string, unknown>;
    expect(Object.keys(line).sort()).toEqual(['ms', 'reqId', 'route', 'status']);
    expect(line).toMatchObject({ reqId, route: 'test', status: 200 });
  });

  it('turns a thrown ApiError into its envelope and logs the code', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fn = handle('test', () => {
      throw new ApiError('CONFLICT');
    });
    const res = await fn({ request: post(null) });
    expect(res.status).toBe(409);
    expectCommonHeaders(res, res.headers.get('X-Request-Id') ?? '');
    expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('hides unexpected errors behind INTERNAL', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fn = handle('test', () => {
      throw new Error('db password is hunter2');
    });
    const res = await fn({ request: post(null) });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('hunter2');
    expect((JSON.parse(text) as ErrorEnvelope).error.code).toBe('INTERNAL');
  });

  it('gives each request its own ID', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fn = handle('test', ({ reqId }) => ok(reqId, {}));
    const a = await fn({ request: post(null) });
    const b = await fn({ request: post(null) });
    expect(a.headers.get('X-Request-Id')).not.toBe(b.headers.get('X-Request-Id'));
  });
});

describe('T-28 redirect helper (API-09)', () => {
  it('builds an empty redirect with Location, no-store and the request ID', async () => {
    const res = redirect('req-1', '/projects', { status: 301 });
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('/projects');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Request-Id')).toBe('req-1');
    expect(await res.text()).toBe('');
  });

  it('takes a cache policy', () => {
    const res = redirect('r', '/a', { status: 302, cacheControl: 'public, max-age=60' });
    expect(res.status).toBe(302);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
  });

  it.each(['https://evil.example/', '//evil.example', 'projects'])(
    'refuses %s, which is not a same-site path',
    (location) => {
      expect(() => redirect('r', location, { status: 301 })).toThrow(ApiError);
    },
  );
});
