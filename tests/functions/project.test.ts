import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import generated from '../../functions/_generated/project-slugs.json';
import { legacyTarget, onRequest } from '../../functions/project.ts';
import { onRequest as onRequestHtml } from '../../functions/project.html.ts';

const KNOWN = generated.slugs[0] ?? '';

function call(path: string, method = 'GET', handler = onRequest): Promise<Response> {
  return handler({ request: new Request(`https://mjcamunggol.com${path}`, { method }), env: {} });
}

describe('T-28 GET /project?slug= legacy redirect (API-09, FR-13)', () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
  });

  it('has generated slugs to test against', () => {
    expect(KNOWN).toMatch(/^[a-z0-9-]+$/);
  });

  it('sends a known slug to /projects/<slug> with 301', async () => {
    const res = await call(`/project?slug=${KNOWN}`);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(`/projects/${KNOWN}`);
    expect(res.headers.get('X-Request-Id')).toBeTruthy();
    expect(await res.text()).toBe('');
  });

  it('handles /project.html?slug= the same way', async () => {
    const res = await call(`/project.html?slug=${KNOWN}`, 'GET', onRequestHtml);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(`/projects/${KNOWN}`);
  });

  it('answers HEAD like GET', async () => {
    const res = await call(`/project?slug=${KNOWN}`, 'HEAD');
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(`/projects/${KNOWN}`);
  });

  it.each([
    ['an unknown slug', '/project?slug=not-a-project'],
    ['no slug', '/project'],
    ['an empty slug', '/project?slug='],
    ['a slug outside the pattern', '/project?slug=..%2F..%2Fstudio'],
    ['an absolute URL', '/project?slug=https%3A%2F%2Fevil.example'],
    ['an uppercase slug', `/project?slug=${KNOWN.toUpperCase()}`],
  ])('sends %s to /projects with 301', async (_label, path) => {
    const res = await call(path);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('/projects');
  });

  it('lets only a known slug be cached; the fallback is not cached', async () => {
    const known = await call(`/project?slug=${KNOWN}`);
    expect(known.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const unknown = await call('/project?slug=not-a-project');
    expect(unknown.headers.get('Cache-Control')).toBe('no-store');
  });

  it('refuses other methods with 405 and Allow', async () => {
    const res = await call(`/project?slug=${KNOWN}`, 'POST');
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, HEAD');
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.error.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('logs only the allowed fields, never the slug', async () => {
    await call('/project?slug=private-thing');
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(Object.keys(JSON.parse(line) as object).sort()).toEqual([
      'ms',
      'reqId',
      'route',
      'status',
    ]);
    expect(line).not.toContain('private-thing');
  });

  it('legacyTarget uses the first slug parameter only', () => {
    const slugs = new Set(['a-b']);
    expect(legacyTarget(new URL('https://x.test/project?slug=a-b&slug=c'), slugs)).toBe(
      '/projects/a-b',
    );
    expect(legacyTarget(new URL('https://x.test/project?slug=c&slug=a-b'), slugs)).toBe(
      '/projects',
    );
  });
});
