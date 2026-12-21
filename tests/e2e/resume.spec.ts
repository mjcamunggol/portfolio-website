import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PortfolioSchema, RESUME_VARIANTS } from '../../shared/schema.ts';
import { selectResume } from '../../src/lib/resume.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));

/** Pages in a PDF: count page objects, not the /Pages tree node. */
function pdfPages(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
}

for (const variant of RESUME_VARIANTS) {
  const model = selectResume(data, variant);

  test.describe(`T-33 ${model.path} (${variant}) without JS (FR-07)`, () => {
    test.use({ javaScriptEnabled: false });

    test('renders the selected resume from data', async ({ page }) => {
      const res = await page.goto(model.path);
      expect(res?.status()).toBe(200);
      const main = page.locator('main');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(model.fullName);
      await expect(main).toContainText(model.headline);
      await expect(main).toContainText(model.summary);
      await expect(main.locator(`a[href="mailto:${model.contact.email}"]`)).toHaveCount(1);
      for (const s of model.skills) await expect(main).toContainText(s.category);
      for (const e of model.experience) {
        await expect(main).toContainText(e.role);
        for (const b of e.bullets) await expect(main).toContainText(b);
      }
      const projects = main.locator('[data-resume-project]');
      await expect(projects).toHaveCount(model.projects.length);
      for (const [i, p] of model.projects.entries()) {
        await expect(projects.nth(i)).toHaveAttribute('data-resume-project', p.slug);
        await expect(projects.nth(i)).toContainText(p.summary);
      }
      for (const a of model.additionalProjects) await expect(main).toContainText(a.title);
      for (const e of model.education) await expect(main).toContainText(e.degree);
      for (const c of model.certifications) await expect(main).toContainText(c.title);
    });

    test('never shows the phone unless showPhone', async ({ page }) => {
      await page.goto(model.path);
      const phone = data.profile.contact.phone;
      if (phone && !data.profile.contact.showPhone) {
        await expect(page.locator('body')).not.toContainText(phone);
      }
    });

    test('links to the other variant and marks the current one', async ({ page }) => {
      await page.goto(model.path);
      const nav = page.getByRole('navigation', { name: 'Resume versions' });
      for (const other of RESUME_VARIANTS) {
        const path = data.resume.variants[other].path;
        await expect(nav.locator(`a[href="${path}"]`)).toHaveCount(1);
      }
      await expect(nav.locator('a[aria-current="page"]')).toHaveAttribute('href', model.path);
    });

    for (const format of ['A4', 'Letter'] as const) {
      test(`prints to at most 2 ${format} pages, without the site chrome`, async ({ page }) => {
        await page.goto(model.path);
        await page.emulateMedia({ media: 'print' });
        for (const selector of ['body > header', 'body > footer', '[data-print-hidden]']) {
          for (const el of await page.locator(selector).all()) await expect(el).toBeHidden();
        }
        const pdf = await page.pdf({ format, preferCSSPageSize: false });
        const pages = pdfPages(pdf);
        expect(pages).toBeGreaterThanOrEqual(1);
        expect(pages).toBeLessThanOrEqual(2);
      });
    }

    test('ships no JavaScript files', async ({ page }) => {
      await page.goto(model.path);
      await expect(
        page.locator('script[src]:not([src*="cloudflareinsights"]):not([src*="SiteHeader"])'),
      ).toHaveCount(0);
    });
  });
}
