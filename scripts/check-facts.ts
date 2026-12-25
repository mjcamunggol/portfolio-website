/**
 * T-14 / FR-17 / T-TEST-03: the facts-preserved check between v1 and v2 (PRD §5).
 *
 * Extracts the fact fields listed in SRS §3 from legacy/data/portfolio-data.json and from
 * src/content/portfolio.json and compares them. Copy may change; these fields may not, unless
 * scripts/migration-allowlist.json records the exact difference with a reason.
 *
 * Facts are keyed by item id, not array index, so reordering is not a change. Tags and stat
 * values compare as sets for the same reason. An empty v1 string counts as absent, matching
 * the migration. v1 asset paths go through `toPublicPath` first: the move to /public is the
 * documented mapping, not a change of fact.
 *
 * Usage: node scripts/check-facts.ts
 * Prints one "fact.path: reason" line per problem and exits 1 if there are any.
 * Runs until legacy/ is deleted at T-63.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PortfolioSchema, formatIssues, type Portfolio } from '../shared/schema.ts';
import { toPublicPath, type V1Portfolio } from './migrate-v1.ts';

export type FactValue = string | boolean | string[] | null;
export type Facts = Map<string, FactValue>;

export interface FactDiff {
  path: string;
  v1: FactValue;
  v2: FactValue;
}

export interface Problem {
  at: string;
  message: string;
}

// ── Extraction ────────────────────────────────────────────────────────────────

const text = (value: string | undefined): string | null =>
  value !== undefined && value.trim() !== '' ? value : null;

const set = (values: string[]): string[] => [...values].sort();

interface Common {
  fullName: string;
  location: string;
  email: string;
  phone: string | undefined;
  showPhone: boolean;
  website: string;
  socials: {
    github?: string | undefined;
    linkedin?: string | undefined;
    viber?: string | undefined;
  };
  stats: { value: string }[];
  education: { id: string; institution: string; degree: string; period: string }[];
  experience: { id: string; company: string; role: string; period: string }[];
  projects: {
    id: string;
    slug: string;
    title: string;
    role: string | undefined;
    tags: string[];
    github: string | undefined;
    live: string | undefined;
  }[];
  certifications: {
    id: string;
    title: string;
    issuer: string;
    verifyUrl?: string | undefined;
    pdfUrl: string;
  }[];
}

/** Both versions reduce to the same shape, so one function names every fact. */
function toFacts(c: Common): Facts {
  const f: Facts = new Map();
  f.set('profile.fullName', text(c.fullName));
  f.set('profile.location', text(c.location));
  f.set('profile.contact.email', text(c.email));
  f.set('profile.contact.phone', text(c.phone));
  f.set('profile.contact.showPhone', c.showPhone);
  f.set('profile.contact.website', text(c.website));
  for (const key of ['github', 'linkedin', 'viber'] as const) {
    f.set(`profile.socials.${key}`, text(c.socials[key]));
  }
  f.set('about.stats.values', set(c.stats.map((s) => s.value)));
  for (const e of c.education) {
    f.set(`education[${e.id}].institution`, text(e.institution));
    f.set(`education[${e.id}].degree`, text(e.degree));
    f.set(`education[${e.id}].period`, text(e.period));
  }
  for (const e of c.experience) {
    f.set(`experience[${e.id}].company`, text(e.company));
    f.set(`experience[${e.id}].role`, text(e.role));
    f.set(`experience[${e.id}].period`, text(e.period));
  }
  for (const p of c.projects) {
    f.set(`projects[${p.id}].slug`, text(p.slug));
    f.set(`projects[${p.id}].title`, text(p.title));
    f.set(`projects[${p.id}].role`, text(p.role));
    f.set(`projects[${p.id}].tags`, set(p.tags));
    f.set(`projects[${p.id}].links.github`, text(p.github));
    f.set(`projects[${p.id}].links.live`, text(p.live));
  }
  for (const cert of c.certifications) {
    f.set(`certifications[${cert.id}].title`, text(cert.title));
    f.set(`certifications[${cert.id}].issuer`, text(cert.issuer));
    f.set(`certifications[${cert.id}].verifyUrl`, text(cert.verifyUrl));
    f.set(`certifications[${cert.id}].pdfUrl`, text(cert.pdfUrl));
  }
  return f;
}

export function extractV1Facts(v1: V1Portfolio): Facts {
  const p = v1.profile;
  return toFacts({
    fullName: p.fullName,
    location: p.contact.location,
    email: p.contact.email,
    phone: p.contact.phone,
    showPhone: p.contact.showPhoneOnWebsite,
    website: p.contact.website,
    socials: p.socials,
    stats: v1.about.stats,
    education: v1.education,
    experience: v1.experience,
    projects: v1.projects.map((pr) => ({
      id: pr.id,
      slug: pr.slug,
      title: pr.title,
      role: pr.role,
      tags: pr.tags,
      github: pr.githubUrl,
      live: pr.liveUrl,
    })),
    certifications: v1.certifications.map((c) => ({
      ...c,
      pdfUrl: toPublicPath(c.pdfUrl),
    })),
  });
}

export function extractV2Facts(v2: Portfolio): Facts {
  const p = v2.profile;
  return toFacts({
    fullName: p.fullName,
    location: p.location,
    email: p.contact.email,
    phone: p.contact.phone,
    showPhone: p.contact.showPhone,
    website: p.contact.website,
    socials: p.socials,
    stats: v2.about.stats,
    education: v2.education,
    experience: v2.experience,
    projects: v2.projects.map((pr) => ({
      id: pr.id,
      slug: pr.slug,
      title: pr.title,
      role: pr.role,
      tags: pr.tags,
      github: pr.links.github,
      live: pr.links.live,
    })),
    certifications: v2.certifications,
  });
}

// ── Comparison ────────────────────────────────────────────────────────────────

const same = (a: FactValue | undefined, b: FactValue | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Every fact whose value differs, v1 order first, then facts only v2 has. */
export function diffFacts(v1: Facts, v2: Facts): FactDiff[] {
  const paths = [...new Set([...v1.keys(), ...v2.keys()])];
  return paths
    .filter((path) => !same(v1.get(path), v2.get(path)))
    .map((path) => ({ path, v1: v1.get(path) ?? null, v2: v2.get(path) ?? null }));
}

// ── Allowlist ─────────────────────────────────────────────────────────────────

const Value = z.union([z.string(), z.boolean(), z.array(z.string()), z.null()]);
const AllowEntrySchema = z.strictObject({
  path: z.string().min(1),
  from: Value,
  to: Value,
  reason: z.string().trim().min(1, 'A reason is required.'),
});
const AllowlistSchema = z.strictObject({ entries: z.array(AllowEntrySchema) });

export type AllowEntry = z.infer<typeof AllowEntrySchema>;

/** Throws with "json.path: reason" lines if the allowlist is malformed. */
export function parseAllowlist(raw: unknown): AllowEntry[] {
  const result = AllowlistSchema.safeParse(raw);
  if (!result.success) {
    const lines = Object.entries(formatIssues(result.error)).map(([at, m]) => `${at}: ${m}`);
    throw new Error(`Invalid migration allowlist:\n  ${lines.join('\n  ')}`);
  }
  return result.data.entries;
}

const show = (value: FactValue): string => (value === null ? '(absent)' : JSON.stringify(value));

/**
 * Differences not covered by an allowlist entry with the same path, `from` and `to`,
 * then entries that cover nothing (stale entries would hide a later change of the same fact).
 */
export function checkFacts(v1: V1Portfolio, v2: Portfolio, allow: AllowEntry[]): Problem[] {
  const used = new Set<number>();
  const problems: Problem[] = [];

  for (const d of diffFacts(extractV1Facts(v1), extractV2Facts(v2))) {
    const index = allow.findIndex(
      (a, i) => !used.has(i) && a.path === d.path && same(a.from, d.v1) && same(a.to, d.v2),
    );
    if (index >= 0) {
      used.add(index);
      continue;
    }
    problems.push({
      at: d.path,
      message: `Fact changed: v1 ${show(d.v1)}, v2 ${show(d.v2)}. Restore it, or add it to the migration allowlist with a reason.`,
    });
  }

  allow.forEach((a, i) => {
    if (!used.has(i)) {
      problems.push({
        at: `migration-allowlist[${i}]`,
        message: `Stale entry for ${a.path}: no difference from ${show(a.from)} to ${show(a.to)}. Remove or correct it.`,
      });
    }
  });

  return problems;
}

// ── CLI ───────────────────────────────────────────────────────────────────────

const V1_FILE = 'legacy/data/portfolio-data.json';
const V2_FILE = 'src/content/portfolio.json';
const ALLOWLIST_FILE = 'scripts/migration-allowlist.json';

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`${file}: cannot be read as JSON (${(err as Error).message})`);
    process.exit(1);
  }
}

function main(): void {
  const v1 = readJson(V1_FILE) as V1Portfolio;
  const parsed = PortfolioSchema.safeParse(readJson(V2_FILE));
  if (!parsed.success) {
    console.error(`${V2_FILE}: does not pass schema v2. Run npm run check:data for details.`);
    process.exit(1);
  }

  let allow: AllowEntry[];
  try {
    allow = parseAllowlist(readJson(ALLOWLIST_FILE));
  } catch (err) {
    console.error(`${ALLOWLIST_FILE}: ${(err as Error).message}`);
    process.exit(1);
  }

  const problems = checkFacts(v1, parsed.data, allow);
  if (problems.length) {
    console.error(`Facts check: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p.at}: ${p.message}`);
    process.exit(1);
  }
  const count = extractV1Facts(v1).size;
  console.log(
    `Facts check: all ${count} v1 fact fields preserved in ${V2_FILE}` +
      (allow.length ? ` (${allow.length} allowlisted difference(s)).` : '.'),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
