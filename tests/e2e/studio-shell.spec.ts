import { expect, test } from '@playwright/test';
import { documentsOnly } from './support/page-helpers.ts';

test.describe('T-35 /studio shell (FR-10, FR-12)', () => {
  test('serves a noindex page with one h1 and no analytics', async ({ page }) => {
    const res = await page.goto('/studio');
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow, noarchive',
    );
    await expect(page.locator('script[src*="cloudflareinsights"]')).toHaveCount(0);
    await expect(page.locator('[data-studio-root]')).toHaveCount(1);
  });

  // Playwright's javaScriptEnabled: false does not switch the HTML parser's
  // scripting flag, so <noscript> stays unrendered there; check the markup.
  test('tells a visitor without JavaScript that Studio needs it', async ({ request }) => {
    const html = await (await request.get('/studio')).text();
    expect(html).toMatch(/<noscript>[^]*needs JavaScript[^]*<\/noscript>/i);
  });

  test('is disallowed in robots.txt', async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.status()).toBe(200);
    const lines = (await res.text()).split(/\r?\n/).map((l) => l.trim());
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Disallow: /studio');
  });

  test('is left out of the sitemap, and no public page links to it', async ({ page, request }) => {
    const index = await (await request.get('/sitemap-index.xml')).text();
    const sitemaps = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1] ?? ''));
    expect(sitemaps.length).toBeGreaterThan(0);
    const pages: string[] = [];
    for (const sitemap of sitemaps) {
      const xml = await (await request.get(sitemap.pathname)).text();
      pages.push(...[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? ''));
    }
    expect(pages.length).toBeGreaterThan(5);
    expect(pages.some((p) => new URL(p).pathname.startsWith('/studio'))).toBe(false);

    await documentsOnly(page);
    for (const url of [...pages.map((p) => new URL(p).pathname), '/404']) {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('a[href*="studio"]'), url).toHaveCount(0);
    }
  });
});
