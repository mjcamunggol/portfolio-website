import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PortfolioSchema } from '../../shared/schema.ts';
import { THEME_STORAGE_KEY } from '../../src/lib/theme.ts';
import { hydrated } from './support/page-helpers.ts';

/**
 * T-51 / NFR-02: axe on every public route, in both themes, plus the states
 * an island opens. Zero serious or critical violations (WCAG 2.2 AA tags).
 */
const data = PortfolioSchema.parse(JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')));

const ROUTES = [
  '/',
  '/projects',
  ...data.projects.filter((p) => p.visible).map((p) => `/projects/${p.slug}`),
  '/resume',
  '/resume/va',
  '/privacy',
  '/404',
];

const THEMES = ['light', 'dark'] as const;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function useTheme(page: Page, theme: (typeof THEMES)[number]) {
  await page.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        // storage blocked: the system theme applies
      }
    },
    [THEME_STORAGE_KEY, theme] as const,
  );
}

async function expectNoSeriousViolations(page: Page, label: string) {
  // Measure the settled page, not a fade-in halfway through (contrast would read low).
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
    }));
  expect(serious, label).toEqual([]);
}

for (const theme of THEMES) {
  test.describe(`T-51 axe, ${theme} theme (NFR-02)`, () => {
    test.beforeEach(async ({ page }) => {
      await useTheme(page, theme);
      // The route map's motion would put axe mid-animation; the result is the same picture.
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    for (const route of ROUTES) {
      test(route, async ({ page }) => {
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page, `${route} (${theme})`);
      });
    }

    test('chat dialog open', async ({ page }) => {
      await page.goto('/');
      await hydrated(page, 'ChatWidget');
      await page.getByRole('button', { name: 'Ask the assistant' }).click();
      await expect(page.getByRole('dialog', { name: 'Portfolio assistant' })).toBeVisible();
      await expectNoSeriousViolations(page, `chat dialog (${theme})`);
    });

    // The build has no Turnstile site key, so the form fails closed to its email
    // fallback; the form's own error states are covered by contact.spec.ts.
    test('contact section after hydration', async ({ page }) => {
      await page.goto('/#contact');
      await hydrated(page, 'ContactForm');
      await expectNoSeriousViolations(page, `contact section (${theme})`);
    });

    test('studio sign-in', async ({ page }) => {
      await page.goto('/studio');
      await expectNoSeriousViolations(page, `studio (${theme})`);
    });
  });
}
