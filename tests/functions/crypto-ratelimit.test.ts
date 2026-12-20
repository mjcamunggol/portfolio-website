import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  base64urlDecode,
  base64urlEncode,
  hashIp,
  hmacSha256,
  sha256,
  timingSafeEqual,
  timingSafeEqualText,
  utf8,
} from '../../functions/_lib/crypto.ts';
import type { ApiError } from '../../functions/_lib/http.ts';
import {
  check,
  consume,
  GLOBAL_SUBJECT,
  ipSubject,
  record,
  RULES,
  type RateLimitRule,
} from '../../functions/_lib/ratelimit.ts';
import { MemoryKV } from '../fixtures/kv.ts';

const SALT = 'test-secret-salt-0123456789abcdef0123';

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected a rejection');
}

describe('T-22 crypto.ts', () => {
  it('sha256 matches node:crypto', async () => {
    expect(hex(await sha256('hello'))).toBe(createHash('sha256').update('hello').digest('hex'));
  });

  it('hmacSha256 matches node:crypto, and caches keys without mixing secrets', async () => {
    const expected = (key: string): string => createHmac('sha256', key).update('msg').digest('hex');
    expect(hex(await hmacSha256('test-secret-a', 'msg'))).toBe(expected('test-secret-a'));
    expect(hex(await hmacSha256('test-secret-b', 'msg'))).toBe(expected('test-secret-b'));
    expect(hex(await hmacSha256('test-secret-a', utf8('msg')))).toBe(expected('test-secret-a'));
  });

  it('timingSafeEqual compares bytes and lengths', () => {
    expect(timingSafeEqual(utf8('abc'), utf8('abc'))).toBe(true);
    expect(timingSafeEqual(utf8('abc'), utf8('abd'))).toBe(false);
    expect(timingSafeEqual(utf8('abc'), utf8('abcd'))).toBe(false);
    expect(timingSafeEqual(new Uint8Array(), new Uint8Array())).toBe(true);
  });

  it('timingSafeEqualText (passcode compare, SRS §6.3)', async () => {
    expect(await timingSafeEqualText('test-passcode', 'test-passcode')).toBe(true);
    expect(await timingSafeEqualText('test-passcodf', 'test-passcode')).toBe(false);
    expect(await timingSafeEqualText('', 'test-passcode')).toBe(false);
  });

  it('base64url round-trips every byte value without padding', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const text = base64urlEncode(bytes);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(text).toBe(Buffer.from(bytes).toString('base64url'));
    expect(base64urlDecode(text)).toEqual(bytes);
    for (let n = 0; n < 6; n++) {
      const slice = bytes.slice(0, n);
      expect(base64urlDecode(base64urlEncode(slice))).toEqual(slice);
    }
  });

  it.each(['a+b', 'a/b', 'ab==', 'abcde', 'ab c'])('base64urlDecode rejects %j', (text) => {
    expect(base64urlDecode(text)).toBeNull();
  });

  it('hashIp is HMAC(salt, ip) truncated to 16 bytes, base64url (SRS §6.6)', async () => {
    const expected = createHmac('sha256', SALT)
      .update('203.0.113.7')
      .digest()
      .subarray(0, 16)
      .toString('base64url');
    const key = await hashIp(SALT, '203.0.113.7');
    expect(key).toBe(expected);
    expect(key).toHaveLength(22);
    expect(key).not.toContain('203');
    expect(await hashIp('test-secret-other-salt-0123456789abc', '203.0.113.7')).not.toBe(key);
  });
});

const rule: RateLimitRule = { scope: 'test', limit: 3, windowSeconds: 600, onKvError: 'closed' };
/** 100 s into a 600 s window. */
const NOW = 1000 * 600_000 + 100_000;

describe('T-22 ratelimit.ts fixed window (ADR-05)', () => {
  it('allows `limit` requests, then refuses with Retry-After until the window ends', async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 3; i++) await consume(kv, rule, 'subj', { now: NOW });
    const err = await rejection(consume(kv, rule, 'subj', { now: NOW }));
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.status).toBe(429);
    expect(err.retryAfter).toBe(500);
  });

  it('does not count refused requests', async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 3; i++) await consume(kv, rule, 'subj', { now: NOW });
    await rejection(consume(kv, rule, 'subj', { now: NOW }));
    expect([...kv.store.values()]).toEqual(['3']);
  });

  it('uses rl:<scope>:<subject>:<window> keys with TTL = window', async () => {
    const kv = new MemoryKV();
    await consume(kv, rule, 'subj', { now: NOW });
    expect([...kv.store.keys()]).toEqual(['rl:test:subj:1000']);
    expect(kv.ttls.get('rl:test:subj:1000')).toBe(600);
  });

  it('never asks KV for a TTL under 60 s', async () => {
    const kv = new MemoryKV();
    await consume(kv, { ...rule, windowSeconds: 10 }, 'subj', { now: NOW });
    expect([...kv.ttls.values()]).toEqual([60]);
  });

  it('starts a fresh count in the next window', async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 3; i++) await consume(kv, rule, 'subj', { now: NOW });
    await expect(consume(kv, rule, 'subj', { now: NOW + 500_000 })).resolves.toBeUndefined();
  });

  it('keeps subjects and scopes apart', async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 3; i++) await consume(kv, rule, 'a', { now: NOW });
    await expect(consume(kv, rule, 'b', { now: NOW })).resolves.toBeUndefined();
    await expect(
      consume(kv, { ...rule, scope: 'other' }, 'a', { now: NOW }),
    ).resolves.toBeUndefined();
  });

  it('treats a corrupt stored count as zero', async () => {
    const kv = new MemoryKV();
    kv.store.set('rl:test:subj:1000', 'garbage');
    await consume(kv, rule, 'subj', { now: NOW });
    expect(kv.store.get('rl:test:subj:1000')).toBe('1');
  });

  it('check refuses a full window without counting; record counts without refusing', async () => {
    const kv = new MemoryKV();
    await check(kv, rule, 'subj', { now: NOW });
    expect(kv.store.size).toBe(0);
    for (let i = 0; i < 4; i++) await record(kv, rule, 'subj', { now: NOW });
    expect(kv.store.get('rl:test:subj:1000')).toBe('4');
    expect((await rejection(check(kv, rule, 'subj', { now: NOW }))).code).toBe('RATE_LIMITED');
  });
});

describe('T-22 ratelimit.ts KV failure policy (FM-04)', () => {
  const closed = rule;
  const open: RateLimitRule = { ...rule, onKvError: 'open' };

  it.each([
    ['get', 'consume'],
    ['put', 'consume'],
    ['get', 'check'],
    ['get', 'record'],
    ['put', 'record'],
  ] as const)('KV %s failure in %s: closed → RATE_LIMITED, open → allowed', async (failing, fn) => {
    const call = { consume, check, record }[fn];
    const kv = new MemoryKV();
    if (failing === 'get') kv.failGet = true;
    else kv.failPut = true;

    const err = await rejection(call(kv, closed, 'subj', { now: NOW }));
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.retryAfter).toBeLessThanOrEqual(60);
    await expect(call(kv, open, 'subj', { now: NOW })).resolves.toBeUndefined();
  });

  it('SRS §4.2 rules: chat and Studio fail closed, contact fails open', () => {
    expect(RULES.chatPerIp).toMatchObject({ limit: 10, windowSeconds: 600, onKvError: 'closed' });
    expect(RULES.chatGlobal).toMatchObject({
      limit: 300,
      windowSeconds: 86_400,
      onKvError: 'closed',
    });
    expect(RULES.contactPerIp).toMatchObject({ limit: 3, windowSeconds: 3_600, onKvError: 'open' });
    expect(RULES.studioLoginFailures).toMatchObject({
      limit: 5,
      windowSeconds: 900,
      onKvError: 'closed',
    });
    expect(RULES.studioSavesPerSession).toMatchObject({
      limit: 30,
      windowSeconds: 3_600,
      onKvError: 'closed',
    });
    expect(GLOBAL_SUBJECT).toBe('all');
  });
});

describe('T-22 ipSubject (SRS §6.6)', () => {
  const req = (headers: HeadersInit = {}): Request =>
    new Request('https://example.test', { headers });

  it('hashes CF-Connecting-IP and never returns the raw IP', async () => {
    const subject = await ipSubject(req({ 'CF-Connecting-IP': '203.0.113.7' }), SALT);
    expect(subject).toBe(await hashIp(SALT, '203.0.113.7'));
    expect(subject).not.toContain('203.0.113.7');
  });

  it('puts requests without the header in one shared bucket', async () => {
    expect(await ipSubject(req(), SALT)).toBe(
      await ipSubject(req({ 'CF-Connecting-IP': ' ' }), SALT),
    );
  });
});
