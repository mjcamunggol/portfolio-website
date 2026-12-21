import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';

const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));
const featured = data.projects
  .filter((p) => p.visible && p.featured)
  .sort((a, b) => a.order - b.order);

const SECTIONS = [
  'intro',
  'about',
  'experience',
  'education',
  'skills',
  'projects',
  'certifications',
  'contact',
] as const;

test.describe('T-31 home page from data, without JS (FR-01 to FR-03, FR-06)', () => {
  test.use({ javaScriptEnabled: false });

  test.beforeEach(async ({ page }) => {
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
  });

  test('has the landmarks, one h1 and a heading per section', async ({ page }) => {
    await expect(page.locator('body > header')).toHaveCount(1);
    await expect(page.locator('body > main')).toHaveCount(1);
    await expect(page.locator('body > footer')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(1);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(data.profile.fullName);
    for (const id of SECTIONS) {
      const section = page.locator(`main > section#${id}`);
      await expect(section, id).toHaveCount(1);
      if (id !== 'intro') {
        // One section heading (inside the panel head since T-42), and it labels the section.
        const heading = section.locator(':scope > h2, :scope > .panel-head > h2');
        await expect(heading, id).toHaveCount(1);
        const labelledBy = await section.getAttribute('aria-labelledby');
        expect(labelledBy, id).toBeTruthy();
        await expect(heading, id).toHaveAttribute('id', labelledBy ?? '');
      }
    }
  });

  test('every main nav anchor points at a section that exists', async ({ page }) => {
    const hrefs = await page
      .getByRole('navigation', { name: 'Main' })
      .locator('a[href^="/#"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) await expect(page.locator(href.slice(1)), href).toHaveCount(1);
  });

  test('renders the intro, about, experience, education and skills from data', async ({ page }) => {
    const main = page.locator('main');
    await expect(main).toContainText(data.profile.intro.headline);
    await expect(main).toContainText(data.profile.intro.subtitle);
    await expect(main).toContainText(data.about.paragraphs[0] ?? '');
    for (const e of data.experience) {
      await expect(page.locator('#experience')).toContainText(e.role);
      await expect(page.locator('#experience')).toContainText(e.company);
    }
    for (const e of data.education) {
      await expect(page.locator('#education')).toContainText(e.degree);
    }
    for (const g of data.skills) {
      await expect(page.locator('#skills')).toContainText(g.category);
    }
    for (const s of data.stack) {
      await expect(page.locator('#skills')).toContainText(s.label);
    }
  });

  test('shows the featured projects in order, linking to their pages', async ({ page }) => {
    const links = page.locator('#projects article h3 a');
    await expect(links).toHaveCount(featured.length);
    for (const [i, p] of featured.entries()) {
      await expect(links.nth(i)).toHaveText(p.title);
      await expect(links.nth(i)).toHaveAttribute('href', `/projects/${p.slug}`);
    }
    await expect(page.locator('#projects a[href="/projects"]')).toHaveCount(1);
  });

  test('shows each audience on projects, skills and experience (FR-03)', async ({ page }) => {
    const tagged = page.locator('[data-audiences]');
    const expected = featured.length + data.skills.length + data.experience.length;
    await expect(tagged).toHaveCount(expected);
  });

  test('keeps every certificate reachable but collapsed (FR-06)', async ({ page }) => {
    const section = page.locator('#certifications');
    const details = section.locator('details');
    expect(await details.count()).toBeGreaterThan(0);
    for (const d of await details.all()) await expect(d).not.toHaveAttribute('open');
    for (const c of data.certifications) {
      await expect(section.locator(`a[href="${c.pdfUrl}"]`), c.id).toHaveCount(1);
      if (c.verifyUrl) {
        await expect(section.locator(`a[href="${c.verifyUrl}"]`), c.id).toHaveCount(1);
      }
    }
    for (const img of await section.locator('img').all()) {
      await expect(img).toHaveAttribute('loading', 'lazy');
    }
  });

  test('drives both availability spots from profile.availability (FR-02)', async ({ page }) => {
    const intro = page.locator('#intro [data-availability]');
    const contact = page.locator('#contact [data-availability]');
    if (data.profile.availability.active) {
      await expect(intro).toHaveText(data.profile.availability.label);
      await expect(contact).toHaveText(data.profile.availability.label);
    } else {
      await expect(intro).toHaveCount(0);
      await expect(contact).not.toContainText(data.profile.availability.label);
      await expect(contact).toHaveCount(1);
    }
  });

  test('lists contact details, hiding the phone unless showPhone', async ({ page }) => {
    const contact = page.locator('#contact');
    await expect(contact.locator(`a[href="mailto:${data.profile.contact.email}"]`)).toHaveCount(1);
    if (data.profile.contact.phone && !data.profile.contact.showPhone) {
      await expect(page.locator('body')).not.toContainText(data.profile.contact.phone);
    }
  });

  test('every image has a size and alt text; below-the-fold ones are lazy', async ({ page }) => {
    for (const img of await page.locator('img').all()) {
      await expect(img).toHaveAttribute('width', /^\d+$/);
      await expect(img).toHaveAttribute('height', /^\d+$/);
      expect(await img.getAttribute('alt')).not.toBeNull();
    }
    for (const img of await page.locator('main > section:not(#intro) img').all()) {
      await expect(img).toHaveAttribute('loading', 'lazy');
    }
  });

  test('never links to /studio and links Privacy from the footer', async ({ page }) => {
    await expect(page.locator('a[href^="/studio"]')).toHaveCount(0);
    await expect(page.locator('footer a[href="/privacy"]')).toHaveCount(1);
  });

  test('ships no JavaScript files', async ({ page }) => {
    // The only script on public pages is the header's theme toggle (FR-14, T-42);
    // islands arrive at T-43 to T-45 with their own checks.
    await expect(
      page.locator('script[src]:not([src*="cloudflareinsights"]):not([src*="SiteHeader"])'),
    ).toHaveCount(0);
  });
});
