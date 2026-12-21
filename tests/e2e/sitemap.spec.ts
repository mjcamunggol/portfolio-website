import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';
import { documentsOnly } from './support/page-helpers.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const SITE = 'https://mjcamunggol.com';

/** Every public page (FR-15): Studio and 404 are not in it. */
const PUBLIC_PAGES = [
  '/',
  '/projects',
  ...data.projects.filter((p) => p.visible).map((p) => `/projects/${p.slug}`),
  '/resume',
  '/resume/va',
  '/privacy',
];

const locs = (xml: string): string[] =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? '');

test.describe('T-36 sitemap and robots.txt (FR-15)', () => {
  test('robots.txt allows the site, blocks /studio and names the sitemap', async ({ request }) => {
    const lines = (await (await request.get('/robots.txt')).text())
      .split(/\r?\n/)
      .map((l) => l.trim());
    expect(lines).toContain('User-agent: *');
    expect(lines).toContain('Disallow: /studio');
    expect(lines.filter((l) => /^Disallow:/i.test(l))).toEqual(['Disallow: /studio']);
    expect(lines).toContain(`Sitemap: ${SITE}/sitemap-index.xml`);
  });

  test('lists exactly the public pages, by canonical URL', async ({ request }) => {
    const index = await request.get('/sitemap-index.xml');
    expect(index.status()).toBe(200);
    const urls: string[] = [];
    for (const sitemap of locs(await index.text())) {
      expect(sitemap.startsWith(`${SITE}/`)).toBe(true);
      const res = await request.get(new URL(sitemap).pathname);
      expect(res.status(), sitemap).toBe(200);
      urls.push(...locs(await res.text()));
    }
    expect(urls.sort()).toEqual(PUBLIC_PAGES.map((p) => `${SITE}${p}`).sort());
  });

  test('every sitemap URL serves a page whose canonical matches', async ({ page }) => {
    await documentsOnly(page);
    for (const path of PUBLIC_PAGES) {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(res?.status(), path).toBe(200);
      await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute(
        'href',
        `${SITE}${path}`,
      );
      await expect(page.locator('meta[name="robots"]'), path).toHaveCount(0);
    }
  });
});
