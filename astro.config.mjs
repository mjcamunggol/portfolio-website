// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';

// ADR-01: fully static output; Pages Functions live in /functions, outside Astro.
export default defineConfig({
  site: 'https://mjcamunggol.com',
  output: 'static',
  trailingSlash: 'never',
  // Stylesheets and scripts ship as files, never inline, so the CSP needs no
  // 'unsafe-inline' (NFR-04, T-54). The theme script is the one inline script,
  // allowed by its hash.
  build: { format: 'file', inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [
    preact(),
    // FR-10 / FR-15: Studio never appears in the sitemap.
    sitemap({ filter: (page) => !new URL(page).pathname.startsWith('/studio') }),
  ],
});
