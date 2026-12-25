import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));

test.describe('T-34 /privacy (FR-16, NFR-03)', () => {
  test.use({ javaScriptEnabled: false });

  test.beforeEach(async ({ page }) => {
    const res = await page.goto('/privacy');
    expect(res?.status()).toBe(200);
  });

  test('has one h1, an effective date and the owner contact from content', async ({ page }) => {
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main time[datetime]').first()).toHaveAttribute(
      'datetime',
      /^\d{4}-\d{2}-\d{2}$/,
    );
    await expect(
      page.locator(`main a[href="mailto:${data.profile.contact.email}"]`).first(),
    ).toBeVisible();
    await expect(page.locator('main')).toContainText(data.profile.fullName);
  });

  const disclosures: [string, RegExp][] = [
    ['Web Analytics', /Cloudflare Web Analytics/],
    ['analytics sets no cookies', /does not use cookies/i],
    ['chat goes to Gemini', /Gemini/],
    ['the free tier may use chat data', /improve Google/i],
    ['human review on the free tier', /human reviewers/i],
    ['chat text is not stored', /not stored/i],
    ['contact email via Gmail', /Gmail/],
    ['no confirmation email', /no confirmation email/i],
    ['Turnstile', /Turnstile/],
    ['hashed IP rate-limit records', /hash(ed)? of your IP/i],
    ['rate-limit records deleted within 24 hours', /within 24 hours/i],
    ['theme in localStorage', /localStorage/],
    ['the Studio cookie is owner-only', /Studio/],
    ['the Data Privacy Act', /Republic Act No\. 10173/],
  ];
  for (const [label, pattern] of disclosures) {
    test(`discloses ${label}`, async ({ page }) => {
      await expect(page.locator('main')).toContainText(pattern);
    });
  }

  test('drops the v1 statements that are no longer true', async ({ page }) => {
    const main = page.locator('main');
    await expect(main).not.toContainText(/confirmation receipt/i);
    await expect(main).not.toContainText(/Google Fonts|cdnjs|Three\.js/);
    await expect(main).not.toContainText(/ephemeral worker memory/i);
  });

  test('is linked from the footer and ships no JavaScript files', async ({ page }) => {
    await expect(page.locator('footer a[href="/privacy"]')).toHaveCount(1);
    await expect(
      page.locator('script[src]:not([src*="cloudflareinsights"]):not([src*="SiteHeader"])'),
    ).toHaveCount(0);
  });
});

test.describe('T-34 404 page (FR-18)', () => {
  test.use({ javaScriptEnabled: false });

  test('an unknown route returns 404 with this page', async ({ page }) => {
    const res = await page.goto('/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toHaveCount(1);
    const main = page.locator('main');
    await expect(main.locator('a[href="/"]')).toHaveCount(1);
    await expect(main.locator('a[href="/projects"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });
});
