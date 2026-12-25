/**
 * Gmail API client for the contact form (API-02), ported from v1: OAuth
 * refresh-token exchange, a multipart/alternative MIME build, and
 * `users.messages.send`.
 *
 * Header injection (CRLF) is closed twice: every header value goes through
 * `headerText`, which removes all control and line-separator characters, and
 * display names and the subject are always RFC 2047 encoded-words, so no
 * visitor byte reaches a header raw. Addresses must already be valid; one
 * that is not is refused rather than cleaned.
 *
 * Failures are UPSTREAM_ERROR with a fixed message; nothing from Google is
 * logged or returned (AGENTS.md logging rule).
 */
import { z } from 'zod';
import { base64urlEncode, utf8 } from './crypto.ts';
import { ApiError } from './http.ts';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const TIMEOUT_MS = 10_000;
/** Refresh a minute before Google says the token expires. */
const EXPIRY_MARGIN_MS = 60_000;
/** Bytes of UTF-8 per encoded-word, which keeps each word within 75 characters (RFC 2047). */
const ENCODED_WORD_BYTES = 45;

export interface GmailCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface Mailbox {
  name: string;
  email: string;
}

export interface MailMessage {
  from: Mailbox;
  to: Mailbox;
  replyTo?: Mailbox;
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** A single-line header value: controls, DEL and Unicode line separators become spaces. */
export function headerText(value: string): string {
  return (
    value
      // Matching control characters is the point: this is the CRLF injection guard.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** RFC 2047 `=?UTF-8?B?…?=` words, split on code points so none exceeds 75 characters. */
export function encodeWords(value: string): string {
  const clean = headerText(value);
  const words: string[] = [];
  let chunk = '';
  for (const char of clean) {
    if (utf8(chunk + char).byteLength > ENCODED_WORD_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk !== '') words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${base64(utf8(w))}?=`).join(' ');
}

const ADDRESS = /^[^\s<>()"',;:\\[\]@]+@[A-Za-z0-9.-]+$/;

export function formatMailbox({ name, email }: Mailbox): string {
  if (!ADDRESS.test(email)) throw new ApiError('INTERNAL');
  const display = headerText(name);
  return display === '' ? `<${email}>` : `${encodeWords(display)} <${email}>`;
}

function wrap(text: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width));
  return lines.join('\r\n');
}

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** The RFC 5322 message, CRLF line endings, both bodies base64 encoded. */
export function buildMime(message: MailMessage, date = new Date()): string {
  const boundary = `=_part_${randomHex(12)}`;
  const headers = [
    'MIME-Version: 1.0',
    `Date: ${date.toUTCString()}`,
    `From: ${formatMailbox(message.from)}`,
    `To: ${formatMailbox(message.to)}`,
    ...(message.replyTo === undefined ? [] : [`Reply-To: ${formatMailbox(message.replyTo)}`]),
    `Subject: ${encodeWords(message.subject)}`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, body: string): string[] => [
    `--${boundary}`,
    `Content-Type: ${type}; charset="UTF-8"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap(base64(utf8(body))),
    '',
  ];
  return [
    ...headers,
    '',
    ...part('text/plain', message.text),
    ...part('text/html', message.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
});

let cachedToken: { key: string; token: string; expiresAt: number } | undefined;

/** For tests: forget the cached access token. */
export function resetTokenCache(): void {
  cachedToken = undefined;
}

async function post(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiError('UPSTREAM_ERROR');
  }
}

/** An access token from the refresh token, cached per isolate until a minute before expiry. */
export async function getAccessToken(
  credentials: GmailCredentials,
  now = Date.now(),
): Promise<string> {
  const key = `${credentials.clientId}\n${credentials.refreshToken}`;
  if (cachedToken !== undefined && cachedToken.key === key && cachedToken.expiresAt > now) {
    return cachedToken.token;
  }

  const response = await post(TOKEN_URL, {
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) throw new ApiError('UPSTREAM_ERROR');
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiError('UPSTREAM_ERROR');
  }
  const parsed = tokenSchema.safeParse(json);
  if (!parsed.success) throw new ApiError('UPSTREAM_ERROR');

  const lifetimeMs = (parsed.data.expires_in ?? 3_600) * 1000;
  cachedToken = {
    key,
    token: parsed.data.access_token,
    expiresAt: now + lifetimeMs - EXPIRY_MARGIN_MS,
  };
  return cachedToken.token;
}

async function sendRaw(accessToken: string, raw: string): Promise<Response> {
  return post(SEND_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}

/**
 * Sends one message. If Gmail rejects a cached access token (401), the token
 * is refreshed once and the send retried.
 */
export async function sendMail(credentials: GmailCredentials, message: MailMessage): Promise<void> {
  const raw = base64urlEncode(utf8(buildMime(message)));
  let response = await sendRaw(await getAccessToken(credentials), raw);
  if (response.status === 401) {
    resetTokenCache();
    response = await sendRaw(await getAccessToken(credentials), raw);
  }
  if (!response.ok) throw new ApiError('UPSTREAM_ERROR');
}
