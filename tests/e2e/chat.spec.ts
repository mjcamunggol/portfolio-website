import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const email = data.profile.contact.email;

async function openChat(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ask the assistant' }).click();
  const dialog = page.getByRole('dialog', { name: 'Portfolio assistant' });
  await expect(dialog).toBeVisible();
  return dialog;
}

function mockChat(page: Page, status: number, body: unknown) {
  return page.route('**/api/chat', (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }),
  );
}

test.describe('T-44 chat widget (FR-08, NFR-02, API-01 mocked)', () => {
  test('opens as a labelled dialog, focuses the field, and Escape returns focus', async ({
    page,
  }) => {
    const dialog = await openChat(page);
    await expect(dialog.getByLabel('Your question')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ask the assistant' })).toBeFocused();
  });

  test('sends the question and renders the reply as text, with safe links only', async ({
    page,
  }) => {
    let sent: unknown;
    await page.route('**/api/chat', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            reply: 'She built **Tindahan POS**. See /projects. <img src=x onerror=alert(1)>',
          },
        }),
      });
    });
    const dialog = await openChat(page);
    await dialog.getByLabel('Your question').fill('What has she built?');
    await page.keyboard.press('Enter');

    const reply = dialog.locator('[data-role="assistant"]');
    await expect(reply).toContainText('She built Tindahan POS.');
    await expect(reply.locator('strong')).toHaveText('Tindahan POS');
    await expect(reply.locator('a[href="/projects"]')).toHaveCount(1);
    await expect(reply.locator('img')).toHaveCount(0);
    await expect(reply).toContainText('<img src=x onerror=alert(1)>');
    expect(sent).toEqual({ messages: [{ role: 'user', content: 'What has she built?' }] });
  });

  test('a suggestion asks straight away', async ({ page }) => {
    await mockChat(page, 200, { ok: true, data: { reply: 'Yes.' } });
    const dialog = await openChat(page);
    await dialog.getByRole('button', { name: /available for remote work/ }).click();
    await expect(dialog.locator('[data-role="user"]')).toContainText('available for remote work');
    await expect(dialog.locator('[data-role="assistant"]')).toHaveText(/Yes\./);
  });

  test('rate-limited: says when to retry and offers the email', async ({ page }) => {
    await mockChat(page, 429, {
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Too many', retryAfter: 300 },
    });
    const dialog = await openChat(page);
    await dialog.getByLabel('Your question').fill('Hi');
    await dialog.getByRole('button', { name: 'Send' }).click();
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText('Delayed.');
    await expect(alert).toContainText('about 5 minutes');
    await expect(alert.locator(`a[href="mailto:${email}"]`)).toHaveCount(1);
  });

  test('upstream error: not in service, with the email fallback', async ({ page }) => {
    await mockChat(page, 502, { ok: false, error: { code: 'UPSTREAM_ERROR', message: 'x' } });
    const dialog = await openChat(page);
    await dialog.getByLabel('Your question').fill('Hi');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.getByRole('alert')).toContainText("can't answer right now");
    await expect(dialog.getByRole('alert').locator(`a[href="mailto:${email}"]`)).toHaveCount(1);
  });

  test('offline: says so without calling the API', async ({ page, context }) => {
    let called = false;
    await page.route('**/api/chat', (route) => {
      called = true;
      return route.abort();
    });
    const dialog = await openChat(page);
    await context.setOffline(true);
    await dialog.getByLabel('Your question').fill('Hi');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.getByRole('alert')).toContainText('offline');
    expect(called).toBe(false);
    await context.setOffline(false);
  });

  test('is not on /studio', async ({ page }) => {
    await page.goto('/studio');
    await expect(page.locator('[data-chat]')).toHaveCount(0);
    await expect(page.locator('astro-island[component-url*="ChatWidget"]')).toHaveCount(0);
  });
});
