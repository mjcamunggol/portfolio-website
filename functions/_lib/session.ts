/**
 * Studio session (API-03 to API-05, architecture §5.4).
 *
 * Token: `base64url(payload).base64url(HMAC-SHA256(SESSION_SECRET, payload))`,
 * where the MAC covers the base64url payload text and the payload is
 * `{ iat, exp, v }` in seconds since the epoch. Rotating SESSION_SECRET makes
 * every MAC fail, which revokes every session. `v` is the token format
 * version: a token of any other version is refused.
 *
 * Verification never throws on bad input: a malformed, tampered, expired or
 * foreign token is simply "no session". `requireSession` turns that into
 * UNAUTHORIZED for handlers.
 */
import { z } from 'zod';
import { base64urlDecode, base64urlEncode, hmacSha256, timingSafeEqual, utf8 } from './crypto.ts';
import { ApiError } from './http.ts';

export const SESSION_COOKIE = '__Host-studio';
/** 4 hours (SRS API-03 `Max-Age=14400`). */
export const SESSION_TTL_SECONDS = 14_400;
export const SESSION_VERSION = 1;

/** Tolerated clock skew between isolates for `iat`, in seconds. */
const CLOCK_SKEW_SECONDS = 60;
/** Real tokens are ~110 characters; anything far longer is not ours. */
const MAX_TOKEN_LENGTH = 512;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const COOKIE_ATTRIBUTES = 'HttpOnly; Secure; SameSite=Strict; Path=/';

const payloadSchema = z.strictObject({
  iat: z.int().nonnegative(),
  exp: z.int().positive(),
  v: z.literal(SESSION_VERSION),
});

export type SessionPayload = z.output<typeof payloadSchema>;

export interface IssuedSession extends SessionPayload {
  token: string;
  /** ISO 8601 form of `exp`, for the API-03 and API-04 responses. */
  expiresAt: string;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

export function expiresAtIso(session: SessionPayload): string {
  return new Date(session.exp * 1000).toISOString();
}

async function sign(secret: string, body: string): Promise<string> {
  return base64urlEncode(await hmacSha256(secret, body));
}

/** Issues a new session token. `now` is milliseconds since the epoch. */
export async function issueSession(secret: string, now = Date.now()): Promise<IssuedSession> {
  const iat = Math.floor(now / 1000);
  const payload: SessionPayload = { iat, exp: iat + SESSION_TTL_SECONDS, v: SESSION_VERSION };
  const body = base64urlEncode(utf8(JSON.stringify(payload)));
  const token = `${body}.${await sign(secret, body)}`;
  return { ...payload, token, expiresAt: expiresAtIso(payload) };
}

/**
 * Returns the payload of a valid, unexpired token signed with `secret`, or
 * `null`. The MAC is checked (in constant time) before the payload is parsed.
 */
export async function verifySession(
  secret: string,
  token: string,
  now = Date.now(),
): Promise<SessionPayload | null> {
  if (token.length > MAX_TOKEN_LENGTH || !TOKEN_PATTERN.test(token)) return null;
  const [body = '', mac = ''] = token.split('.');

  const given = base64urlDecode(mac);
  if (given === null) return null;
  const expected = await hmacSha256(secret, body);
  if (!timingSafeEqual(given, expected)) return null;

  const bytes = base64urlDecode(body);
  if (bytes === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) return null;

  const { iat, exp } = parsed.data;
  const nowS = Math.floor(now / 1000);
  if (exp <= iat || exp - iat > SESSION_TTL_SECONDS) return null;
  if (iat > nowS + CLOCK_SKEW_SECONDS) return null;
  if (nowS >= exp) return null;
  return parsed.data;
}

/**
 * The `__Host-studio` value from the Cookie header, or `undefined`. A cookie
 * sent twice is treated as absent rather than guessing which one is real.
 */
export function readSessionCookie(request: Request): string | undefined {
  const header = request.headers.get('Cookie');
  if (header === null) return undefined;
  const values: string[] = [];
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) values.push(part.slice(eq + 1).trim());
  }
  if (values.length !== 1) return undefined;
  const [value] = values;
  return value === undefined || value === '' ? undefined : value;
}

/**
 * Verifies the request's session cookie, or throws UNAUTHORIZED. Handlers call
 * this after the origin and size checks (architecture §5.4).
 */
export async function requireSession(
  request: Request,
  secret: string,
  now = Date.now(),
): Promise<SessionPayload> {
  const token = readSessionCookie(request);
  const session = token === undefined ? null : await verifySession(secret, token, now);
  if (session === null) throw new ApiError('UNAUTHORIZED');
  return session;
}

/** `Set-Cookie` value for a freshly issued token (API-03). */
export function sessionCookie(token: string): string {
  // Guards against header injection should a caller ever pass something else.
  if (!TOKEN_PATTERN.test(token)) throw new ApiError('INTERNAL');
  return `${SESSION_COOKIE}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${SESSION_TTL_SECONDS}`;
}

/** `Set-Cookie` value that clears the session (API-05). */
export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`;
}
