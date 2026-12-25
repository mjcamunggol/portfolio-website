import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base64urlEncode, utf8 } from '../../functions/_lib/crypto.ts';
import type { ApiError } from '../../functions/_lib/http.ts';
import {
  clearSessionCookie,
  issueSession,
  readSessionCookie,
  requireSession,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  SESSION_VERSION,
  sessionCookie,
  verifySession,
} from '../../functions/_lib/session.ts';

const SECRET = 'test-secret-session-0123456789abcdef';
const OTHER_SECRET = 'test-secret-session-fedcba9876543210';
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const NOW_S = NOW / 1000;

/** Builds a token by hand, signed like the real one, so tests can craft payloads. */
function forge(payload: unknown, secret = SECRET): string {
  const body = base64urlEncode(utf8(JSON.stringify(payload)));
  const mac = createHmac('sha256', secret).update(body).digest();
  return `${body}.${base64urlEncode(new Uint8Array(mac))}`;
}

function withCookie(cookie: string | undefined): Request {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('Cookie', cookie);
  return new Request('https://mjcamunggol.com/api/studio/session', { headers });
}

function thrown(fn: () => unknown): ApiError {
  try {
    fn();
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a throw');
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a rejection');
}

describe('T-23 session.ts issue and verify (API-03, API-04)', () => {
  it('issues a 4 h token whose payload is { iat, exp, v } and signature is HMAC-SHA256', async () => {
    const session = await issueSession(SECRET, NOW);
    expect(session.iat).toBe(NOW_S);
    expect(session.exp).toBe(NOW_S + SESSION_TTL_SECONDS);
    expect(SESSION_TTL_SECONDS).toBe(14400);
    expect(session.expiresAt).toBe('2026-12-20T16:00:00.000Z');

    const [body, mac] = session.token.split('.');
    expect(JSON.parse(Buffer.from(body ?? '', 'base64url').toString())).toEqual({
      iat: NOW_S,
      exp: NOW_S + SESSION_TTL_SECONDS,
      v: SESSION_VERSION,
    });
    const expected = createHmac('sha256', SECRET)
      .update(body ?? '')
      .digest('base64url');
    expect(mac).toBe(expected);
    expect(session.token).toBe(forge({ iat: NOW_S, exp: NOW_S + 14400, v: SESSION_VERSION }));
  });

  it('verifies its own token until it expires', async () => {
    const { token } = await issueSession(SECRET, NOW);
    expect(await verifySession(SECRET, token, NOW)).toEqual({
      iat: NOW_S,
      exp: NOW_S + SESSION_TTL_SECONDS,
      v: SESSION_VERSION,
    });
    expect(await verifySession(SECRET, token, NOW + 14399_000)).not.toBeNull();
    expect(await verifySession(SECRET, token, NOW + 14400_000)).toBeNull();
    expect(await verifySession(SECRET, token, NOW + 99999_000)).toBeNull();
  });

  it('rejects a token signed with another secret (rotation revokes every session)', async () => {
    const { token } = await issueSession(OTHER_SECRET, NOW);
    expect(await verifySession(SECRET, token, NOW)).toBeNull();
  });

  it('rejects a tampered payload or signature', async () => {
    const { token } = await issueSession(SECRET, NOW);
    const [body, mac] = token.split('.') as [string, string];
    const longer = base64urlEncode(
      utf8(JSON.stringify({ iat: NOW_S, exp: NOW_S + 10 * 14400, v: SESSION_VERSION })),
    );
    expect(await verifySession(SECRET, `${longer}.${mac}`, NOW)).toBeNull();
    const flipped = (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1);
    expect(await verifySession(SECRET, `${body}.${flipped}`, NOW)).toBeNull();
    expect(await verifySession(SECRET, `${body}.`, NOW)).toBeNull();
    expect(await verifySession(SECRET, `${body}.${mac.slice(0, -2)}`, NOW)).toBeNull();
  });

  it('rejects malformed tokens without throwing', async () => {
    for (const token of [
      '',
      '.',
      'abc',
      'a.b.c',
      '***.***',
      `${'a'.repeat(2000)}.${'b'.repeat(43)}`,
    ]) {
      expect(await verifySession(SECRET, token, NOW)).toBeNull();
    }
  });

  it('rejects correctly signed payloads that are not valid sessions', async () => {
    const good = { iat: NOW_S, exp: NOW_S + 14400, v: SESSION_VERSION };
    const bad: unknown[] = [
      'not-an-object',
      null,
      [],
      { ...good, v: SESSION_VERSION + 1 },
      { iat: good.iat, exp: good.exp },
      { ...good, iat: String(good.iat) },
      { ...good, exp: good.exp + 0.5 },
      { ...good, extra: true },
      // Lives longer than the TTL: never issued by us.
      { ...good, exp: good.iat + SESSION_TTL_SECONDS + 1 },
      // Issued in the future (beyond a small clock skew).
      { iat: NOW_S + 3600, exp: NOW_S + 3600 + 14400, v: SESSION_VERSION },
      // exp not after iat.
      { iat: NOW_S, exp: NOW_S, v: SESSION_VERSION },
    ];
    for (const payload of bad) {
      expect(await verifySession(SECRET, forge(payload), NOW)).toBeNull();
    }
    expect(await verifySession(SECRET, `${base64urlEncode(utf8('{bad json'))}.x`, NOW)).toBeNull();
    const notJson = base64urlEncode(utf8('{bad json'));
    const mac = createHmac('sha256', SECRET).update(notJson).digest('base64url');
    expect(await verifySession(SECRET, `${notJson}.${mac}`, NOW)).toBeNull();
  });
});

describe('T-23 session.ts cookies (API-03 to API-05)', () => {
  it('builds the Set-Cookie header from the SRS', () => {
    expect(SESSION_COOKIE).toBe('__Host-studio');
    expect(sessionCookie('tok.en')).toBe(
      '__Host-studio=tok.en; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=14400',
    );
  });

  it('builds a clearing Set-Cookie header (API-05)', () => {
    expect(clearSessionCookie()).toBe(
      '__Host-studio=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
    );
  });

  it('refuses to put anything outside base64url and "." in the cookie', () => {
    expect(thrown(() => sessionCookie('a; Domain=evil.example')).code).toBe('INTERNAL');
    expect(thrown(() => sessionCookie('a\r\nSet-Cookie: x=y')).code).toBe('INTERNAL');
    expect(thrown(() => sessionCookie('')).code).toBe('INTERNAL');
  });

  it('reads the session cookie from the Cookie header', () => {
    expect(readSessionCookie(withCookie(undefined))).toBeUndefined();
    expect(readSessionCookie(withCookie(''))).toBeUndefined();
    expect(readSessionCookie(withCookie('__Host-studio=abc.def'))).toBe('abc.def');
    expect(readSessionCookie(withCookie('theme=dark; __Host-studio=abc.def; x=1'))).toBe('abc.def');
    expect(readSessionCookie(withCookie('theme=dark;__Host-studio=abc.def'))).toBe('abc.def');
    expect(readSessionCookie(withCookie('studio=abc.def'))).toBeUndefined();
    expect(readSessionCookie(withCookie('x__Host-studio=abc.def'))).toBeUndefined();
    expect(readSessionCookie(withCookie('__Host-studio='))).toBeUndefined();
  });

  it('treats a duplicated session cookie as no session', () => {
    expect(
      readSessionCookie(withCookie('__Host-studio=abc.def; __Host-studio=ghi.jkl')),
    ).toBeUndefined();
  });
});

describe('T-23 session.ts requireSession (every /api/studio/* request)', () => {
  it('returns the session for a valid cookie', async () => {
    const { token } = await issueSession(SECRET, NOW);
    const session = await requireSession(withCookie(`__Host-studio=${token}`), SECRET, NOW);
    expect(session.iat).toBe(NOW_S);
  });

  it('throws UNAUTHORIZED with no cookie, a bad token or an expired one', async () => {
    const { token } = await issueSession(SECRET, NOW);
    const cases: [Request, number][] = [
      [withCookie(undefined), NOW],
      [withCookie('__Host-studio=nope'), NOW],
      [withCookie(`__Host-studio=${token}`), NOW + 14400_000],
    ];
    for (const [request, now] of cases) {
      const err = await rejection(requireSession(request, SECRET, now));
      expect(err.code).toBe('UNAUTHORIZED');
      expect(err.status).toBe(401);
    }
  });
});
