import { expect, test } from '@playwright/test';
import { hydrated } from './support/page-helpers.ts';

/**
 * T-47 / ADR-09: the WebGL route map on the home cover is decorative and
 * progressive. The SVG is the picture without JS and with reduced motion;
 * the canvas only takes over once it has drawn a frame.
 */
const stations = (page: import('@playwright/test').Page) =>
  page.getByRole('group', { name: 'Project stations' }).getByRole('link');

test.describe('T-47 route map (ADR-09, NFR-01, NFR-02)', () => {
  test('without JS, the static map is there and hidden from assistive tech', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    const map = page.locator('[data-route-map]');
    await expect(map.locator('svg[data-static]')).toHaveAttribute('aria-hidden', 'true');
    await expect(map.locator('svg[data-static]')).toBeVisible();
    // Stations are real links, and the board shows the first project.
    await expect(stations(page).first()).toHaveAttribute('href', /^\/projects\/[a-z0-9-]+$/);
    await expect(page.locator('.route-board-title a')).toHaveAttribute('href', /^\/projects\//);
    await context.close();
  });

  test('with reduced motion, WebGL never starts and the SVG stays', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.route-map-gl')).toHaveAttribute('data-state', 'off');
    await expect(page.locator('[data-route-map] svg[data-static]')).toBeVisible();
    await expect(page.locator('[data-route-map]')).not.toHaveAttribute('data-gl', 'on');
    // The board never advances on its own.
    const title = await page.locator('.route-board-title').textContent();
    await page.waitForTimeout(7000);
    await expect(page.locator('.route-board-title')).toHaveText(title ?? '');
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
      await expect(page.locator('[data-route-map] svg[data-static]')).toBeHidden();
    } else {
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-route-map] svg[data-static]')).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('hovering or focusing a station shows its project on the board', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await hydrated(page, 'RouteMap');
    const links = stations(page);
    const third = links.nth(2);
    const name = (await third.getAttribute('aria-label')) ?? '';
    const title = name.replace(/ \(.*\)$/, '');
    await third.hover();
    await expect(page.locator('.route-board-title')).toHaveText(title);

    const fifth = links.nth(4);
    await fifth.focus();
    const fifthTitle = ((await fifth.getAttribute('aria-label')) ?? '').replace(/ \(.*\)$/, '');
    await expect(page.locator('.route-board-title')).toHaveText(fifthTitle);
    await expect(page.locator('.route-board-title a')).toBeVisible();
  });

  test('on a phone, the board sits below the map and steps with Previous / Next', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(stations(page).first()).toBeHidden();
    await hydrated(page, 'RouteMap');
    const before = await page.locator('.route-board-title').textContent();
    await page.getByRole('button', { name: 'Next project' }).click();
    await expect(page.locator('.route-board-title')).not.toHaveText(before ?? '');
    await page.getByRole('button', { name: 'Previous project' }).click();
    await expect(page.locator('.route-board-title')).toHaveText(before ?? '');
  });
});
