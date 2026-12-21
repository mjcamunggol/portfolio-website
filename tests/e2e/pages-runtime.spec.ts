import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { E2E_BINDINGS } from '../fixtures/e2e-env.ts';

/**
 * T-50: what only the real Pages runtime (`wrangler pages dev dist`) can show:
 * the _redirects table, _headers, and the Functions behind their guards.
 * External services stay unconfigured (tests/fixtures/e2e-env.ts), so the
 * APIs that would call them must fail closed.
 */

interface RedirectRow {
  from: string;
  to: string;
  status: number;
}

const REDIRECTS: RedirectRow[] = readFileSync('public/_redirects', 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l !== '' && !l.startsWith('#'))
  .map((l) => {
    const [from = '', to = '', status = ''] = l.split(/\s+/);
    return { from, to, status: Number(status) };
  });

const pathOf = (location: string | undefined): string =>
  location ? new URL(location, 'http://localhost').pathname : '';

const post = (request: APIRequestContext, url: string, data: unknown, origin?: string) =>
  request.post(url, {
    data,
    headers: origin === undefined ? {} : { Origin: origin },
    maxRedirects: 0,
  });

test.describe('T-50 Pages runtime: redirects and headers (FR-13, SM-08, NFR-04)', () => {
  test('the _redirects table has rows', () => {
    expect(REDIRECTS.length).toBeGreaterThan(20);
  });

  for (const row of REDIRECTS) {
    test(`${decodeURIComponent(row.from)} → ${row.to} (${row.status})`, async ({ request }) => {
      const res = await request.get(row.from, { maxRedirects: 0 });
      expect(res.status()).toBe(row.status);
      expect(pathOf(res.headers()['location'])).toBe(row.to);
    });
  }

  test('the legacy ?slug= Function redirects known slugs and falls back to /projects', async ({
    request,
  }) => {
    for (const path of ['/project?slug=foodlink', '/project.html?slug=foodlink']) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(301);
      expect(pathOf(res.headers()['location']), path).toBe('/projects/foodlink');
    }
    const unknown = await request.get('/project?slug=not-a-project', { maxRedirects: 0 });
    expect(unknown.status()).toBe(301);
    expect(pathOf(unknown.headers()['location'])).toBe('/projects');
  });

  test('pages carry the security headers from _headers', async ({ request }) => {
    const res = await request.get('/');
    const h = res.headers();
    expect(h['strict-transport-security']).toContain('max-age=');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['content-security-policy-report-only']).toBeUndefined();
    expect(h['content-security-policy']).toContain("default-src 'self'");
  });
});

test.describe('T-50 Pages runtime: Functions behind their guards (API-01 to API-07)', () => {
  test('chat and contact refuse GET, a missing Origin, and fail closed without secrets', async ({
    request,
    baseURL,
  }) => {
    const origin = new URL(baseURL ?? 'http://localhost:4321').origin;
    for (const path of ['/api/chat', '/api/contact']) {
      expect((await request.get(path)).status(), path).toBe(405);

      const noOrigin = await post(request, path, {});
      expect(noOrigin.status(), path).toBe(403);
      expect((await noOrigin.json()).error.code).toBe('FORBIDDEN_ORIGIN');

      const foreign = await post(request, path, {}, 'https://example.com');
      expect(foreign.status(), path).toBe(403);

      const unset = await post(request, path, {}, origin);
      expect(unset.status(), path).toBe(503);
      expect((await unset.json()).error.code).toBe('MISCONFIGURED');
    }
  });

  test('Studio content fails closed without a GitHub token', async ({ request }) => {
    const res = await request.get('/api/studio/content');
    expect(res.status()).toBe(503);
    expect((await res.json()).error.code).toBe('MISCONFIGURED');
  });

  test('Studio sign-in runs for real on local KV: wrong code, right code, check, sign out', async ({
    request,
    baseURL,
  }) => {
    const origin = new URL(baseURL ?? 'http://localhost:4321').origin;

    const anonymous = await request.get('/api/studio/session');
    expect(anonymous.status()).toBe(401);

    const wrong = await post(request, '/api/studio/session', { code: 'not-it' }, origin);
    expect(wrong.status()).toBe(401);
    expect((await wrong.json()).error.code).toBe('INVALID_CREDENTIALS');

    const right = await post(
      request,
      '/api/studio/session',
      { code: E2E_BINDINGS['STUDIO_ACCESS_CODE'] },
      origin,
    );
    expect(right.status()).toBe(200);
    const cookie = right.headers()['set-cookie'] ?? '';
    expect(cookie).toMatch(/^__Host-studio=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Strict');

    const token = cookie.split(';')[0] ?? '';
    const check = await request.get('/api/studio/session', { headers: { Cookie: token } });
    expect(check.status()).toBe(200);
    expect((await check.json()).data.authenticated).toBe(true);

    const out = await request.delete('/api/studio/session', {
      headers: { Cookie: token, Origin: origin },
    });
    expect(out.status()).toBe(200);
    expect(out.headers()['set-cookie'] ?? '').toContain('Max-Age=0');
  });
});
