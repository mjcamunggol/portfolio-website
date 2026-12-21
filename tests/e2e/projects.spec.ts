import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';
import { documentsOnly } from './support/page-helpers.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const visible = data.projects.filter((p) => p.visible).sort((a, b) => a.order - b.order);

test.describe('T-32 /projects index without JS (FR-04)', () => {
  test.use({ javaScriptEnabled: false });

  test('lists every visible project in order, unfiltered', async ({ page }) => {
    const res = await page.goto('/projects');
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    const items = page.locator('main [data-project]');
    await expect(items).toHaveCount(visible.length);
    for (const [i, p] of visible.entries()) {
      const item = items.nth(i);
      await expect(item).toHaveAttribute('data-project', p.slug);
      await expect(item).toHaveAttribute('data-category', p.category);
      await expect(item).toHaveAttribute('data-audiences', p.audiences.join(' '));
      await expect(item.locator('h2 a')).toHaveAttribute('href', `/projects/${p.slug}`);
      await expect(item.locator('h2 a')).toHaveText(p.title);
    }
  });

  test('ignores filter parameters without JS: the full list still shows', async ({ page }) => {
    await page.goto('/projects?category=Nothing&audience=automation');
    await expect(page.locator('main [data-project]')).toHaveCount(visible.length);
  });

  test('has a canonical URL, and the header links back to Home sections', async ({ page }) => {
    await page.goto('/projects');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://mjcamunggol.com/projects',
    );
    const hrefs = await page
      .getByRole('navigation', { name: 'Main' })
      .locator('a')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    for (const href of hrefs) expect(href, href).toMatch(/^\/(#[a-z-]+|[a-z-]+)?$/);
  });
});

test.describe('T-32 /projects/<slug> detail pages without JS (FR-05, FR-15)', () => {
  test.use({ javaScriptEnabled: false });

  for (const [i, p] of visible.entries()) {
    test(`${p.slug} renders from data with prev/next`, async ({ page }) => {
      const res = await page.goto(`/projects/${p.slug}`, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBe(200);
      const main = page.locator('main');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(p.title);
      await expect(main).toContainText(p.headline);
      if (p.role) await expect(main).toContainText(p.role);
      if (p.period) await expect(main).toContainText(p.period);
      for (const tag of p.tags) await expect(main).toContainText(tag);
      if (p.links.github) await expect(main.locator(`a[href="${p.links.github}"]`)).toHaveCount(1);
      if (p.links.live) await expect(main.locator(`a[href="${p.links.live}"]`)).toHaveCount(1);
      for (const para of p.overview) await expect(main).toContainText(para);
      for (const s of p.sections) {
        await expect(main.locator('h2', { hasText: s.heading }).first()).toBeVisible();
      }

      const nav = page.getByRole('navigation', { name: 'More projects' });
      const prev = visible[i - 1];
      const next = visible[i + 1];
      const prevLink = nav.locator('a[rel="prev"]');
      const nextLink = nav.locator('a[rel="next"]');
      if (prev) await expect(prevLink).toHaveAttribute('href', `/projects/${prev.slug}`);
      else await expect(prevLink).toHaveCount(0);
      if (next) await expect(nextLink).toHaveAttribute('href', `/projects/${next.slug}`);
      else await expect(nextLink).toHaveCount(0);
      await expect(nav.locator('a[href="/projects"]')).toHaveCount(1);

      const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(ld).toHaveLength(1);
      const work = JSON.parse(ld[0] ?? '') as Record<string, unknown>;
      expect(work['@type']).toBe('CreativeWork');
      expect(work['url']).toBe(`https://mjcamunggol.com/projects/${p.slug}`);
      await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
    });
  }

  test('every video has a poster, preload="none", a size and a label', async ({ page }) => {
    await documentsOnly(page);
    let videos = 0;
    for (const p of visible) {
      await page.goto(`/projects/${p.slug}`, { waitUntil: 'domcontentloaded' });
      for (const v of await page.locator('video').all()) {
        videos += 1;
        await expect(v).toHaveAttribute('preload', 'none');
        await expect(v).toHaveAttribute('poster', /^\/.+\.(webp|png|jpe?g)$/);
        await expect(v).toHaveAttribute('width', /^\d+$/);
        await expect(v).toHaveAttribute('height', /^\d+$/);
        await expect(v).toHaveAttribute('controls', '');
        expect(await v.getAttribute('aria-label')).toBeTruthy();
      }
      for (const img of await page.locator('main img').all()) {
        await expect(img).toHaveAttribute('width', /^\d+$/);
        await expect(img).toHaveAttribute('height', /^\d+$/);
        expect(await img.getAttribute('alt')).not.toBeNull();
      }
    }
    expect(videos).toBeGreaterThan(0);
  });

  test('a hidden or unknown slug has no page', async ({ request }) => {
    expect((await request.get('/projects/not-a-project')).status()).toBe(404);
    for (const p of data.projects.filter((x) => !x.visible)) {
      expect((await request.get(`/projects/${p.slug}`)).status(), p.slug).toBe(404);
    }
  });

  test('detail and index pages ship no JavaScript files', async ({ page }) => {
    for (const path of ['/projects', `/projects/${visible[0]?.slug ?? ''}`]) {
      await page.goto(path);
      await expect(
        page.locator('script[src]:not([src*="cloudflareinsights"]):not([src*="SiteHeader"])'),
      ).toHaveCount(0);
    }
  });
});

test.describe('T-43 /projects filters with JS (FR-04)', () => {
  const categories = [...new Set(visible.map((p) => p.category))];
  const shown = (page: import('@playwright/test').Page) =>
    page.locator('[data-project-list] > li:not([hidden]) [data-project]');

  test('filters by line and category, and keeps the URL in sync', async ({ page }) => {
    await page.goto('/projects');
    const status = page.locator('[data-filter-status]');
    await expect(status).toHaveText(`Showing ${visible.length} of ${visible.length} projects`);

    await page.getByRole('radio', { name: 'Automation', exact: true }).check();
    const automation = visible.filter((p) => p.audiences.includes('automation'));
    await expect(shown(page)).toHaveCount(automation.length);
    await expect(page).toHaveURL(/\?audience=automation$/);

    const category = categories[0] ?? '';
    await page.getByRole('radio', { name: category, exact: true }).check();
    const both = automation.filter((p) => p.category === category);
    await expect(shown(page)).toHaveCount(both.length);
    expect(new URL(page.url()).searchParams.get('category')).toBe(category);

    await page.goBack();
    await expect(shown(page)).toHaveCount(automation.length);

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(shown(page)).toHaveCount(visible.length);
    await expect(page).toHaveURL(/\/projects$/);
  });

  test('applies filters from a shared link, and ignores unknown values', async ({ page }) => {
    await page.goto('/projects?audience=engineering');
    await expect(page.getByRole('radio', { name: 'Engineering', exact: true })).toBeChecked();
    await expect(shown(page)).toHaveCount(
      visible.filter((p) => p.audiences.includes('engineering')).length,
    );

    await page.goto('/projects?category=Nothing&audience=sales');
    await expect(page.getByRole('radio', { name: 'All lines' })).toBeChecked();
    await expect(shown(page)).toHaveCount(visible.length);
  });

  test('works from the keyboard', async ({ page }) => {
    await page.goto('/projects');
    await page.getByRole('radio', { name: 'All lines' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Engineering', exact: true })).toBeChecked();
    await expect(page).toHaveURL(/\?audience=engineering$/);
  });
});
