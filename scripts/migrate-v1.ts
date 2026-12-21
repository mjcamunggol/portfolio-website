/**
 * T-11: migrate v1 content (legacy/data/portfolio-data.json) to schema v2
 * (src/content/portfolio.json), following the mapping in docs/02-srs.md §3.
 *
 * Usage: node scripts/migrate-v1.ts [--check]
 *   --check  validate and diff against the committed output without writing.
 *
 * Facts are copied unchanged; copy edits happen later (T-48) under the facts test (T-14).
 * Media paths are rewritten to their /public locations; T-12 moves the files with the same
 * `toPublicPath` mapping so the two never disagree.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PortfolioSchema,
  formatIssues,
  type Audience,
  type Media,
  type Portfolio,
} from '../shared/schema.ts';

// ── v1 shape (only the fields we read) ────────────────────────────────────────

interface V1Media {
  src: string;
  alt: string;
  poster?: string;
}
interface V1Project {
  id: string;
  slug: string;
  num: string;
  title: string;
  headline: string;
  category: string;
  featured: boolean;
  includeInResume: boolean;
  visible?: boolean;
  summary: string;
  resumeSummary?: string;
  tags: string[];
  githubUrl?: string;
  liveUrl?: string;
  role?: string;
  heroMedia?: V1Media | null;
  overview: string[];
  sections: { heading: string; body: string[]; media?: V1Media[] }[];
}
export interface V1Portfolio {
  lastUpdated: string;
  profile: {
    fullName: string;
    displayName: string;
    title: string;
    shortTitle: string;
    availability: { active: boolean; label: string };
    hero: {
      eyebrow?: string;
      lines: string[];
      subtitle: string;
      primaryCta?: { label: string; href: string };
      secondaryCta?: { label: string; href: string };
    };
    idBadge?: { photoUrl?: string; qrUrl?: string };
    contact: {
      location: string;
      email: string;
      phone?: string;
      showPhoneOnWebsite: boolean;
      website: string;
    };
    socials: { github?: string; linkedin?: string; viber?: string };
  };
  about: {
    sectionTitle: string;
    paragraphs: string[];
    currentlyExploring?: string;
    badges: string[];
    stats: { value: string; label: string }[];
  };
  education: Portfolio['education'];
  experience: Omit<Portfolio['experience'][number], 'audiences'>[];
  techMarquee: { label: string; src: string }[];
  skills: Omit<Portfolio['skills'][number], 'audiences'>[];
  projects: V1Project[];
  certifications: {
    id: string;
    title: string;
    issuer: string;
    pdfUrl: string;
    thumbUrl: string;
    verifyUrl?: string;
  }[];
  resumeConfig: {
    maxProjects: number;
    maxCerts: number;
    variants: Record<'engineering' | 'va', { label: string; headline: string; summary: string }>;
    additionalProjects: { title: string; summary: string }[];
  };
}

// ── Default tagging (owner reviews at T-15) ───────────────────────────────────

const BOTH: Audience[] = ['engineering', 'automation'];

/** Project category → audiences (SRS §3 mapping). */
const PROJECT_AUDIENCES: Record<string, Audience[]> = {
  'AI & Automation': BOTH,
  'Web & Cloud': BOTH,
  'Hardware & FPGA': ['engineering'],
  'CAD & Hardware': BOTH,
};

const SKILL_AUDIENCES: Record<string, Audience[]> = {
  'ai-automation': BOTH,
  'fullstack-cloud': BOTH,
  'embedded-hardware': ['engineering'],
  'design-operations': ['automation'],
};

const EXPERIENCE_AUDIENCES: Record<string, Audience[]> = {
  'csr-2024': ['automation'],
  'gocrayons-2019': BOTH,
};

const CERT_CATEGORIES: Record<string, string> = {
  'fpga-hdl': 'Hardware & Electronics',
  'semiconductor-diode': 'Hardware & Electronics',
  'linear-circuits': 'Hardware & Electronics',
  'intro-ai': 'AI & Data',
  'inferential-stats': 'AI & Data',
  'diff-eq': 'Mathematics',
  'vector-calculus': 'Mathematics',
  'matrix-algebra': 'Mathematics',
};

function lookup<T>(table: Record<string, T>, key: string, what: string): T {
  const value = table[key];
  if (value === undefined) {
    throw new Error(`No default ${what} for "${key}". Add it to the table in migrate-v1.ts.`);
  }
  return value;
}

// ── Paths and media ───────────────────────────────────────────────────────────

/** "Intro_to AI.PDF" → "intro-to-ai.pdf" */
export function kebabFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ext ? `${slug}.${ext}` : slug;
}

/** v1 relative asset path → v2 /public path. Shared with the T-12 file move. */
export function toPublicPath(v1Path: string): string {
  const clean = v1Path.replace(/^\.\//, '');
  const rules: [prefix: string, target: string][] = [
    ['certificate/thumbs/', '/certificates/thumbs/'],
    ['certificate/', '/certificates/'],
    ['techstack/', '/media/stack/'],
    ['pictures/', '/media/'],
  ];
  for (const [prefix, target] of rules) {
    if (clean.startsWith(prefix)) {
      const rest = clean.slice(prefix.length);
      if (rest.includes('/')) throw new Error(`Unexpected nested asset path: ${v1Path}`);
      return target + kebabFileName(rest);
    }
  }
  throw new Error(`Unmapped asset path: ${v1Path}`);
}

const VIDEO_EXT = /\.(mp4|webm|mov)$/i;

/**
 * v1 assets v2 cannot show as they are, uploaded on main on 2026-12-05 (after
 * T-12) and brought in when v2 merged main: a 2746 px JPEG, shown as a 1600 px
 * webp, and a PDF of seven screenshots, which v1 put in an <img> (so it never
 * displayed). Each screenshot is a webp of its own. The webp files were made
 * once from the originals in legacy/pictures (sharp, quality 80; 1600 px wide,
 * 900 px for phone screens).
 */
const REPLACED_MEDIA: Record<string, (m: V1Media) => Media[]> = {
  'pictures/IMG_2761.jpeg': (m) => [{ kind: 'image', src: '/media/img-2761.webp', alt: m.alt }],
  'pictures/The Forts staff dashboard.pdf': () =>
    (
      [
        [
          'forts-staff-sign-in',
          'Staff sign-in: a password step, then a 6-digit code sent by email',
        ],
        [
          'forts-staff-reservations',
          'Reservations tab: a month calendar of bookings beside the list of live reservations and event inquiries',
        ],
        [
          'forts-staff-booking-details',
          'One reservation opened: guest and stay details, payments, staff notes and the activity log',
        ],
        ['forts-staff-gatepass-scan', "Gatepass on a phone, ready to scan a guest's QR code"],
        [
          'forts-staff-gatepass-valid',
          'Gatepass result on a phone: the booking is valid, with the balance to collect and a headcount to admit',
        ],
        ['forts-staff-new-booking', 'Create Booking form for walk-in, phone and Facebook bookings'],
        [
          'forts-staff-users-roles',
          'Users and Roles: staff accounts, and the permissions each role turns on',
        ],
      ] as const
    ).map(([file, alt]): Media => ({ kind: 'image', src: `/media/${file}.webp`, alt })),
};

/** Public files made from a v1 file rather than copied: v2 path → v1 path (for T-12). */
export function derivedMedia(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [from, replace] of Object.entries(REPLACED_MEDIA)) {
    for (const m of replace({ src: from, alt: '' })) out.set(m.src, from);
  }
  return out;
}

function toMediaList(m: V1Media): Media[] {
  const replace = REPLACED_MEDIA[m.src.replace(/^\.\//, '')];
  return replace ? replace(m) : [toMedia(m)];
}

function toMedia(m: V1Media): Media {
  if (REPLACED_MEDIA[m.src.replace(/^\.\//, '')]) {
    const [only, ...rest] = toMediaList(m);
    if (!only || rest.length > 0) throw new Error(`${m.src} is not a single image.`);
    return only;
  }
  return {
    kind: VIDEO_EXT.test(m.src) ? 'video' : 'image',
    src: toPublicPath(m.src),
    alt: m.alt,
    ...(m.poster ? { poster: toPublicPath(m.poster) } : {}),
  };
}

/** Drop empty strings so optional fields are omitted rather than "". */
function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value && value.trim() ? ({ [key]: value } as Record<K, string>) : {};
}

// ── Migration ─────────────────────────────────────────────────────────────────

export function migrateV1(v1: V1Portfolio): unknown {
  const p = v1.profile;
  const ctas = [p.hero.primaryCta, p.hero.secondaryCta].filter(
    (c): c is { label: string; href: string } => Boolean(c),
  );

  return {
    schemaVersion: 2,
    lastUpdated: v1.lastUpdated,
    profile: {
      fullName: p.fullName,
      displayName: p.displayName,
      title: p.title,
      shortTitle: p.shortTitle,
      location: p.contact.location,
      availability: p.availability,
      intro: {
        ...optional('eyebrow', p.hero.eyebrow),
        headline: p.hero.lines.join(' '),
        subtitle: p.hero.subtitle,
        ctas,
      },
      ...(p.idBadge?.photoUrl
        ? { photo: toMedia({ src: p.idBadge.photoUrl, alt: `Portrait of ${p.displayName}` }) }
        : {}),
      ...(p.idBadge?.qrUrl
        ? {
            viberQr: toMedia({
              src: p.idBadge.qrUrl,
              alt: `QR code to message ${p.displayName} on Viber`,
            }),
          }
        : {}),
      contact: {
        email: p.contact.email,
        ...optional('phone', p.contact.phone),
        showPhone: p.contact.showPhoneOnWebsite,
        website: p.contact.website,
      },
      socials: {
        ...optional('github', p.socials.github),
        ...optional('linkedin', p.socials.linkedin),
        ...optional('viber', p.socials.viber),
      },
    },
    about: {
      title: v1.about.sectionTitle,
      paragraphs: v1.about.paragraphs,
      ...optional('currentlyExploring', v1.about.currentlyExploring),
      badges: v1.about.badges,
      stats: v1.about.stats,
    },
    education: v1.education,
    experience: v1.experience.map((e) => ({
      ...e,
      audiences: lookup(EXPERIENCE_AUDIENCES, e.id, 'experience audiences'),
    })),
    stack: v1.techMarquee.map((t) => ({
      id: kebabFileName(t.label.replace(/\+/g, 'p')), // "C / C++" → "c-cpp"
      label: t.label,
      icon: toPublicPath(t.src),
    })),
    skills: v1.skills.map((s) => ({
      ...s,
      audiences: lookup(SKILL_AUDIENCES, s.id, 'skill audiences'),
    })),
    projects: v1.projects.map((pr) => ({
      id: pr.id,
      slug: pr.slug,
      order: Number.parseInt(pr.num, 10),
      visible: pr.visible !== false,
      featured: pr.featured,
      title: pr.title,
      headline: pr.headline,
      category: pr.category,
      audiences: lookup(PROJECT_AUDIENCES, pr.category, 'project audiences'),
      ...optional('role', pr.role),
      summary: pr.summary,
      ...optional('resumeSummary', pr.resumeSummary),
      tags: pr.tags,
      links: { ...optional('github', pr.githubUrl), ...optional('live', pr.liveUrl) },
      ...(pr.heroMedia ? { heroMedia: toMedia(pr.heroMedia) } : {}),
      overview: pr.overview,
      sections: pr.sections.map((s) => ({
        heading: s.heading,
        body: s.body,
        ...(s.media?.length ? { media: s.media.flatMap(toMediaList) } : {}),
      })),
    })),
    certifications: v1.certifications.map((c) => ({
      id: c.id,
      title: c.title,
      issuer: c.issuer,
      category: lookup(CERT_CATEGORIES, c.id, 'certification category'),
      pdfUrl: toPublicPath(c.pdfUrl),
      thumbUrl: toPublicPath(c.thumbUrl),
      ...optional('verifyUrl', c.verifyUrl),
      featured: true,
    })),
    resume: {
      defaultVariant: 'engineering',
      maxProjects: v1.resumeConfig.maxProjects,
      maxCerts: v1.resumeConfig.maxCerts,
      variants: {
        engineering: {
          path: '/resume',
          ...v1.resumeConfig.variants.engineering,
          audience: 'engineering',
        },
        automation: {
          path: '/resume/va',
          ...v1.resumeConfig.variants.va,
          audience: 'automation',
        },
      },
      // The one v1 additional project (OCR scanner) is relevant to both tracks.
      additionalProjects: v1.resumeConfig.additionalProjects.map((a) => ({
        ...a,
        audiences: BOTH,
      })),
    },
  };
}

/** Canonical on-disk format, shared with Studio saves (API-07): 2-space JSON + newline. */
export function serialize(data: Portfolio): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

// ── CLI ───────────────────────────────────────────────────────────────────────

const SOURCE = 'legacy/data/portfolio-data.json';
const TARGET = 'src/content/portfolio.json';

function main(): void {
  const checkOnly = process.argv.includes('--check');
  const v1 = JSON.parse(readFileSync(SOURCE, 'utf8')) as V1Portfolio;
  const result = PortfolioSchema.safeParse(migrateV1(v1));
  if (!result.success) {
    console.error('Migrated content does not match schema v2:');
    for (const [path, message] of Object.entries(formatIssues(result.error))) {
      console.error(`  ${path}: ${message}`);
    }
    process.exit(1);
  }
  const output = serialize(result.data);

  if (checkOnly) {
    let current = '';
    try {
      current = readFileSync(TARGET, 'utf8');
    } catch {
      /* missing file is reported below */
    }
    if (current !== output) {
      console.error(`${TARGET} differs from a fresh migration of ${SOURCE}.`);
      process.exit(1);
    }
    console.log(`${TARGET} matches a fresh migration.`);
    return;
  }

  writeFileSync(TARGET, output, 'utf8');
  const d = result.data;
  console.log(
    `Wrote ${TARGET}: ${d.projects.length} projects, ${d.certifications.length} certifications, ` +
      `${d.skills.length} skill groups, ${d.experience.length} experience, ${d.education.length} education.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
