/**
 * T-16 / FR-07: resume selection. A pure function from the content and a variant to
 * exactly what `/resume` and `/resume/va` render (T-33) and the PDFs print (T-53).
 *
 * Selection (SRS §3, FR-03):
 * - projects: visible ones in the variant's `projectOrder` if set, otherwise visible ones
 *   tagged with the variant's audience, by `order`; at most `maxProjects`.
 * - skills, experience, additional projects: those tagged with the variant's audience,
 *   in document order.
 * - education: all, in document order.
 * - certifications: featured ones in document order, at most `maxCerts`.
 * - contact: the phone only when `showPhone` is true (the resume is a public page).
 */
import type { Audience, Portfolio, ResumeVariant } from '../../shared/schema.ts';

type Data = Portfolio;
type Project = Data['projects'][number];

export interface ResumeProject {
  slug: string;
  title: string;
  role?: string;
  period?: string;
  /** `resumeSummary` when set, otherwise `summary`. */
  summary: string;
  tags: string[];
  links: Project['links'];
}

export interface ResumeModel {
  variant: ResumeVariant;
  audience: Audience;
  path: Data['resume']['variants'][ResumeVariant]['path'];
  label: string;
  headline: string;
  summary: string;
  fullName: string;
  location: string;
  contact: { email: string; phone?: string; website: string };
  socials: Data['profile']['socials'];
  skills: Data['skills'];
  experience: Data['experience'];
  projects: ResumeProject[];
  additionalProjects: Data['resume']['additionalProjects'];
  education: Data['education'];
  certifications: Data['certifications'];
}

const byOrder = (a: Project, b: Project) => a.order - b.order;

const tagged =
  (audience: Audience) =>
  <T extends { audiences: Audience[] }>(item: T): boolean =>
    item.audiences.includes(audience);

function pickProjects(data: Data, variant: ResumeVariant): Project[] {
  const { audience, projectOrder } = data.resume.variants[variant];
  const visible = data.projects.filter((p) => p.visible);
  const chosen = projectOrder
    ? projectOrder.flatMap((slug) => visible.filter((p) => p.slug === slug))
    : visible.filter(tagged(audience)).sort(byOrder);
  return chosen.slice(0, data.resume.maxProjects);
}

function toResumeProject(p: Project): ResumeProject {
  return {
    slug: p.slug,
    title: p.title,
    ...(p.role !== undefined ? { role: p.role } : {}),
    ...(p.period !== undefined ? { period: p.period } : {}),
    summary: p.resumeSummary ?? p.summary,
    tags: [...p.tags],
    links: { ...p.links },
  };
}

export function selectResume(data: Data, variant: ResumeVariant): ResumeModel {
  const config = data.resume.variants[variant];
  const isTagged = tagged(config.audience);
  const { contact } = data.profile;

  // structuredClone so callers can never mutate the shared content entry through the model.
  return structuredClone({
    variant,
    audience: config.audience,
    path: config.path,
    label: config.label,
    headline: config.headline,
    summary: config.summary,
    fullName: data.profile.fullName,
    location: data.profile.location,
    contact: {
      email: contact.email,
      ...(contact.showPhone && contact.phone !== undefined ? { phone: contact.phone } : {}),
      website: contact.website,
    },
    socials: data.profile.socials,
    skills: data.skills.filter(isTagged),
    experience: data.experience.filter(isTagged),
    projects: pickProjects(data, variant).map(toResumeProject),
    additionalProjects: data.resume.additionalProjects.filter(isTagged),
    education: data.education,
    certifications: data.certifications.filter((c) => c.featured).slice(0, data.resume.maxCerts),
  });
}

/**
 * FR-07 / T-53: the PDF CI writes for each variant (scripts/generate-resume-pdf.ts).
 * The names are fixed by the SRS; the v1 PDF URL redirects to the engineering one.
 */
export const RESUME_PDF: Record<ResumeVariant, string> = {
  engineering: '/resume/marisa-camunggol-engineering.pdf',
  automation: '/resume/marisa-camunggol-va.pdf',
};
