/**
 * T-13 / FR-17: validate src/content/portfolio.json.
 *
 * Checks, in order: the file is JSON, it passes schema v2 (including unique ids, slugs and
 * `order`, see `PortfolioSchema`), and every media path it references exists under public/
 * with exactly that spelling (Cloudflare Pages is case-sensitive even where the disk is not).
 *
 * Usage: node scripts/check-data.ts [file]   (default src/content/portfolio.json)
 * Prints one "json.path: reason" line per problem and exits 1 if there are any.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PortfolioSchema, collectPublicRefs, formatIssues } from '../shared/schema.ts';

export interface Problem {
  at: string;
  message: string;
}

/** Validate raw file text. `exists` answers whether a /public path is a real file. */
export function checkData(raw: string, exists: (publicPath: string) => boolean): Problem[] {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    return [{ at: '(root)', message: `Not valid JSON: ${(err as Error).message}` }];
  }

  const result = PortfolioSchema.safeParse(json);
  if (!result.success) {
    return Object.entries(formatIssues(result.error)).map(([at, message]) => ({ at, message }));
  }

  return collectPublicRefs(result.data)
    .filter((ref) => !exists(ref.path))
    .map((ref) => ({ at: ref.at, message: `File not found: public${ref.path}` }));
}

/** Case-exact file lookup under a root directory, caching directory listings. */
export function publicFileChecker(root: string): (publicPath: string) => boolean {
  const listings = new Map<string, Set<string> | null>();
  const list = (dir: string): Set<string> | null => {
    if (!listings.has(dir)) {
      try {
        listings.set(dir, new Set(readdirSync(dir)));
      } catch {
        listings.set(dir, null);
      }
    }
    return listings.get(dir) ?? null;
  };

  return (publicPath) => {
    const segments = publicPath.split('/').filter(Boolean);
    if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) return false;
    let dir = root;
    for (const segment of segments) {
      if (!list(dir)?.has(segment)) return false;
      dir = join(dir, segment);
    }
    return statSync(dir).isFile();
  };
}

function main(): void {
  const file = process.argv[2] ?? 'src/content/portfolio.json';
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    console.error(`${file}: cannot be read`);
    process.exit(1);
  }

  const problems = checkData(raw, publicFileChecker('public'));
  if (problems.length) {
    console.error(`${file}: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p.at}: ${p.message}`);
    process.exit(1);
  }
  console.log(`${file}: valid (schema v2, unique ids/slugs/order, all media present).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
