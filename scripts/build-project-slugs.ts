/**
 * T-28 / API-09: write the slugs of the visible projects to
 * functions/_generated/project-slugs.json, so the legacy `/project?slug=`
 * redirect knows which slugs have a page. Functions may not import src/
 * (AGENTS.md), so the list is built here, like the chat context (ADR-11).
 *
 * Hidden projects are left out: they have no /projects/<slug> page.
 *
 * Usage: node scripts/build-project-slugs.ts [in] [out]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PortfolioSchema, type Portfolio } from '../shared/schema.ts';

export interface ProjectSlugs {
  slugs: string[];
}

export function buildProjectSlugs(data: Portfolio): ProjectSlugs {
  return { slugs: data.projects.filter((p) => p.visible).map((p) => p.slug) };
}

function main(): void {
  const input = process.argv[2] ?? 'src/content/portfolio.json';
  const output = process.argv[3] ?? 'functions/_generated/project-slugs.json';

  const parsed = PortfolioSchema.safeParse(JSON.parse(readFileSync(input, 'utf8')));
  if (!parsed.success) {
    console.error(`${input}: not valid schema v2. Run npm run check:data for details.`);
    process.exit(1);
  }

  const result = buildProjectSlugs(parsed.data);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  console.log(`${output}: ${result.slugs.length} visible project slugs.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
