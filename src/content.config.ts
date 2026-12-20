/**
 * T-16: one data collection holding the whole portfolio document as a single entry.
 *
 * `portfolio.json` is one object, not a list of entries, so the parser wraps it as
 * `{ portfolio: … }` and the file loader stores it under the id "portfolio".
 * The schema is the shared v2 schema (NFR-07); `npm run check:data` has already run
 * before `astro build`, so a failure here means the two disagree.
 */
import { defineCollection } from 'astro:content';
import { file } from 'astro/loaders';
import { PortfolioSchema } from '../shared/schema.ts';

const PORTFOLIO_ENTRY_ID = 'portfolio';

const portfolio = defineCollection({
  loader: file('src/content/portfolio.json', {
    // The cast only satisfies the loader's type; `schema` below does the real validation.
    parser: (text) => ({ [PORTFOLIO_ENTRY_ID]: JSON.parse(text) as Record<string, unknown> }),
  }),
  schema: PortfolioSchema,
});

export const collections = { portfolio };
