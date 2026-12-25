# Design handoff (T-40)

**Status:** Frozen at tag `schema-v2.0` · **Date:** 2026-12-21
**Related:** [01-prd.md](01-prd.md) · [02-srs.md](02-srs.md) · [03-architecture.md](03-architecture.md) · [04-roadmap.md](04-roadmap.md)

This is the input for T-41 (`/design-stack`). It lists every screen, the data each one gets, the states each island must draw, and the constraints the design must meet. The data shapes are fixed: the design decides how things look and how much copy fits, not what fields exist.

> **Note:** the roadmap says this list comes "from the Sync note". No Sync note exists in `docs/`, so the list below was built from the routes in `src/pages/` and the SRS. The owner should check it.

## 1. Prop contract

Components get data only as props, typed by the exports of [`src/lib/content.ts`](../src/lib/content.ts). The schema itself is [`shared/schema.ts`](../shared/schema.ts) (SRS §3).

| Type | What it is |
|---|---|
| `Profile` | Name, titles, location, `availability {active, label}`, `intro {eyebrow?, headline, subtitle, ctas[1–2]}`, `photo?`, `viberQr?`, `contact {email, phone?, showPhone, website}`, `socials {github?, linkedin?, viber?}` |
| `About` | `title`, `paragraphs[]`, `currentlyExploring?`, `badges[]`, `stats[{value, label}]` |
| `EducationItem` | `institution`, `degree`, `period`, `details[]` |
| `ExperienceItem` | `role`, `company`, `location`, `period`, `bullets[]`, `audiences[]` |
| `StackItem` | `label`, `icon` (a `/media/…` image) |
| `SkillGroup` | `category`, `subtitle?`, `items[]`, `audiences[]` |
| `Project` | `title`, `headline`, `category`, `audiences[]`, `role?`, `period?`, `summary`, `tags[]`, `links {github?, live?}`, `heroMedia?`, `overview[]`, `sections[{heading, body[], media[]?}]`, `featured` |
| `Media` | `kind: image \| video`, `src`, `alt`, `poster?`, `width?`, `height?` |
| `Certification` | `title`, `issuer`, `category`, `issuedOn?`, `pdfUrl`, `thumbUrl`, `verifyUrl?`, `featured` |
| `ResumeModel` | Everything one resume variant prints (see `src/lib/resume.ts`) |
| `Audience` | `engineering` \| `automation` (both tracks carry equal weight, PRD §2) |

Changing any of these after the tag is a contract change: update this file and the schema in the same PR.

## 2. Content volume today

So the layout is sized for real data, not lorem ipsum:

- 10 projects in 4 categories (Web & Cloud, AI & Automation, Hardware & FPGA, CAD & Hardware). Longest headline 76 chars, longest summary 218 chars.
- 8 certifications, 4 skill groups, 6 stack items, 2 experience entries, 3 education entries.
- About: 2 paragraphs (~400 and ~320 chars), 4 badges, 3 stats.
- Intro headline "Building Intelligent Systems"; subtitle ~170 chars; 2 CTAs.

T-48 may shorten copy to the lengths the design sets, but it may not change facts (PRD §5).

## 3. Screens

| Route | Screen | Data | Notes |
|---|---|---|---|
| `/` | Home | `Profile`, `About`, `ExperienceItem[]`, `EducationItem[]`, `SkillGroup[]` + `StackItem[]`, featured `Project[]`, `Certification[]`, `Profile` (contact) | Order: intro → about → experience → education → skills/stack → featured projects → certifications → contact. WF-01: who, both tracks and availability must read in the first viewport. |
| `/projects` | Project index | `Project[]`, categories, audiences | Full list with no JS. Filter island (T-43) on category and audience, synced to `?category=` / `?audience=`. |
| `/projects/<slug>` | Project detail | `Project`, previous/next `Project` | Header (title, headline, category, role, period, tags, audiences, links), hero media, overview, sections with media, prev/next nav. |
| `/resume`, `/resume/va` | Resume (Engineering, VA) | `ResumeModel` | Screen view plus print CSS, ≤ 2 A4/Letter pages. A switch between the two variants. PDF download link (T-53). |
| `/privacy` | Privacy policy | Static text | Long-form reading layout. |
| `/404` | Not found | — | Links to Home and Projects. |
| `/studio` | Studio (owner only) | Full `Portfolio` via API-06 | Not public, `noindex`. Function over form, but it uses the same tokens. |

Shared on every public page: site header (name, nav, theme toggle), footer (socials, privacy link, `lastUpdated`), the chat launcher.

## 4. Components

Static (Astro, no JS): `SiteHeader`, `SiteFooter`, `IntroSection`, `Availability`, `AboutSection`, `ExperienceSection`, `EducationSection`, `SkillsSection`, `FeaturedProjects` (project card), `CertificationsSection`, `ContactSection`, `ProjectMedia`, `Tags`, `Audiences`, `ResumeDocument`.

Islands (Preact):

| Island | Directive | States to design |
|---|---|---|
| Project filters (T-43) | `client:visible` | Default (all), filtered, no results, focus states for every control |
| Chat widget (T-44) | `client:idle` | Closed launcher, open dialog, empty (suggested prompts), sending/loading, reply, error (`UPSTREAM_ERROR`), rate-limited (`RATE_LIMITED`, with `retryAfter`), offline. Every failure shows the email fallback. |
| Contact form (T-45) | `client:visible` | Idle, field errors next to each field (name, email, subject, message), Turnstile loading, submitting, success with reference ID `MC-YYYYMMDD-XXXXXX`, bot check failed, rate-limited, upstream error with the email fallback. Link to `/privacy`. |
| Studio (T-46) | `client:load` | Locked (passcode), wrong passcode, too many attempts, loading, section editors (profile, about, education, experience, stack, skills, projects with nested sections and media, certifications, resume), raw JSON tab, validation errors with field paths, saving, saved (commit link), 409 conflict (reload and merge), 401 (re-login). |

## 5. Constraints the design must meet

- **Performance (NFR-01):** initial JS on Home ≤ 50 KB gzip; LCP ≤ 2.5 s, CLS ≤ 0.1 on simulated 4G. At most 2 self-hosted font families, subset and preloaded. No render-blocking third-party resources.
- **Accessibility (NFR-02):** WCAG 2.2 AA, both themes. Visible focus, keyboard-only use, `prefers-reduced-motion` respected, one `h1` per page.
- **Theme (FR-14):** light and dark, following `prefers-color-scheme` with a manual override.
- **Certifications (FR-06):** compact or collapsed, at most about one viewport tall on desktop; native `<details>` or `aria-expanded`.
- **No JS (FR-01, SM-03):** every piece of content is readable with JS off. Islands only enhance.
- **WebGL (ADR-09):** the v1 3D badge is dropped by default. If the design brings any WebGL back, it is a lazy island with a static fallback and reduced-motion support, outside the initial budget (T-47).
- **Layout:** works from 320 px wide.
- **Privacy:** no cookies, no third-party scripts beyond Turnstile and the Cloudflare beacon.

## 6. What T-41 must produce

Design tokens (color for both themes, type scale, spacing, radius, shadow), layout grid and breakpoints, component specs for every item in §4 including island states, motion rules (durations, easing, reduced-motion behavior), target copy lengths for T-48, and a yes/no on WebGL (ADR-09).
