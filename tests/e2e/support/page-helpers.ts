import type { Page } from '@playwright/test';

/**
 * T-50: for tests that only read a page's HTML across many routes. The Pages
 * runtime (`wrangler pages dev`) serves each request in about 0.4 s locally,
 * so loading every image, video poster and font per page made these loops
 * time out. Blocking everything but the document keeps them about the HTML.
 */
export async function documentsOnly(page: Page): Promise<void> {
  await page.route('**/*', (route) =>
    route.request().resourceType() === 'document' ? route.continue() : route.abort(),
  );
}

/** Wait until an island has hydrated (Astro drops its `ssr` attribute then). */
export async function hydrated(page: Page, component: string): Promise<void> {
  await page.waitForSelector(`astro-island[component-url*="${component}"]:not([ssr])`, {
    state: 'attached',
  });
}
