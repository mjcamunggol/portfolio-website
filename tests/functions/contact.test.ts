import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOwnerEmail, newReferenceId, onRequest } from '../../functions/api/contact.ts';
import type { RawEnv } from '../../functions/_lib/env.ts';
import { resetTokenCache } from '../../functions/_lib/gmail.ts';
import { MemoryKV } from '../fixtures/kv.ts';

const URL_ = 'https://mjcamunggol.com/api/contact';
const ORIGIN = 'https://mjcamunggol.com';
const NOW = Date.UTC(2026, 11, 20, 4, 30, 0);
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

let kv: MemoryKV;
let turnstileOk: boolean;
let sendStatus: number;
const fetchMock = vi.fn<typeof fetch>();

function env(overrides: RawEnv = {}): RawEnv {
  return {
    RATE_LIMIT: kv,
    RATE_LIMIT_SALT: 'test-secret-salt-0123456789abcdef0123',
    TURNSTILE_SECRET_KEY: 'test-secret-turnstile',
    GMAIL_CLIENT_ID: 'test-client-id',
    GMAIL_CLIENT_SECRET: 'test-secret-client',
    GMAIL_REFRESH_TOKEN: 'test-secret-refresh',
    GMAIL_SENDER_EMAIL: 'owner@example.com',
    GMAIL_SENDER_NAME: 'Site Owner',
    ...overrides,
  };
}

const valid = () => ({
  name: 'Ada Visitor',
  email: 'ada@example.com',
  subject: 'Project inquiry',
  message: 'Hello, I would like to talk about a project.',
  company: '',
  turnstileToken: 'turnstile-token',
});

interface Init {
  origin?: string | null;
  ip?: string;
  rawBody?: string;
  method?: string;
}

function request(
  body: unknown,
  { origin = ORIGIN, ip = '203.0.113.7', rawBody, method = 'POST' }: Init = {},
) {
  const headers = new Headers({ 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' });
  if (origin !== null) headers.set('Origin', origin);
  return new Request(URL_, {
    method,
    headers,
    ...(method === 'GET' ? {} : { body: rawBody ?? JSON.stringify(body) }),
  });
}

async function call(req: Request, e: RawEnv = env()) {
  const res = await onRequest({ request: req, env: e });
  const json = (await res.json()) as {
    ok: boolean;
    data?: { referenceId?: string };
    error?: { code: string; fields?: Record<string, string> };
  };
  return { res, json };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function sentMime(): string {
  const call_ = fetchMock.mock.calls.find(([url]) => String(url) === SEND_URL);
  const { raw } = JSON.parse(String(call_?.[1]?.body)) as { raw: string };
  return Buffer.from(raw, 'base64url').toString('utf8');
}

const sends = () => fetchMock.mock.calls.filter(([url]) => String(url) === SEND_URL).length;

beforeEach(() => {
  kv = new MemoryKV();
  turnstileOk = true;
  sendStatus = 200;
  resetTokenCache();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  fetchMock.mockReset();
  fetchMock.mockImplementation((input) => {
    const url = String(input);
    if (url === SITEVERIFY) return Promise.resolve(json(200, { success: turnstileOk }));
    if (url === TOKEN_URL) {
      return Promise.resolve(json(200, { access_token: 'access', expires_in: 3599 }));
    }
    if (url === SEND_URL) return Promise.resolve(json(sendStatus, { id: 'm1' }));
    return Promise.reject(new Error(`unexpected fetch ${url}`));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('T-27 POST /api/contact (API-02)', () => {
  it('sends one email to the owner with Reply-To the visitor, and returns a reference ID', async () => {
    const { res, json: body } = await call(request(valid()));
    expect(res.status).toBe(200);
    expect(body.data?.referenceId).toMatch(/^MC-20261220-[0-9A-F]{6}$/);
    expect(sends()).toBe(1);

    const mime = sentMime();
    expect(mime).toMatch(/^To: .* <owner@example\.com>\r$/m);
    expect(mime).toMatch(/^Reply-To: .* <ada@example\.com>\r$/m);
    expect(mime).toMatch(/^From: .* <owner@example\.com>\r$/m);
    expect(mime).not.toMatch(/^(Cc|Bcc):/im);
  });

  it('sends to GMAIL_RECIPIENT_EMAIL when set, and never to the visitor (ADR-06)', async () => {
    await call(request(valid()), env({ GMAIL_RECIPIENT_EMAIL: 'inbox@example.com' }));
    expect(sentMime()).toMatch(/^To: .* <inbox@example\.com>\r$/m);
    expect(sends()).toBe(1);
  });

  it('passes the token and the visitor IP to Turnstile', async () => {
    await call(request(valid()));
    const form = fetchMock.mock.calls.find(([u]) => String(u) === SITEVERIFY)?.[1]
      ?.body as URLSearchParams;
    expect(form.get('response')).toBe('turnstile-token');
    expect(form.get('remoteip')).toBe('203.0.113.7');
  });

  it('refuses a filled honeypot with BOT_CHECK_FAILED, before Turnstile or Gmail', async () => {
    const { res, json: body } = await call(request({ ...valid(), company: 'Acme' }));
    expect(res.status).toBe(403);
    expect(body.error?.code).toBe('BOT_CHECK_FAILED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a token Turnstile rejects with BOT_CHECK_FAILED, without sending', async () => {
    turnstileOk = false;
    const { res, json: body } = await call(request(valid()));
    expect(res.status).toBe(403);
    expect(body.error?.code).toBe('BOT_CHECK_FAILED');
    expect(sends()).toBe(0);
    expect(kv.store.size).toBe(0);
  });

  it('validates every field with paths', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: '' }, 'name'],
      [{ name: 'x'.repeat(101) }, 'name'],
      [{ email: 'not-an-email' }, 'email'],
      [{ email: `${'a'.repeat(250)}@b.co` }, 'email'],
      [{ subject: '' }, 'subject'],
      [{ subject: 'x'.repeat(151) }, 'subject'],
      [{ message: 'too short' }, 'message'],
      [{ message: 'x'.repeat(5001) }, 'message'],
      [{ turnstileToken: '' }, 'turnstileToken'],
      [{ extra: 1 }, '$'],
    ];
    for (const [patch, field] of cases) {
      const { res, json: body } = await call(request({ ...valid(), ...patch }));
      expect(res.status, field).toBe(422);
      expect(Object.keys(body.error?.fields ?? {})).toContain(field);
    }
    expect((await call(request(null, { rawBody: '{nope' }))).res.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses CR or LF in the name, email and subject (CRLF injection)', async () => {
    for (const patch of [
      { name: 'Eve\r\nBcc: victim@example.com' },
      { subject: 'Hi\nBcc: victim@example.com' },
      { email: 'eve@example.com\r\nBcc: victim@example.com' },
      { name: 'Eve\u2028Bcc: victim@example.com' },
    ]) {
      const { res } = await call(request({ ...valid(), ...patch }));
      expect(res.status).toBe(422);
    }
    expect(sends()).toBe(0);
  });

  it('keeps line breaks and HTML in the message as text, escaped in the HTML part', async () => {
    await call(request({ ...valid(), message: 'Line one\n<script>alert(1)</script>\nLine three' }));
    const mime = sentMime();
    const boundary = /boundary="([^"]+)"/.exec(mime)?.[1] ?? '';
    const decode = (i: number) =>
      Buffer.from(
        mime.split(`--${boundary}`)[i]?.split('\r\n\r\n')[1]?.replaceAll('\r\n', '') ?? '',
        'base64',
      ).toString('utf8');
    expect(decode(1)).toContain('Line one\n<script>alert(1)</script>\nLine three');
    expect(decode(2)).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(decode(2)).not.toContain('<script>');
  });

  it('allows 3 per hour per IP, then RATE_LIMITED', async () => {
    for (let i = 0; i < 3; i++) expect((await call(request(valid()))).res.status).toBe(200);
    const limited = await call(request(valid()));
    expect(limited.res.status).toBe(429);
    expect(limited.res.headers.get('Retry-After')).not.toBeNull();
    expect(sends()).toBe(3);
    expect((await call(request(valid(), { ip: '198.51.100.2' }))).res.status).toBe(200);
  });

  it('fails open when KV is down, relying on Turnstile (FM-04)', async () => {
    kv.failGet = true;
    kv.failPut = true;
    expect((await call(request(valid()))).res.status).toBe(200);
    expect(sends()).toBe(1);
  });

  it('maps Gmail and Turnstile outages to UPSTREAM_ERROR (502)', async () => {
    sendStatus = 500;
    expect((await call(request(valid()))).json.error?.code).toBe('UPSTREAM_ERROR');
    sendStatus = 200;
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('network down')));
    const { res, json: body } = await call(request(valid()));
    expect(res.status).toBe(502);
    expect(body.error?.code).toBe('UPSTREAM_ERROR');
  });

  it('refuses a missing or foreign Origin, and a body over 16 KB', async () => {
    for (const origin of [null, 'https://evil.example']) {
      expect((await call(request(valid(), { origin }))).res.status).toBe(403);
    }
    expect((await call(request(null, { rawBody: 'x'.repeat(16 * 1024 + 1) }))).res.status).toBe(
      413,
    );
  });

  it('returns MISCONFIGURED (503) when a required secret or binding is missing', async () => {
    for (const missing of [
      'TURNSTILE_SECRET_KEY',
      'GMAIL_CLIENT_ID',
      'GMAIL_CLIENT_SECRET',
      'GMAIL_REFRESH_TOKEN',
      'RATE_LIMIT',
      'RATE_LIMIT_SALT',
    ]) {
      const { res } = await call(request(valid()), env({ [missing]: undefined }));
      expect(res.status, missing).toBe(503);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns METHOD_NOT_ALLOWED with Allow: POST', async () => {
    const res = await onRequest({ request: request(null, { method: 'GET' }), env: env() });
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST');
  });

  it('logs only the allowed fields, never visitor data', async () => {
    const log = vi.mocked(console.log);
    await call(request(valid()));
    const line = String(log.mock.calls[0]?.[0]);
    expect(Object.keys(JSON.parse(line) as object).sort()).toEqual([
      'ms',
      'reqId',
      'route',
      'status',
    ]);
    for (const secret of ['Ada Visitor', 'ada@example.com', 'Project inquiry', '203.0.113.7']) {
      expect(line).not.toContain(secret);
    }
  });
});

describe('T-27 contact helpers', () => {
  it('formats reference IDs as MC-YYYYMMDD-XXXXXX', () => {
    expect(newReferenceId(new Date(NOW))).toMatch(/^MC-20261220-[0-9A-F]{6}$/);
  });

  it('escapes every visitor value in the HTML, including the reply link', () => {
    const mail = buildOwnerEmail(
      {
        referenceId: 'MC-20261220-ABCDEF',
        name: '<b>Eve</b>',
        email: 'eve@example.com',
        subject: '"><img src=x onerror=alert(1)>',
        message: '<script>x</script>',
        submittedAt: new Date(NOW),
      },
      {
        GMAIL_SENDER_EMAIL: 'owner@example.com',
        GMAIL_SENDER_NAME: 'Owner',
        GMAIL_RECIPIENT_EMAIL: 'owner@example.com',
      },
    );
    expect(mail.html).not.toContain('<b>Eve</b>');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(mail.subject).toBe(
      '[Portfolio Inquiry] "><img src=x onerror=alert(1)> — <b>Eve</b> [MC-20261220-ABCDEF]',
    );
    expect(mail.text).toContain('Received: ');
  });
});
