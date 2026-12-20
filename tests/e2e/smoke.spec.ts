import { test, expect } from '@playwright/test';

test.describe('T-01 scaffold smoke', () => {
  test('home renders a single h1 and a canonical link', async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://mjcamunggol.com/',
    );
  });
});
