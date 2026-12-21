import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const email = data.profile.contact.email;

/** Cloudflare's documented always-pass test site key: never a real key. */
const TEST_SITE_KEY = '1x00000000000000000000AA';
const EMPTY_KEY = '&quot;siteKey&quot;:[0,&quot;&quot;]';

/** Local builds have no site key; give the page one and stand in for Turnstile. */
async function withTurnstile(page: Page, { tokenDelayMs = 10 } = {}) {
  let rendered = 0;
  await page.exposeFunction('__turnstileRendered', () => {
    rendered += 1;
  });
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      // Like the real widget: a token after render, and a fresh one after reset().
      body: `(() => {
        let opts;
        const issue = () => setTimeout(() => opts.callback('test-token'), ${tokenDelayMs});
        window.turnstile = {
          render(el, o) {
            opts = o;
            window.__turnstileRendered();
            el.textContent = 'Bot check';
            issue();
            return 'w1';
          },
          reset() {
            if (opts) issue();
          },
        };
      })();`,
    }),
  );
  await page.route('**/', async (route) => {
    const res = await route.fetch();
    const html = await res.text();
    expect(html).toContain(EMPTY_KEY);
    await route.fulfill({
      response: res,
      body: html.replace(EMPTY_KEY, `&quot;siteKey&quot;:[0,&quot;${TEST_SITE_KEY}&quot;]`),
    });
  });
  return { rendered: () => rendered };
}

async function openForm(page: Page) {
  await page.goto('/#contact');
  const form = page.getByRole('form', { name: 'Send a message' });
  await expect(form).toBeVisible();
  return form;
}

async function fill(page: Page) {
  await page.getByLabel('Name', { exact: true }).fill('Ana Cruz');
  await page.getByLabel('Email', { exact: true }).fill('ana@example.com');
  await page.getByLabel('Subject', { exact: true }).fill('Automation help');
  await page.getByLabel('Message', { exact: true }).fill('Can you automate our weekly report?');
}

function mockContact(page: Page, status: number, body: unknown) {
  let sent: unknown;
  return page
    .route('**/api/contact', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    })
    .then(() => () => sent);
}

test.describe('T-45 contact form (FR-09, NFR-02, API-02 mocked)', () => {
  test('without a site key the form fails closed and offers the email', async ({ page }) => {
    await page.goto('/#contact');
    const notice = page.locator('[data-contact-form]');
    await expect(notice).toContainText("The form isn't available right now");
    await expect(notice.locator(`a[href="mailto:${email}"]`)).toHaveCount(1);
  });

  test('loads Turnstile only once someone focuses the form', async ({ page }) => {
    const turnstile = await withTurnstile(page);
    await openForm(page);
    expect(turnstile.rendered()).toBe(0);
    await page.getByLabel('Name', { exact: true }).focus();
    await expect(page.locator('[data-bot-check]')).toHaveText('Bot check');
    expect(turnstile.rendered()).toBe(1);
  });

  test('shows field errors next to each field and moves focus to the first', async ({ page }) => {
    await withTurnstile(page);
    const form = await openForm(page);
    await page.getByLabel('Email', { exact: true }).fill('nope');
    await form.getByRole('button', { name: 'Send message' }).click();
    const name = page.getByLabel('Name', { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription('Enter your name.');
    await expect(page.getByLabel('Email', { exact: true })).toHaveAccessibleDescription(
      'Enter an email address like name@example.com.',
    );
    await expect(page.getByLabel('Message', { exact: true })).toHaveAccessibleDescription(
      'Write at least 10 characters.',
    );
  });

  test('sends and shows the reference ID', async ({ page }) => {
    await withTurnstile(page);
    const sent = await mockContact(page, 200, {
      ok: true,
      data: { referenceId: 'MC-20261221-ABC123' },
    });
    const form = await openForm(page);
    await fill(page);
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('[data-reference-id]')).toHaveText('MC-20261221-ABC123');
    await expect(page.getByRole('heading', { name: 'Message sent' })).toBeFocused();
    expect(sent()).toEqual({
      name: 'Ana Cruz',
      email: 'ana@example.com',
      subject: 'Automation help',
      message: 'Can you automate our weekly report?',
      company: '',
      turnstileToken: 'test-token',
    });
  });

  test('server field errors land on their fields', async ({ page }) => {
    await withTurnstile(page);
    await mockContact(page, 422, {
      ok: false,
      error: { code: 'VALIDATION_FAILED', message: 'x', fields: { email: 'Invalid email' } },
    });
    const form = await openForm(page);
    await fill(page);
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByLabel('Email', { exact: true })).toHaveAccessibleDescription(
      'Invalid email.',
    );
  });

  test('rate-limited: says when to retry, keeps the text, offers the email', async ({ page }) => {
    await withTurnstile(page);
    await mockContact(page, 429, {
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'x', retryAfter: 1800 },
    });
    const form = await openForm(page);
    await fill(page);
    await form.getByRole('button', { name: 'Send message' }).click();
    const alert = form.getByRole('alert');
    await expect(alert).toContainText('Delayed.');
    await expect(alert).toContainText('about 30 minutes');
    await expect(alert.locator(`a[href="mailto:${email}"]`)).toHaveCount(1);
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
      'Can you automate our weekly report?',
    );
  });

  test('upstream and bot-check failures say what happened', async ({ page }) => {
    await withTurnstile(page);
    let code = 'UPSTREAM_ERROR';
    await page.route('**/api/contact', (route) =>
      route.fulfill({
        status: code === 'UPSTREAM_ERROR' ? 502 : 403,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: { code, message: 'x' } }),
      }),
    );
    const form = await openForm(page);
    await fill(page);
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(form.getByRole('alert')).toContainText("couldn't be sent");

    code = 'BOT_CHECK_FAILED';
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(form.getByRole('alert')).toContainText("bot check didn't go through");
  });

  test('links to the privacy page', async ({ page }) => {
    await withTurnstile(page);
    const form = await openForm(page);
    await expect(form.locator('a[href="/privacy"]')).toHaveCount(1);
  });
});
