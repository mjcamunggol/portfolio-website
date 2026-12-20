// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';

// ADR-01: fully static output; Pages Functions live in /functions, outside Astro.
export default defineConfig({
  site: 'https://mjcamunggol.com',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [
    preact(),
    // FR-10 / FR-15: Studio never appears in the sitemap.
    sitemap({ filter: (page) => !new URL(page).pathname.startsWith('/studio') }),
  ],
});
