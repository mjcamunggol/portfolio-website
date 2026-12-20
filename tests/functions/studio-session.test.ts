import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../functions/api/studio/session.ts';
import type { RawEnv } from '../../functions/_lib/env.ts';
import { issueSession } from '../../functions/_lib/session.ts';
import { MemoryKV } from '../fixtures/kv.ts';

const URL_ = 'https://mjcamunggol.com/api/studio/session';
const ORIGIN = 'https://mjcamunggol.com';
const CODE = 'test-passcode-studio';
const SESSION_SECRET = 'test-secret-session-0123456789abcdef';
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

let kv: MemoryKV;

function env(overrides: RawEnv = {}): RawEnv {
  return {
    RATE_LIMIT: kv,
    RATE_LIMIT_SALT: 'test-secret-salt-0123456789abcdef0123',
    SESSION_SECRET,
    STUDIO_ACCESS_CODE: CODE,
    ...overrides,
  };
}

interface Init {
  method?: string;
  body?: string;
  origin?: string | null;
  cookie?: string;
  ip?: string;
}

function request({
  method = 'POST',
  body,
  origin = ORIGIN,
  cookie,
  ip = '203.0.113.7',
}: Init = {}) {
  const headers = new Headers({ 'CF-Connecting-IP': ip });
  if (origin !== null) headers.set('Origin', origin);
  if (cookie !== undefined) headers.set('Cookie', cookie);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(URL_, { method, headers, ...(body === undefined ? {} : { body }) });
}

const login = (code: string, init: Init = {}) =>
  request({ ...init, method: 'POST', body: JSON.stringify({ code }) });

async function call(req: Request, e: RawEnv = env()) {
  const res = await onRequest({ request: req, env: e });
  const json = (await res.json()) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; retryAfter?: number };
  };
  return { res, json };
}

beforeEach(() => {
  kv = new MemoryKV();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('T-24 POST /api/studio/session (API-03)', () => {
  it('sets the session cookie and returns expiresAt for the right code', async () => {
    const { res, json } = await call(login(CODE));
    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, data: { expiresAt: '2026-12-20T16:00:00.000Z' } });
    const { token } = await issueSession(SESSION_SECRET, NOW);
    expect(res.headers.get('Set-Cookie')).toBe(
      `__Host-studio=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=14400`,
    );
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns INVALID_CREDENTIALS for a wrong code and counts the failure', async () => {
    const { res, json } = await call(login('wrong'));
    expect(res.status).toBe(401);
    expect(json.error?.code).toBe('INVALID_CREDENTIALS');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect([...kv.store.values()]).toEqual(['1']);
  });

  it('does not count a successful login', async () => {
    await call(login(CODE));
    expect(kv.store.size).toBe(0);
  });

  it('refuses with RATE_LIMITED after 5 failures in 15 min from one IP, even with the right code', async () => {
    for (let i = 0; i < 5; i++) expect((await call(login('wrong'))).res.status).toBe(401);
    const { res, json } = await call(login(CODE));
    expect(res.status).toBe(429);
    expect(json.error?.code).toBe('RATE_LIMITED');
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Another IP is unaffected.
    expect((await call(login(CODE, { ip: '198.51.100.2' }))).res.status).toBe(200);

    // The next 15-minute window starts fresh.
    vi.setSystemTime(NOW + 900_000);
    expect((await call(login(CODE))).res.status).toBe(200);
  });

  it('fails closed when KV is down', async () => {
    kv.failGet = true;
    const { res, json } = await call(login(CODE));
    expect(res.status).toBe(429);
    expect(json.error?.code).toBe('RATE_LIMITED');
  });

  it('refuses a missing or foreign Origin', async () => {
    for (const origin of [null, 'https://evil.example']) {
      const { res, json } = await call(login(CODE, { origin }));
      expect(res.status).toBe(403);
      expect(json.error?.code).toBe('FORBIDDEN_ORIGIN');
    }
  });

  it('refuses a body over 1 KB', async () => {
    const { res, json } = await call(login('x'.repeat(1100)));
    expect(res.status).toBe(413);
    expect(json.error?.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns VALIDATION_FAILED for a malformed body, without counting it', async () => {
    for (const body of ['not json', '{}', '{"code":""}', '{"code":1}', '{"code":"a","x":1}']) {
      const { res, json } = await call(request({ body }));
      expect(res.status).toBe(422);
      expect(json.error?.code).toBe('VALIDATION_FAILED');
    }
    expect(kv.store.size).toBe(0);
  });

  it('returns MISCONFIGURED (503) when a secret or binding is missing, never opening', async () => {
    for (const missing of [
      'STUDIO_ACCESS_CODE',
      'SESSION_SECRET',
      'RATE_LIMIT',
      'RATE_LIMIT_SALT',
    ]) {
      const { res, json } = await call(login(CODE), env({ [missing]: undefined }));
      expect(res.status).toBe(503);
      expect(json.error?.code).toBe('MISCONFIGURED');
      expect(res.headers.get('Set-Cookie')).toBeNull();
    }
    const blank = await call(login(''), env({ STUDIO_ACCESS_CODE: '  ' }));
    expect(blank.res.status).toBe(503);
  });

  it('logs only the allowed fields, never the code', async () => {
    const log = vi.mocked(console.log);
    await call(login('wrong-secret-guess'));
    const lines = log.mock.calls.map((args) => String(args[0]));
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(Object.keys(line).sort()).toEqual(['code', 'ms', 'reqId', 'route', 'status']);
    expect(lines[0]).not.toContain('wrong-secret-guess');
    expect(lines[0]).not.toContain('203.0.113.7');
  });
});

describe('T-24 GET /api/studio/session (API-04)', () => {
  it('returns authenticated and expiresAt for a valid cookie', async () => {
    const { token } = await issueSession(SESSION_SECRET, NOW);
    vi.setSystemTime(NOW + 60_000);
    const { res, json } = await call(
      request({ method: 'GET', origin: null, cookie: `__Host-studio=${token}` }),
    );
    expect(res.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      data: { authenticated: true, expiresAt: '2026-12-20T16:00:00.000Z' },
    });
  });

  it('returns UNAUTHORIZED with no cookie, a tampered one, or an expired one', async () => {
    const { token } = await issueSession(SESSION_SECRET, NOW);
    const foreign = (await issueSession('test-secret-other-0123456789abcdefgh', NOW)).token;
    const cases: [string | undefined, number][] = [
      [undefined, NOW],
      [`__Host-studio=${token}x`, NOW],
      [`__Host-studio=${foreign}`, NOW],
      [`__Host-studio=${token}`, NOW + 14_400_000],
    ];
    for (const [cookie, now] of cases) {
      vi.setSystemTime(now);
      const { res, json } = await call(
        request({ method: 'GET', origin: null, ...(cookie === undefined ? {} : { cookie }) }),
      );
      expect(res.status).toBe(401);
      expect(json.error?.code).toBe('UNAUTHORIZED');
    }
  });

  it('returns MISCONFIGURED without SESSION_SECRET', async () => {
    const { res } = await call(request({ method: 'GET' }), env({ SESSION_SECRET: undefined }));
    expect(res.status).toBe(503);
  });
});

describe('T-24 DELETE /api/studio/session (API-05)', () => {
  it('clears the cookie and returns {}', async () => {
    const { token } = await issueSession(SESSION_SECRET, NOW);
    const { res, json } = await call(
      request({ method: 'DELETE', cookie: `__Host-studio=${token}` }),
    );
    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, data: {} });
    expect(res.headers.get('Set-Cookie')).toBe(
      '__Host-studio=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
    );
  });

  it('needs a valid session', async () => {
    const { res, json } = await call(request({ method: 'DELETE' }));
    expect(res.status).toBe(401);
    expect(json.error?.code).toBe('UNAUTHORIZED');
  });

  it('needs an allowlisted Origin', async () => {
    const { token } = await issueSession(SESSION_SECRET, NOW);
    const { res, json } = await call(
      request({
        method: 'DELETE',
        origin: 'https://evil.example',
        cookie: `__Host-studio=${token}`,
      }),
    );
    expect(res.status).toBe(403);
    expect(json.error?.code).toBe('FORBIDDEN_ORIGIN');
  });
});

describe('T-24 /api/studio/session other methods', () => {
  it('returns METHOD_NOT_ALLOWED with Allow', async () => {
    for (const method of ['PUT', 'PATCH', 'HEAD']) {
      const res = await onRequest({ request: request({ method }), env: env() });
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET, POST, DELETE');
    }
  });
});
