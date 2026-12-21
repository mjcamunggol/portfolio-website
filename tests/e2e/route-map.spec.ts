import { expect, test } from '@playwright/test';

/**
 * T-47 / ADR-09: the WebGL route map on the home cover is decorative and
 * progressive. The SVG is the picture without JS and with reduced motion;
 * the canvas only takes over once it has drawn a frame.
 */
test.describe('T-47 route map (ADR-09, NFR-01, NFR-02)', () => {
  test('without JS, the static map is there and hidden from assistive tech', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    const map = page.locator('[data-route-map]');
    await expect(map).toHaveAttribute('aria-hidden', 'true');
    await expect(map.locator('svg')).toBeVisible();
    await expect(map.locator('svg .station')).not.toHaveCount(0);
    await context.close();
  });

  test('with reduced motion, WebGL never starts and the SVG stays', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.route-map-gl')).toHaveAttribute('data-state', 'off');
    await expect(page.locator('[data-route-map] svg')).toBeVisible();
    await expect(page.locator('[data-route-map]')).not.toHaveAttribute('data-gl', 'on');
  });

  test('with WebGL, the canvas takes over without errors; otherwise the SVG stays', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    const hasGL = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl'));
    if (hasGL) {
      await expect(page.locator('.route-map-gl')).toHaveAttribute('data-state', 'running', {
        timeout: 10_000,
      });
      await expect(page.locator('[data-route-map]')).toHaveAttribute('data-gl', 'on');
      await expect(page.locator('[data-route-map] svg')).toBeHidden();
    } else {
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-route-map] svg')).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});
