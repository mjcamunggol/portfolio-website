/**
 * Portfolio content schema v2 (SRS §3, FR-17).
 *
 * The single source of truth for the shape of src/content/portfolio.json.
 * Used by the Astro build, Pages Functions (Studio save validation), scripts and tests.
 * Must not import anything from src/ or functions/ (AGENTS.md import boundaries).
 */
import { z } from 'zod';
import { AUDIENCES } from './audiences.ts';

// ── Primitives ────────────────────────────────────────────────────────────────

export { AUDIENCES };
export const Audience = z.enum(AUDIENCES);
export type Audience = z.infer<typeof Audience>;

/** Lowercase kebab-case identifier, also used for URL slugs. */
export const Id = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Must be lowercase kebab-case (a-z, 0-9, -)');

const Text = z.string().trim().min(1, 'Must not be empty');

/** A path served from /public: lowercase, no spaces, starting with "/". */
export const PublicPath = z
  .string()
  .regex(
    /^\/[a-z0-9][a-z0-9/._-]*$/,
    'Must be a /public path: lowercase, no spaces, starting with "/"',
  )
  .refine(
    (p) =>
      !p
        .split('/')
        .slice(1)
        .some((seg) => seg === '' || seg === '.' || seg === '..'),
    'Must not contain empty, "." or ".." segments',
  );

const HttpsUrl = z.url({ protocol: /^https$/, error: 'Must be an https:// URL' });

/** In-page anchor (#contact), site path (/projects) or absolute https URL. */
const Href = z.union([
  z.string().regex(/^#[a-z0-9-]+$/, 'Anchor must look like #section-id'),
  z.string().regex(/^\/[a-z0-9/._?=&-]*$/, 'Path must start with "/"'),
  HttpsUrl,
]);

const IsoDate = z.iso.date();

const audienceList = z
  .array(Audience)
  .min(1, 'At least one audience is required')
  .refine((a) => new Set(a).size === a.length, 'Audiences must not repeat');

export const MEDIA_KINDS = ['image', 'video'] as const;

export const Media = z.strictObject({
  kind: z.enum(MEDIA_KINDS),
  src: PublicPath,
  alt: Text,
  poster: PublicPath.optional(),
  width: z.int().positive().optional(),
  height: z.int().positive().optional(),
});
export type Media = z.infer<typeof Media>;

// ── Sections ──────────────────────────────────────────────────────────────────

const Profile = z.strictObject({
  fullName: Text,
  displayName: Text,
  title: Text,
  shortTitle: Text,
  location: Text,
  availability: z.strictObject({ active: z.boolean(), label: Text }),
  intro: z.strictObject({
    eyebrow: Text.optional(),
    headline: Text,
    subtitle: Text,
    ctas: z
      .array(z.strictObject({ label: Text, href: Href }))
      .min(1)
      .max(2),
  }),
  photo: Media.optional(),
  viberQr: Media.optional(),
  contact: z.strictObject({
    email: z.email(),
    phone: Text.optional(),
    showPhone: z.boolean(),
    website: HttpsUrl,
  }),
  socials: z.strictObject({
    github: HttpsUrl.optional(),
    linkedin: HttpsUrl.optional(),
    viber: z
      .string()
      .regex(/^viber:\/\/chat\?number=\d{8,15}$/, 'Must be viber://chat?number=<digits>')
      .optional(),
  }),
});

const About = z.strictObject({
  title: Text,
  paragraphs: z.array(Text).min(1),
  currentlyExploring: Text.optional(),
  badges: z.array(Text),
  stats: z.array(z.strictObject({ value: Text, label: Text })),
});

const Education = z.strictObject({
  id: Id,
  institution: Text,
  degree: Text,
  period: Text,
  details: z.array(Text),
});

const Experience = z.strictObject({
  id: Id,
  role: Text,
  company: Text,
  location: Text,
  period: Text,
  bullets: z.array(Text).min(1),
  audiences: audienceList,
});

const StackItem = z.strictObject({ id: Id, label: Text, icon: PublicPath });

const SkillGroup = z.strictObject({
  id: Id,
  category: Text,
  subtitle: Text.optional(),
  items: z.array(Text).min(1),
  audiences: audienceList,
});

const ProjectSection = z.strictObject({
  heading: Text,
  body: z.array(Text).min(1),
  media: z.array(Media).optional(),
});

const Project = z.strictObject({
  id: Id,
  slug: Id,
  order: z.int().positive(),
  visible: z.boolean(),
  featured: z.boolean(),
  title: Text,
  headline: Text,
  category: Text,
  audiences: audienceList,
  role: Text.optional(),
  period: Text.optional(),
  summary: Text,
  resumeSummary: Text.optional(),
  tags: z.array(Text),
  links: z.strictObject({ github: HttpsUrl.optional(), live: HttpsUrl.optional() }),
  heroMedia: Media.optional(),
  overview: z.array(Text).min(1),
  sections: z.array(ProjectSection),
});
export type Project = z.infer<typeof Project>;

const Certification = z.strictObject({
  id: Id,
  title: Text,
  issuer: Text,
  category: Text,
  issuedOn: IsoDate.optional(),
  pdfUrl: PublicPath,
  thumbUrl: PublicPath,
  verifyUrl: HttpsUrl.optional(),
  featured: z.boolean(),
});

export const RESUME_VARIANTS = ['engineering', 'automation'] as const;
export type ResumeVariant = (typeof RESUME_VARIANTS)[number];

const ResumeVariantConfig = <P extends string, A extends Audience>(path: P, audience: A) =>
  z.strictObject({
    path: z.literal(path),
    label: Text,
    headline: Text,
    summary: Text,
    audience: z.literal(audience),
    projectOrder: z.array(Id).optional(),
  });

const Resume = z.strictObject({
  defaultVariant: z.literal('engineering'),
  maxProjects: z.int().min(1).max(12),
  maxCerts: z.int().min(0).max(20),
  variants: z.strictObject({
    engineering: ResumeVariantConfig('/resume', 'engineering'),
    automation: ResumeVariantConfig('/resume/va', 'automation'),
  }),
  additionalProjects: z.array(
    z.strictObject({ title: Text, summary: Text, audiences: audienceList }),
  ),
});

// ── Root ──────────────────────────────────────────────────────────────────────

/** Report every value that appears more than once, with the path of each repeat. */
function checkUnique<T>(
  ctx: z.RefinementCtx,
  items: readonly T[],
  pick: (item: T) => string | number,
  path: string,
  field: string,
): void {
  const seen = new Set<string | number>();
  items.forEach((item, i) => {
    const value = pick(item);
    if (seen.has(value)) {
      ctx.addIssue({
        code: 'custom',
        path: [path, i, field],
        message: `Duplicate ${field} "${value}" in ${path}`,
      });
    }
    seen.add(value);
  });
}

export const PortfolioSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    lastUpdated: IsoDate,
    profile: Profile,
    about: About,
    education: z.array(Education),
    experience: z.array(Experience),
    stack: z.array(StackItem),
    skills: z.array(SkillGroup),
    projects: z.array(Project).min(1),
    certifications: z.array(Certification),
    resume: Resume,
  })
  .superRefine((data, ctx) => {
    checkUnique(ctx, data.education, (e) => e.id, 'education', 'id');
    checkUnique(ctx, data.experience, (e) => e.id, 'experience', 'id');
    checkUnique(ctx, data.stack, (s) => s.id, 'stack', 'id');
    checkUnique(ctx, data.skills, (s) => s.id, 'skills', 'id');
    checkUnique(ctx, data.projects, (p) => p.id, 'projects', 'id');
    checkUnique(ctx, data.projects, (p) => p.slug, 'projects', 'slug');
    checkUnique(ctx, data.projects, (p) => p.order, 'projects', 'order');
    checkUnique(ctx, data.certifications, (c) => c.id, 'certifications', 'id');

    const slugs = new Set(data.projects.map((p) => p.slug));
    for (const variant of RESUME_VARIANTS) {
      data.resume.variants[variant].projectOrder?.forEach((slug, i) => {
        if (!slugs.has(slug)) {
          ctx.addIssue({
            code: 'custom',
            path: ['resume', 'variants', variant, 'projectOrder', i],
            message: `Unknown project slug "${slug}"`,
          });
        }
      });
    }

    if (data.profile.contact.showPhone && !data.profile.contact.phone) {
      ctx.addIssue({
        code: 'custom',
        path: ['profile', 'contact', 'phone'],
        message: 'showPhone is true but no phone number is set',
      });
    }
  });

export type Portfolio = z.infer<typeof PortfolioSchema>;

/** A /public path the content references, with where it is referenced. */
export interface PublicRef {
  /** JSON path in the document, e.g. "projects.0.heroMedia.src". */
  at: string;
  path: string;
}

/** Every /public path reference in the content, in document order (FR-17 media check). */
export function collectPublicRefs(data: Portfolio): PublicRef[] {
  const refs: PublicRef[] = [];
  const addMedia = (m: Media | undefined, at: string) => {
    if (!m) return;
    refs.push({ at: `${at}.src`, path: m.src });
    if (m.poster) refs.push({ at: `${at}.poster`, path: m.poster });
  };
  addMedia(data.profile.photo, 'profile.photo');
  addMedia(data.profile.viberQr, 'profile.viberQr');
  data.stack.forEach((s, i) => refs.push({ at: `stack.${i}.icon`, path: s.icon }));
  data.projects.forEach((p, i) => {
    addMedia(p.heroMedia, `projects.${i}.heroMedia`);
    p.sections.forEach((s, j) =>
      s.media?.forEach((m, k) => addMedia(m, `projects.${i}.sections.${j}.media.${k}`)),
    );
  });
  data.certifications.forEach((c, i) => {
    refs.push({ at: `certifications.${i}.pdfUrl`, path: c.pdfUrl });
    refs.push({ at: `certifications.${i}.thumbUrl`, path: c.thumbUrl });
  });
  return refs;
}

/** Every distinct /public path the content references. */
export function collectPublicPaths(data: Portfolio): string[] {
  return [...new Set(collectPublicRefs(data).map((r) => r.path))];
}

/** Flatten Zod issues into "path: message" lines (Studio 422 `fields`, CLI output). */
export function formatIssues(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '(root)';
    out[key] ??= issue.message;
  }
  return out;
}
