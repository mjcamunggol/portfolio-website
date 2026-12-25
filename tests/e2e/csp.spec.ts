import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';
import { hydrated } from './support/page-helpers.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const ROUTES = [
  '/',
  '/projects',
  ...data.projects.filter((p) => p.visible).map((p) => `/projects/${p.slug}`),
  '/resume',
  '/resume/va',
  '/privacy',
  '/404',
  '/studio',
];

/** Collect CSP violations the page reports, from the first byte on. */
async function watchViolations(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction('__cspViolation', (v: string) => seen.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const report = (window as unknown as { __cspViolation(v: string): void }).__cspViolation;
      report(
        `${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} (${e.sourceFile}:${e.lineNumber})`,
      );
    });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text()))
      seen.push(msg.text());
  });
  return seen;
}

test.describe('T-54 enforced CSP (NFR-04, SRS §6.2)', () => {
  for (const route of ROUTES) {
    test(`${route} loads with no CSP violations`, async ({ page }) => {
      const violations = await watchViolations(page);
      const res = await page.goto(route);
      expect(res?.headers()['content-security-policy']).toContain("script-src 'self'");
      await page.waitForLoadState('networkidle');
      expect(violations).toEqual([]);
    });
  }

  test('islands hydrate under the enforced policy', async ({ page }) => {
    const violations = await watchViolations(page);
    await page.goto('/');
    await hydrated(page, 'ChatWidget');
    await page.locator('#contact').scrollIntoViewIfNeeded();
    await hydrated(page, 'ContactForm');
    await page.goto('/projects');
    await hydrated(page, 'ProjectFilters');
    expect(violations).toEqual([]);
  });
});
