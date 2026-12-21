import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PortfolioSchema, collectPublicPaths, type Portfolio } from '../../shared/schema.ts';
import {
  derivedMedia,
  kebabFileName,
  migrateV1,
  serialize,
  toPublicPath,
  type V1Portfolio,
} from '../../scripts/migrate-v1.ts';

const V1_PATH = 'legacy/data/portfolio-data.json';

/** The fields listed in the signed-off T-48 copy edits, e.g. `projects.foodlink.summary`. */
function signedOffCopyPaths(): string[] {
  const doc = readFileSync('docs/t48-copy-edits.md', 'utf8');
  return [...doc.matchAll(/^## \d+\. `([^`]+)`/gm)].map((m) => m[1] ?? '');
}

/** Step into `key`: an object key, an array index, or an item's `slug` / `id`. */
function step(node: unknown, key: string): unknown {
  if (Array.isArray(node)) {
    if (/^\d+$/.test(key)) return node[Number(key)];
    return node.find(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        ((item as { slug?: unknown }).slug === key || (item as { id?: unknown }).id === key),
    );
  }
  return typeof node === 'object' && node !== null
    ? (node as Record<string, unknown>)[key]
    : undefined;
}

function getAt(root: unknown, path: string): unknown {
  return path.split('.').reduce(step, root);
}

function setAt(root: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  const parent = keys.reduce(step, root);
  if (Array.isArray(parent)) parent[Number(last)] = value;
  else if (typeof parent === 'object' && parent !== null) {
    (parent as Record<string, unknown>)[last] = value;
  }
}
const hasLegacy = existsSync(V1_PATH);

describe('T-11 path mapping', () => {
  it('kebab-cases file names and lowercases extensions', () => {
    expect(kebabFileName('intro_to_AI.pdf')).toBe('intro-to-ai.pdf');
    expect(kebabFileName('diode-pn Juntion and Metal Semiconductor Contact.pdf')).toBe(
      'diode-pn-juntion-and-metal-semiconductor-contact.pdf',
    );
    expect(kebabFileName('MC.PNG')).toBe('mc.png');
    expect(kebabFileName('2026-03-26-14-24-15.webp')).toBe('2026-03-26-14-24-15.webp');
  });

  it('maps each v1 asset folder to its /public folder', () => {
    expect(toPublicPath('./pictures/tpos-hero.mp4')).toBe('/media/tpos-hero.mp4');
    expect(toPublicPath('pictures/idpic.webp')).toBe('/media/idpic.webp');
    expect(toPublicPath('techstack/c.png')).toBe('/media/stack/c.png');
    expect(toPublicPath('certificate/linear circuits.pdf')).toBe(
      '/certificates/linear-circuits.pdf',
    );
    expect(toPublicPath('certificate/thumbs/fpga-hdl.webp')).toBe(
      '/certificates/thumbs/fpga-hdl.webp',
    );
  });

  it('refuses paths it does not know how to map', () => {
    expect(() => toPublicPath('images/x.png')).toThrow(/Unmapped/);
    expect(() => toPublicPath('pictures/sub/x.png')).toThrow(/nested/);
  });
});

describe.skipIf(!hasLegacy)('T-11 migration of the real v1 data', () => {
  const v1 = hasLegacy ? (JSON.parse(readFileSync(V1_PATH, 'utf8')) as V1Portfolio) : null;
  const parsed = v1 ? PortfolioSchema.safeParse(migrateV1(v1)) : null;
  const v2 = parsed?.success ? parsed.data : (null as unknown as Portfolio);

  it('produces a document that passes schema v2', () => {
    expect(parsed?.error?.issues).toBeUndefined();
    expect(parsed?.success).toBe(true);
  });

  it('matches the committed src/content/portfolio.json byte for byte, apart from signed-off copy edits', () => {
    // T-48: copy the owner signed off in docs/t48-copy-edits.md may differ from
    // the migration; every other byte must still match it.
    const committed = JSON.parse(readFileSync('src/content/portfolio.json', 'utf8')) as unknown;
    const expected = structuredClone(v2) as unknown;
    for (const path of signedOffCopyPaths()) {
      setAt(expected, path, getAt(committed, path));
    }
    expect(readFileSync('src/content/portfolio.json', 'utf8')).toBe(
      serialize(expected as Portfolio),
    );
  });

  it('keeps every collection complete', () => {
    expect(v2.projects).toHaveLength(v1!.projects.length);
    expect(v2.certifications).toHaveLength(v1!.certifications.length);
    expect(v2.education).toHaveLength(v1!.education.length);
    expect(v2.experience).toHaveLength(v1!.experience.length);
    expect(v2.skills).toHaveLength(v1!.skills.length);
    expect(v2.stack).toHaveLength(v1!.techMarquee.length);
  });

  it('keeps project order, featured flags and links', () => {
    v1!.projects.forEach((p, i) => {
      const n = v2.projects[i]!;
      expect(n.slug).toBe(p.slug);
      expect(n.order).toBe(Number(p.num));
      expect(n.featured).toBe(p.featured);
      expect(n.links.github ?? '').toBe(p.githubUrl ?? '');
      expect(n.links.live ?? '').toBe(p.liveUrl ?? '');
    });
  });

  it('references only media that exists in the v1 asset folders', () => {
    // Before T-12 moves the files, every mapped path must come from a real legacy file.
    const legacyDirs = ['pictures', 'techstack', 'certificate', 'certificate/thumbs'];
    const available = new Set(
      legacyDirs.flatMap((dir) =>
        readdirSync(`legacy/${dir}`, { withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => toPublicPath(`${dir}/${f.name}`)),
      ),
    );
    // Files made from a v1 file (derivedMedia) count when that v1 file exists.
    for (const [to, from] of derivedMedia()) {
      if (existsSync(`legacy/${from}`)) available.add(to);
    }
    const missing = collectPublicPaths(v2).filter((p) => !available.has(p));
    expect(missing).toEqual([]);
  });
});

describe('T-11 media v2 cannot show as uploaded (main, 2026-12-05)', () => {
  const v1 = JSON.parse(readFileSync(V1_PATH, 'utf8')) as V1Portfolio;
  const forts = PortfolioSchema.parse(migrateV1(v1)).projects.find(
    (p) => p.id === 'the-forts-resort',
  );

  it('shows the hero JPEG as a webp, keeping its alt text', () => {
    expect(forts?.heroMedia).toEqual({
      kind: 'image',
      src: '/media/img-2761.webp',
      alt: 'The Forts Riverside Resort Platform',
    });
  });

  it('turns the staff dashboard PDF into its seven screenshots, each with its own alt', () => {
    const media = forts?.sections.find((s) => s.heading === 'Staff and Admin Pages')?.media ?? [];
    expect(media).toHaveLength(7);
    expect(media.every((m) => m.kind === 'image' && m.src.endsWith('.webp'))).toBe(true);
    expect(new Set(media.map((m) => m.alt)).size).toBe(7);
  });

  it('ships every derived file, and each comes from a v1 file that exists', () => {
    for (const [to, from] of derivedMedia()) {
      expect(existsSync(`public${to}`), to).toBe(true);
      expect(existsSync(`legacy/${from}`), from).toBe(true);
    }
  });
});
