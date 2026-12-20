/**
 * Workers KV fixed-window rate limiting (ADR-05). Keys are
 * `rl:<scope>:<subject>:<window>` with a TTL of the window length (at least
 * 60 s, the KV minimum). Counts are approximate: KV is eventually consistent
 * and read-then-write can under-count parallel requests, which is accepted.
 *
 * Each call says what happens when KV fails (FM-04): `closed` refuses the
 * request with RATE_LIMITED, `open` lets it through.
 */
import { hashIp } from './crypto.ts';
import type { KVNamespaceLike } from './env.ts';
import { ApiError } from './http.ts';

export type FailurePolicy = 'open' | 'closed';

export interface RateLimitRule {
  /** Short, fixed name, e.g. `chat-ip`. */
  scope: string;
  limit: number;
  windowSeconds: number;
  onKvError: FailurePolicy;
}

/** SRS §4.2 limits. `onKvError` follows FM-04. */
export const RULES = {
  chatPerIp: { scope: 'chat-ip', limit: 10, windowSeconds: 600, onKvError: 'closed' },
  chatGlobal: { scope: 'chat-day', limit: 300, windowSeconds: 86_400, onKvError: 'closed' },
  contactPerIp: { scope: 'contact-ip', limit: 3, windowSeconds: 3_600, onKvError: 'open' },
  studioLoginFailures: { scope: 'studio-login', limit: 5, windowSeconds: 900, onKvError: 'closed' },
  studioSavesPerSession: {
    scope: 'studio-save',
    limit: 30,
    windowSeconds: 3_600,
    onKvError: 'closed',
  },
} as const satisfies Record<string, RateLimitRule>;

/** The subject for a global (not per-client) limit. */
export const GLOBAL_SUBJECT = 'all';

const KV_MIN_TTL_SECONDS = 60;

export interface RateLimitOptions {
  /** Milliseconds since the epoch; for tests. */
  now?: number;
}

interface Window {
  key: string;
  ttl: number;
  /** Seconds until the window ends, at least 1. */
  retryAfter: number;
}

function windowFor(rule: RateLimitRule, subject: string, now: number): Window {
  const windowMs = rule.windowSeconds * 1000;
  const index = Math.floor(now / windowMs);
  const endsAt = (index + 1) * windowMs;
  return {
    key: `rl:${rule.scope}:${subject}:${index}`,
    ttl: Math.max(KV_MIN_TTL_SECONDS, rule.windowSeconds),
    retryAfter: Math.max(1, Math.ceil((endsAt - now) / 1000)),
  };
}

function parseCount(value: string | null): number {
  if (value === null) return 0;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** A KV outage is usually short, so a fail-closed refusal asks for at most a minute's wait. */
function onKvFailure(rule: RateLimitRule, window: Window): void {
  if (rule.onKvError === 'closed') {
    throw new ApiError('RATE_LIMITED', { retryAfter: Math.min(window.retryAfter, 60) });
  }
}

function limited(window: Window): ApiError {
  return new ApiError('RATE_LIMITED', { retryAfter: window.retryAfter });
}

/**
 * Counts one request and throws RATE_LIMITED once the window already holds
 * `limit` requests. A refused request is not counted.
 */
export async function consume(
  kv: KVNamespaceLike,
  rule: RateLimitRule,
  subject: string,
  options: RateLimitOptions = {},
): Promise<void> {
  const window = windowFor(rule, subject, options.now ?? Date.now());
  let count: number;
  try {
    count = parseCount(await kv.get(window.key));
  } catch {
    onKvFailure(rule, window);
    return;
  }
  if (count >= rule.limit) throw limited(window);
  try {
    await kv.put(window.key, String(count + 1), { expirationTtl: window.ttl });
  } catch {
    onKvFailure(rule, window);
  }
}

/** Throws RATE_LIMITED if the window is full, without counting (e.g. before a login attempt). */
export async function check(
  kv: KVNamespaceLike,
  rule: RateLimitRule,
  subject: string,
  options: RateLimitOptions = {},
): Promise<void> {
  const window = windowFor(rule, subject, options.now ?? Date.now());
  let count: number;
  try {
    count = parseCount(await kv.get(window.key));
  } catch {
    onKvFailure(rule, window);
    return;
  }
  if (count >= rule.limit) throw limited(window);
}

/** Counts one event without refusing (e.g. after a failed login). */
export async function record(
  kv: KVNamespaceLike,
  rule: RateLimitRule,
  subject: string,
  options: RateLimitOptions = {},
): Promise<void> {
  const window = windowFor(rule, subject, options.now ?? Date.now());
  try {
    const count = parseCount(await kv.get(window.key));
    await kv.put(window.key, String(count + 1), { expirationTtl: window.ttl });
  } catch {
    onKvFailure(rule, window);
  }
}

/**
 * The per-IP subject: the hashed `CF-Connecting-IP` (SRS §6.6); the raw IP is
 * never stored. Requests without the header share one bucket, which can only
 * make the limit stricter.
 */
export async function ipSubject(request: Request, salt: string): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP')?.trim();
  return hashIp(salt, ip === undefined || ip === '' ? 'unknown' : ip);
}
