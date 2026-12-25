/**
 * T-16: typed content access. The only place components and pages read content from
 * (AGENTS.md import boundaries); they receive what these getters return as props.
 *
 * `createContent(data)` holds the pure getters, so they are unit-tested without Astro.
 * `getContent()` loads the build-time collection entry and wraps it. Content is read at
 * build time only (FR-01): there is no runtime fetching.
 *
 * Every list getter returns document data in a stable order and never hides an audience
 * unless one is asked for (FR-03). Hidden projects (`visible: false`) are never returned.
 */
import type { Audience, Portfolio, ResumeVariant } from '../../shared/schema.ts';
import { selectResume, type ResumeModel } from './resume.ts';

type Data = Portfolio;

// ── Component prop contract (T-40, frozen with tag schema-v2.0) ───────────────
// Components receive exactly these shapes as props. Changing one is a contract
// change: update docs/design-handoff.md in the same PR.
export type { Audience, Media, ResumeVariant } from '../../shared/schema.ts';
export type { ResumeModel, ResumeProject } from './resume.ts';
export type Project = Data['projects'][number];
export type ProjectSection = Project['sections'][number];
export type ProjectLinks = Project['links'];
/** Public profile: `contact.phone` only when `showPhone` is true. */
export type Profile = Data['profile'];
export type Availability = Profile['availability'];
export type Intro = Profile['intro'];
export type Socials = Profile['socials'];
export type About = Data['about'];
export type EducationItem = Data['education'][number];
export type ExperienceItem = Data['experience'][number];
export type StackItem = Data['stack'][number];
export type SkillGroup = Data['skills'][number];
export type Certification = Data['certifications'][number];

export interface ProjectFilter {
  audience?: Audience;
  featured?: boolean;
  category?: string;
}

export interface ProjectPage {
  project: Project;
  /** Neighbours among visible projects by `order`, for previous/next links (FR-05). */
  previous: Project | undefined;
  next: Project | undefined;
}

export interface Content {
  lastUpdated: string;
  /** Profile for public pages: `contact.phone` is present only when `showPhone` is true. */
  getProfile(): Profile;
  getAbout(): Data['about'];
  getEducation(): Data['education'];
  getExperience(filter?: { audience?: Audience }): Data['experience'];
  getStack(): Data['stack'];
  getSkills(filter?: { audience?: Audience }): Data['skills'];
  /** Visible projects ordered by `order` (FR-04). */
  getProjects(filter?: ProjectFilter): Project[];
  /** A visible project by slug; `undefined` means 404 (FR-05). */
  getProject(slug: string): ProjectPage | undefined;
  /** Categories of visible projects, first-seen in project order (FR-04 filter). */
  getCategories(): string[];
  getCertifications(filter?: { featured?: boolean }): Data['certifications'];
  getResume(variant: ResumeVariant): ResumeModel;
}

const forAudience =
  (audience: Audience | undefined) =>
  (item: { audiences: Audience[] }): boolean =>
    audience === undefined || item.audiences.includes(audience);

export function createContent(source: Data): Content {
  // Own copy, so nothing a page does to a returned object leaks into another page.
  const data = structuredClone(source);
  const visible = data.projects.filter((p) => p.visible).sort((a, b) => a.order - b.order);

  return {
    lastUpdated: data.lastUpdated,

    getProfile() {
      const { phone, ...contact } = data.profile.contact;
      return {
        ...data.profile,
        contact: contact.showPhone && phone !== undefined ? { ...contact, phone } : contact,
      };
    },

    getAbout: () => data.about,
    getEducation: () => data.education,
    getExperience: (filter = {}) => data.experience.filter(forAudience(filter.audience)),
    getStack: () => data.stack,
    getSkills: (filter = {}) => data.skills.filter(forAudience(filter.audience)),

    getProjects(filter = {}) {
      return visible.filter(
        (p) =>
          forAudience(filter.audience)(p) &&
          (filter.featured === undefined || p.featured === filter.featured) &&
          (filter.category === undefined || p.category === filter.category),
      );
    },

    getProject(slug) {
      const i = visible.findIndex((p) => p.slug === slug);
      const project = visible[i];
      if (!project) return undefined;
      return { project, previous: visible[i - 1], next: visible[i + 1] };
    },

    getCategories: () => [...new Set(visible.map((p) => p.category))],

    getCertifications(filter = {}) {
      return data.certifications.filter(
        (c) => filter.featured === undefined || c.featured === filter.featured,
      );
    },

    getResume: (variant) => selectResume(data, variant),
  };
}

let cached: Promise<Content> | undefined;

/** The site's content, loaded once per build from the `portfolio` collection. */
export function getContent(): Promise<Content> {
  cached ??= (async () => {
    const { getEntry } = await import('astro:content');
    const entry = await getEntry('portfolio', 'portfolio');
    if (!entry) throw new Error('Content entry "portfolio" is missing (src/content.config.ts).');
    return createContent(entry.data);
  })();
  return cached;
}
