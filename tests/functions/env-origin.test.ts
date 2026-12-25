import { describe, expect, it } from 'vitest';
import {
  loadChatEnv,
  loadContactEnv,
  loadStudioContentEnv,
  loadStudioSessionEnv,
  type KVNamespaceLike,
} from '../../functions/_lib/env.ts';
import { ApiError } from '../../functions/_lib/http.ts';
import { assertOrigin, isAllowedOrigin, PAGES_PROJECT_HOST } from '../../functions/_lib/origin.ts';

const kv: KVNamespaceLike = {
  get: () => Promise.resolve(null),
  put: () => Promise.resolve(),
};

const STRONG = 'test-secret-0123456789abcdef0123456789';

const fullEnv = {
  RATE_LIMIT: kv,
  RATE_LIMIT_SALT: STRONG,
  SESSION_SECRET: STRONG,
  STUDIO_ACCESS_CODE: 'test-passcode',
  GEMINI_API_KEY: 'test-gemini-key',
  TURNSTILE_SECRET_KEY: 'test-turnstile',
  GMAIL_CLIENT_ID: 'test-client-id',
  GMAIL_CLIENT_SECRET: 'test-client-secret',
  GMAIL_REFRESH_TOKEN: 'test-refresh',
  GITHUB_TOKEN: 'test-github-token',
};

function without(key: keyof typeof fullEnv, value?: unknown): Record<string, unknown> {
  const env: Record<string, unknown> = Object.fromEntries(
    Object.entries(fullEnv).filter(([k]) => k !== key),
  );
  if (value !== undefined) env[key] = value;
  return env;
}

function expectMisconfigured(fn: () => unknown): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(ApiError);
  expect((caught as ApiError).code).toBe('MISCONFIGURED');
  expect((caught as ApiError).status).toBe(503);
  // The client is never told which value is missing.
  expect((caught as ApiError).message).not.toMatch(/[A-Z]{3,}_[A-Z]/);
}

const loaders = {
  chat: { load: loadChatEnv, required: ['RATE_LIMIT', 'RATE_LIMIT_SALT', 'GEMINI_API_KEY'] },
  contact: {
    load: loadContactEnv,
    required: [
      'RATE_LIMIT',
      'RATE_LIMIT_SALT',
      'TURNSTILE_SECRET_KEY',
      'GMAIL_CLIENT_ID',
      'GMAIL_CLIENT_SECRET',
      'GMAIL_REFRESH_TOKEN',
    ],
  },
  studioSession: {
    load: loadStudioSessionEnv,
    required: ['RATE_LIMIT', 'RATE_LIMIT_SALT', 'SESSION_SECRET', 'STUDIO_ACCESS_CODE'],
  },
  studioContent: {
    load: loadStudioContentEnv,
    required: ['RATE_LIMIT', 'RATE_LIMIT_SALT', 'SESSION_SECRET', 'GITHUB_TOKEN'],
  },
} as const satisfies Record<
  string,
  { load: (env: unknown) => unknown; required: readonly (keyof typeof fullEnv)[] }
>;

describe('T-21 env.ts fails closed (SRS §7, FM-07)', () => {
  describe.each(Object.entries(loaders))('%s', (_name, { load, required }) => {
    it('loads with every required value present', () => {
      expect(() => load(fullEnv)).not.toThrow();
    });

    it.each(required)('missing %s → MISCONFIGURED', (key) => {
      expectMisconfigured(() => load(without(key)));
    });

    it.each(required.filter((k) => k !== 'RATE_LIMIT'))('blank %s → MISCONFIGURED', (key) => {
      expectMisconfigured(() => load(without(key, '   ')));
    });
  });

  it('a non-object env → MISCONFIGURED', () => {
    expectMisconfigured(() => loadChatEnv(undefined));
  });

  it('a KV binding without get/put → MISCONFIGURED', () => {
    expectMisconfigured(() => loadChatEnv(without('RATE_LIMIT', { get: 'nope' })));
  });

  it.each(['SESSION_SECRET', 'RATE_LIMIT_SALT'] as const)(
    '%s shorter than 32 characters → MISCONFIGURED',
    (key) => {
      expectMisconfigured(() => loadStudioSessionEnv(without(key, 'test-secret-short')));
    },
  );

  it('contact applies the v1 Gmail defaults, recipient defaulting to the sender', () => {
    const env = loadContactEnv({ ...fullEnv, GMAIL_SENDER_EMAIL: 'sender@example.test' });
    expect(env.GMAIL_SENDER_EMAIL).toBe('sender@example.test');
    expect(env.GMAIL_RECIPIENT_EMAIL).toBe('sender@example.test');
    expect(env.GMAIL_SENDER_NAME.length).toBeGreaterThan(0);
  });

  it('contact treats blank optional vars as unset and rejects a malformed email', () => {
    expect(
      loadContactEnv({ ...fullEnv, GMAIL_SENDER_NAME: '' }).GMAIL_SENDER_NAME.length,
    ).toBeGreaterThan(0);
    expectMisconfigured(() =>
      loadContactEnv({ ...fullEnv, GMAIL_RECIPIENT_EMAIL: 'not-an-email' }),
    );
  });

  it('studio content applies the GitHub defaults and validates the repo', () => {
    const env = loadStudioContentEnv(fullEnv);
    expect(env).toMatchObject({
      GITHUB_REPO: 'mjcamunggol/portfolio-website',
      GITHUB_BRANCH: 'main',
      CONTENT_PATH: 'src/content/portfolio.json',
    });
    expectMisconfigured(() => loadStudioContentEnv({ ...fullEnv, GITHUB_REPO: 'no-slash' }));
  });

  it('chat leaves GEMINI_MODEL unset when absent', () => {
    expect(loadChatEnv(fullEnv).GEMINI_MODEL).toBeUndefined();
  });
});

const PROD_API = 'https://mjcamunggol.com/api/contact';
const LOCAL_API = 'http://localhost:8788/api/contact';
const preview = { pagesProjectHost: 'portfolio-abc.pages.dev' };

describe('T-21 origin.ts allowlist (SRS §6.1)', () => {
  it.each(['https://mjcamunggol.com', 'https://www.mjcamunggol.com'])('allows %s', (origin) => {
    expect(isAllowedOrigin(origin, PROD_API)).toBe(true);
  });

  it.each([
    'http://mjcamunggol.com',
    'https://mjcamunggol.com.evil.test',
    'https://evilmjcamunggol.com',
    'https://mjcamunggol.com:8443',
    'https://mjcamunggol.com/',
    'null',
    '',
    'not a url',
  ])('refuses %j', (origin) => {
    expect(isAllowedOrigin(origin, PROD_API)).toBe(false);
  });

  it('refuses every pages.dev origin until the project host is confirmed', () => {
    expect(PAGES_PROJECT_HOST).toBeNull();
    expect(isAllowedOrigin('https://abc123.portfolio-abc.pages.dev', PROD_API)).toBe(false);
  });

  it('with a project host, allows one-label previews of that project only', () => {
    expect(isAllowedOrigin('https://abc123.portfolio-abc.pages.dev', PROD_API, preview)).toBe(true);
    expect(isAllowedOrigin('https://v2.portfolio-abc.pages.dev', PROD_API, preview)).toBe(true);
    expect(isAllowedOrigin('https://portfolio-abc.pages.dev', PROD_API, preview)).toBe(false);
    expect(isAllowedOrigin('https://a.b.portfolio-abc.pages.dev', PROD_API, preview)).toBe(false);
    expect(isAllowedOrigin('https://x.other-portfolio-abc.pages.dev', PROD_API, preview)).toBe(
      false,
    );
    expect(isAllowedOrigin('https://evilportfolio-abc.pages.dev', PROD_API, preview)).toBe(false);
    expect(isAllowedOrigin('http://abc123.portfolio-abc.pages.dev', PROD_API, preview)).toBe(false);
  });

  it('allows http://localhost:* only when the API is served locally', () => {
    expect(isAllowedOrigin('http://localhost:4321', LOCAL_API)).toBe(true);
    expect(isAllowedOrigin('http://localhost:8788', 'http://127.0.0.1:8788/api/chat')).toBe(true);
    expect(isAllowedOrigin('http://localhost:4321', PROD_API)).toBe(false);
    expect(isAllowedOrigin('https://localhost:4321', LOCAL_API)).toBe(false);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s without Origin → FORBIDDEN_ORIGIN', (method) => {
    const request = new Request(PROD_API, { method });
    expect(() => assertOrigin(request)).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN_ORIGIN' }),
    );
  });

  it('POST from a foreign origin → FORBIDDEN_ORIGIN (403)', () => {
    const request = new Request(PROD_API, {
      method: 'POST',
      headers: { Origin: 'https://evil.test' },
    });
    expect(() => assertOrigin(request)).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN_ORIGIN', status: 403 }),
    );
  });

  it('POST from an allowlisted origin passes', () => {
    const request = new Request(PROD_API, {
      method: 'POST',
      headers: { Origin: 'https://mjcamunggol.com' },
    });
    expect(() => assertOrigin(request)).not.toThrow();
  });

  it('GET passes without Origin', () => {
    expect(() => assertOrigin(new Request(PROD_API))).not.toThrow();
  });
});
