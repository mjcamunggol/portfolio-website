import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest, withKeyOrder } from '../../functions/api/studio/content.ts';
import type { RawEnv } from '../../functions/_lib/env.ts';
import { issueSession } from '../../functions/_lib/session.ts';
import { validPortfolio } from '../fixtures/portfolio.ts';
import { MemoryKV } from '../fixtures/kv.ts';

const URL_ = 'https://mjcamunggol.com/api/studio/content';
const ORIGIN = 'https://mjcamunggol.com';
const SESSION_SECRET = 'test-secret-session-0123456789abcdef';
const NOW = Date.UTC(2026, 11, 21, 3, 0, 0);
const SHA = 'a'.repeat(40);
const NEW_SHA = 'b'.repeat(40);
const COMMIT_SHA = 'c'.repeat(40);
const GITHUB_CONTENTS =
  'https://api.github.com/repos/mjcamunggol/portfolio-website/contents/src/content/portfolio.json';

let kv: MemoryKV;
let cookie: string;
const fetchMock = vi.fn<typeof fetch>();

function env(overrides: RawEnv = {}): RawEnv {
  return {
    RATE_LIMIT: kv,
    RATE_LIMIT_SALT: 'test-secret-salt-0123456789abcdef0123',
    SESSION_SECRET,
    GITHUB_TOKEN: 'test-secret-github-token',
    ...overrides,
  };
}

interface Init {
  method?: string;
  body?: unknown;
  rawBody?: string;
  origin?: string | null;
  cookie?: string | null;
}

function request({ method = 'GET', body, rawBody, origin = ORIGIN, cookie: c }: Init = {}) {
  const headers = new Headers();
  if (origin !== null) headers.set('Origin', origin);
  const sessionCookie = c === undefined ? cookie : c;
  if (sessionCookie !== null) headers.set('Cookie', sessionCookie);
  const text = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  if (text !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(URL_, { method, headers, ...(text === undefined ? {} : { body: text }) });
}

const save = (body: unknown, init: Init = {}) => request({ ...init, method: 'PUT', body });

async function call(req: Request, e: RawEnv = env()) {
  const res = await onRequest({ request: req, env: e });
  const json = (await res.json()) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string; message: string; fields?: Record<string, string> };
  };
  return { res, json };
}

function github(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fileResponse(text: string): Response {
  return github(200, {
    type: 'file',
    encoding: 'base64',
    content: Buffer.from(text, 'utf8').toString('base64'),
    sha: SHA,
  });
}

const commitResponse = () =>
  github(200, {
    content: { sha: NEW_SHA },
    commit: { sha: COMMIT_SHA, html_url: `https://github.com/x/y/commit/${COMMIT_SHA}` },
  });

beforeEach(async () => {
  kv = new MemoryKV();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  cookie = `__Host-studio=${(await issueSession(SESSION_SECRET, NOW)).token}`;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('T-25 GET /api/studio/content (API-06)', () => {
  it('returns the latest committed content, its sha, path and branch', async () => {
    const content = validPortfolio();
    fetchMock.mockResolvedValue(fileResponse(JSON.stringify(content, null, 2)));
    const { res, json } = await call(request({ origin: null }));
    expect(res.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      data: { content, sha: SHA, path: 'src/content/portfolio.json', branch: 'main' },
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${GITHUB_CONTENTS}?ref=main`);
  });

  it('uses GITHUB_REPO, GITHUB_BRANCH and CONTENT_PATH when set', async () => {
    fetchMock.mockResolvedValue(fileResponse('{}'));
    const { json } = await call(
      request(),
      env({ GITHUB_REPO: 'o/r', GITHUB_BRANCH: 'dev', CONTENT_PATH: 'data/p.json' }),
    );
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.github.com/repos/o/r/contents/data/p.json?ref=dev',
    );
    expect(json.data).toMatchObject({ path: 'data/p.json', branch: 'dev' });
  });

  it('returns UNAUTHORIZED without a valid session, before calling GitHub', async () => {
    for (const c of [null, '__Host-studio=nope']) {
      const { res, json } = await call(request({ cookie: c }));
      expect(res.status).toBe(401);
      expect(json.error?.code).toBe('UNAUTHORIZED');
    }
    vi.setSystemTime(NOW + 14_400_000);
    expect((await call(request())).res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a committed file that is not JSON to UPSTREAM_ERROR', async () => {
    fetchMock.mockResolvedValue(fileResponse('{ not json'));
    const { res, json } = await call(request());
    expect(res.status).toBe(502);
    expect(json.error?.code).toBe('UPSTREAM_ERROR');
  });

  it('passes GitHub failures through as UPSTREAM_ERROR', async () => {
    fetchMock.mockResolvedValue(github(401, { message: 'Bad credentials' }));
    const { res, json } = await call(request());
    expect(res.status).toBe(502);
    expect(json.error?.message).toBe('GitHub token rejected.');
  });

  it('returns MISCONFIGURED without GITHUB_TOKEN or SESSION_SECRET', async () => {
    for (const missing of ['GITHUB_TOKEN', 'SESSION_SECRET', 'RATE_LIMIT']) {
      const { res } = await call(request(), env({ [missing]: undefined }));
      expect(res.status).toBe(503);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('T-25 PUT /api/studio/content (API-07)', () => {
  it('validates, stamps lastUpdated, pretty-prints and commits with the sha', async () => {
    fetchMock.mockResolvedValue(commitResponse());
    const content = { ...validPortfolio(), lastUpdated: '2020-01-01' };

    const { res, json } = await call(save({ content, sha: SHA, message: 'fix typo' }));
    expect(res.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      data: {
        commitSha: COMMIT_SHA,
        newSha: NEW_SHA,
        commitUrl: `https://github.com/x/y/commit/${COMMIT_SHA}`,
      },
    });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(GITHUB_CONTENTS);
    expect(init?.method).toBe('PUT');
    const sent = JSON.parse(String(init?.body)) as {
      message: string;
      content: string;
      sha: string;
      branch: string;
    };
    expect(sent.message).toBe('content(studio): fix typo');
    expect(sent.sha).toBe(SHA);
    expect(sent.branch).toBe('main');
    const committed = Buffer.from(sent.content, 'base64').toString('utf8');
    expect(committed).toBe(
      `${JSON.stringify({ ...content, lastUpdated: '2026-12-21' }, null, 2)}\n`,
    );
  });

  it('uses the default commit message when none (or a blank one) is given', async () => {
    for (const message of [undefined, '   ']) {
      fetchMock.mockResolvedValueOnce(commitResponse());
      const body =
        message === undefined
          ? { content: validPortfolio(), sha: SHA }
          : {
              content: validPortfolio(),
              sha: SHA,
              message,
            };
      expect((await call(save(body))).res.status).toBe(200);
      const sent = JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)) as { message: string };
      expect(sent.message).toBe('content(studio): update portfolio content');
    }
  });

  it('returns VALIDATION_FAILED with field paths for invalid content, without committing', async () => {
    const content = validPortfolio();
    const second = { ...content.projects[0]!, id: 'other' };
    content.projects.push(second);
    const { res, json } = await call(save({ content, sha: SHA }));
    expect(res.status).toBe(422);
    expect(json.error?.code).toBe('VALIDATION_FAILED');
    expect(
      Object.keys(json.error?.fields ?? {}).some((k) => k.startsWith('content.projects')),
    ).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a bad sha, a long or multi-line message, unknown fields and bad JSON', async () => {
    const bodies: unknown[] = [
      { content: validPortfolio() },
      { content: validPortfolio(), sha: 'not-a-sha' },
      { content: validPortfolio(), sha: SHA, message: 'x'.repeat(73) },
      { content: validPortfolio(), sha: SHA, message: 'line\nSigned-off-by: someone' },
      { content: validPortfolio(), sha: SHA, extra: 1 },
    ];
    for (const body of bodies) {
      const { res } = await call(save(body));
      expect(res.status).toBe(422);
    }
    expect((await call(request({ method: 'PUT', rawBody: '{nope' }))).res.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a stale sha to CONFLICT (409)', async () => {
    fetchMock.mockResolvedValue(github(409, { message: 'is at b but expected a' }));
    const { res, json } = await call(save({ content: validPortfolio(), sha: SHA }));
    expect(res.status).toBe(409);
    expect(json.error?.code).toBe('CONFLICT');
  });

  it('needs a session and an allowlisted Origin', async () => {
    const body = { content: validPortfolio(), sha: SHA };
    expect((await call(save(body, { cookie: null }))).json.error?.code).toBe('UNAUTHORIZED');
    expect((await call(save(body, { origin: null }))).json.error?.code).toBe('FORBIDDEN_ORIGIN');
    expect((await call(save(body, { origin: 'https://evil.example' }))).res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a body over 512 KB', async () => {
    const { res } = await call(request({ method: 'PUT', rawBody: 'x'.repeat(512 * 1024 + 1) }));
    expect(res.status).toBe(413);
  });

  it('allows 30 saves per hour per session, then RATE_LIMITED; fails closed when KV is down', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(commitResponse()));
    const body = { content: validPortfolio(), sha: SHA };
    for (let i = 0; i < 30; i++) expect((await call(save(body))).res.status).toBe(200);
    const limited = await call(save(body));
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get('Retry-After')).not.toBeNull();

    // A new session gets its own budget.
    vi.setSystemTime(NOW + 5_000);
    const fresh = `__Host-studio=${(await issueSession(SESSION_SECRET, NOW + 5_000)).token}`;
    expect((await call(save(body, { cookie: fresh }))).res.status).toBe(200);

    kv.failGet = true;
    expect((await call(save(body, { cookie: fresh }))).res.status).toBe(429);
  });
});

describe('T-25 /api/studio/content other methods', () => {
  it('returns METHOD_NOT_ALLOWED with Allow', async () => {
    for (const method of ['POST', 'DELETE', 'PATCH']) {
      const res = await onRequest({ request: request({ method }), env: env() });
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET, PUT');
    }
  });
});

describe('T-25 withKeyOrder', () => {
  it('keeps parsed values in the submitted key order, recursing into arrays', () => {
    const raw = { b: ' x ', a: [{ d: 1, c: 2 }], z: 'dropped' };
    const parsed = { a: [{ c: 2, d: 1 }], b: 'x', extra: true };
    const out = withKeyOrder(parsed, raw);
    expect(JSON.stringify(out)).toBe('{"b":"x","a":[{"d":1,"c":2}],"extra":true}');
  });

  it('commits trimmed strings from the schema, in the submitted order', async () => {
    fetchMock.mockResolvedValue(commitResponse());
    const content = validPortfolio();
    content.profile.title = '  Engineer  ';
    expect((await call(save({ content, sha: SHA }))).res.status).toBe(200);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { content: string };
    const committed = Buffer.from(sent.content, 'base64').toString('utf8');
    expect(committed).toContain('"title": "Engineer"');
  });
});
