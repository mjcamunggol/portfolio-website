import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test.describe('T-30 base layout head (FR-12, FR-14, FR-15)', () => {
  test('home has the SEO, Open Graph and Twitter tags', async ({ page }) => {
    await page.goto('/');
    const head = page.locator('head');
    await expect(page).toHaveTitle(/\S/);
    const description = await head.locator('meta[name="description"]').getAttribute('content');
    expect(description).toBeTruthy();
    await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://mjcamunggol.com/',
    );
    await expect(head.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://mjcamunggol.com/',
    );
    await expect(head.locator('meta[property="og:type"]')).toHaveAttribute('content', 'profile');
    await expect(head.locator('meta[property="og:description"]')).toHaveAttribute(
      'content',
      description ?? '',
    );
    await expect(head.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://mjcamunggol.com/media/og-preview.png',
    );
    await expect(head.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    await expect(head.locator('meta[name="robots"]')).toHaveCount(0);
  });

  test('the OG image and icons it points at exist', async ({ request }) => {
    for (const path of [
      '/media/og-preview.png',
      '/media/favicon-64.png',
      '/media/apple-touch-icon.png',
    ]) {
      expect((await request.get(path)).status(), path).toBe(200);
    }
  });

  test('home has Person JSON-LD', async ({ page }) => {
    await page.goto('/');
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(blocks).toHaveLength(1);
    const person = JSON.parse(blocks[0] ?? '') as Record<string, unknown>;
    expect(person['@type']).toBe('Person');
    expect(person['url']).toBe('https://mjcamunggol.com/');
  });

  test('the theme script runs first and its hash is in the CSP', async ({ page }) => {
    await page.goto('/');
    const first = page.locator('head > script').first();
    await expect(first).toHaveAttribute('data-theme-script', '');
    const text = (await first.textContent()) ?? '';
    const hash = createHash('sha256').update(text, 'utf8').digest('base64');
    expect(readFileSync('public/_headers', 'utf8')).toContain(`'sha256-${hash}'`);
  });

  test('follows the system theme, and a saved choice wins', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.evaluate(() => localStorage.setItem('portfolio-theme', 'dark'));
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('sets no cookies', async ({ page, context }) => {
    await page.goto('/');
    expect(await context.cookies()).toEqual([]);
  });
});
