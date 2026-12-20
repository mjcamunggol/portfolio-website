import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMime,
  encodeWords,
  escapeHtml,
  formatMailbox,
  getAccessToken,
  headerText,
  resetTokenCache,
  sendMail,
  type MailMessage,
} from '../../functions/_lib/gmail.ts';
import type { ApiError } from '../../functions/_lib/http.ts';

const CREDS = {
  clientId: 'test-client-id',
  clientSecret: 'test-secret-client',
  refreshToken: 'test-secret-refresh',
};

const MESSAGE: MailMessage = {
  from: { name: 'Site Owner', email: 'owner@example.com' },
  to: { name: 'Site Owner', email: 'owner@example.com' },
  replyTo: { name: 'Visitor', email: 'visitor@example.com' },
  subject: 'Hello',
  text: 'Plain body',
  html: '<p>HTML body</p>',
};

const fetchMock = vi.fn<typeof fetch>();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const tokenOk = (token = 'access-1') => json(200, { access_token: token, expires_in: 3599 });

/** Decodes an RFC 2047 header value back to text. */
function decodeWords(value: string): string {
  return value
    .split(' ')
    .map((w) => {
      const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=$/.exec(w);
      return m ? Buffer.from(m[1] ?? '', 'base64').toString('utf8') : w;
    })
    .join('');
}

function headersOf(mime: string): string[] {
  return mime.split('\r\n\r\n')[0]?.split('\r\n') ?? [];
}

function header(mime: string, name: string): string | undefined {
  return headersOf(mime)
    .find((h) => h.startsWith(`${name}: `))
    ?.slice(name.length + 2);
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  resetTokenCache();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('T-27 gmail.ts escaping and headers (API-02, CRLF injection)', () => {
  it('escapes HTML', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
  });

  it('removes every control and line separator from header text', () => {
    expect(headerText('a\r\nBcc: evil@example.com')).toBe('a Bcc: evil@example.com');
    expect(headerText('a\u2028b\u2029c\u0085d\u0000e\u007Ff\tg')).toBe('a b c d e f g');
  });

  it('encodes words within 75 characters each and round-trips UTF-8', () => {
    const text = 'Café ñandú ✓ '.repeat(10).trim();
    const encoded = encodeWords(text);
    for (const word of encoded.split(' ')) expect(word.length).toBeLessThanOrEqual(75);
    expect(decodeWords(encoded)).toBe(text);
  });

  it('formats mailboxes and refuses an address that could inject', () => {
    expect(formatMailbox({ name: '', email: 'a@example.com' })).toBe('<a@example.com>');
    const mailbox = formatMailbox({ name: 'Ann "x"', email: 'a@example.com' });
    expect(mailbox.endsWith(' <a@example.com>')).toBe(true);
    expect(decodeWords(mailbox.slice(0, -' <a@example.com>'.length))).toBe('Ann "x"');
    for (const email of ['a@example.com\r\nBcc: b@example.com', 'a@b.com>, c@d.com', 'nope']) {
      expect(() => formatMailbox({ name: 'x', email })).toThrow();
    }
  });

  it('builds a MIME message where visitor text cannot add headers', () => {
    const mime = buildMime(
      {
        ...MESSAGE,
        replyTo: { name: 'Eve\r\nBcc: victim@example.com', email: 'eve@example.com' },
        subject: 'Hi\r\nBcc: victim@example.com\n\nInjected body',
      },
      new Date(Date.UTC(2026, 11, 20)),
    );
    const names = headersOf(mime).map((h) => h.split(':')[0]);
    expect(names).toEqual([
      'MIME-Version',
      'Date',
      'From',
      'To',
      'Reply-To',
      'Subject',
      'Content-Type',
    ]);
    expect(mime).not.toMatch(/^Bcc:/im);
    expect(decodeWords(header(mime, 'Subject') ?? '')).toBe(
      'Hi Bcc: victim@example.com Injected body',
    );
    expect(header(mime, 'Date')).toBe('Sun, 20 Dec 2026 00:00:00 GMT');
    expect(mime.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('carries both bodies, base64 encoded, between the boundaries', () => {
    const mime = buildMime({ ...MESSAGE, text: 'Ñ text', html: '<b>Ñ</b>' });
    const boundary = /boundary="([^"]+)"/.exec(mime)?.[1] ?? '';
    const parts = mime.split(`--${boundary}`);
    expect(parts).toHaveLength(4);
    const body = (part: string) =>
      Buffer.from(part.split('\r\n\r\n')[1]?.replaceAll('\r\n', '') ?? '', 'base64').toString();
    expect(parts[1]).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(body(parts[1] ?? '')).toBe('Ñ text');
    expect(parts[2]).toContain('Content-Type: text/html; charset="UTF-8"');
    expect(body(parts[2] ?? '')).toBe('<b>Ñ</b>');
    expect(parts[3]).toBe('--\r\n');
  });
});

describe('T-27 gmail.ts OAuth and send', () => {
  it('exchanges the refresh token and caches the access token until near expiry', async () => {
    fetchMock.mockResolvedValueOnce(tokenOk('access-1')).mockResolvedValueOnce(tokenOk('access-2'));
    const now = Date.UTC(2026, 11, 20);
    expect(await getAccessToken(CREDS, now)).toBe('access-1');
    expect(await getAccessToken(CREDS, now + 3_000_000)).toBe('access-1');
    expect(await getAccessToken(CREDS, now + 3_540_000)).toBe('access-2');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    const form = init?.body as URLSearchParams;
    expect(Object.fromEntries(form)).toEqual({
      client_id: 'test-client-id',
      client_secret: 'test-secret-client',
      refresh_token: 'test-secret-refresh',
      grant_type: 'refresh_token',
    });
  });

  it('sends the base64url message with the bearer token', async () => {
    fetchMock.mockResolvedValueOnce(tokenOk()).mockResolvedValueOnce(json(200, { id: 'm1' }));
    await sendMail(CREDS, MESSAGE);
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(String(url)).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access-1');
    const { raw } = JSON.parse(String(init?.body)) as { raw: string };
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(raw, 'base64url').toString()).toContain('Reply-To: ');
  });

  it('refreshes once and retries when Gmail rejects a cached token', async () => {
    fetchMock
      .mockResolvedValueOnce(tokenOk('stale'))
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(tokenOk('fresh'))
      .mockResolvedValueOnce(json(200, { id: 'm1' }));
    await sendMail(CREDS, MESSAGE);
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer fresh',
    );
  });

  it('maps OAuth and send failures to UPSTREAM_ERROR', async () => {
    const cases: (() => void)[] = [
      () => fetchMock.mockResolvedValueOnce(json(400, { error: 'invalid_grant' })),
      () => fetchMock.mockResolvedValueOnce(json(200, { nope: true })),
      () => fetchMock.mockRejectedValueOnce(new TypeError('network down')),
      () => fetchMock.mockResolvedValueOnce(tokenOk()).mockResolvedValueOnce(json(500, {})),
      () =>
        fetchMock
          .mockResolvedValueOnce(tokenOk())
          .mockResolvedValueOnce(json(401, {}))
          .mockResolvedValueOnce(tokenOk())
          .mockResolvedValueOnce(json(401, {})),
    ];
    for (const arrange of cases) {
      resetTokenCache();
      fetchMock.mockReset();
      arrange();
      const err = await rejection(sendMail(CREDS, MESSAGE));
      expect(err.code).toBe('UPSTREAM_ERROR');
      expect(err.message).not.toContain('test-secret');
    }
  });
});
