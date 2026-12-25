# 01 — Product Requirements (PRD)

**Product:** mjcamunggol.com v2: a rebuilt personal portfolio for Marisa Camunggol
**Status:** Draft, approved for planning · **Date:** 2026-12-20
**Related:** [02-srs.md](02-srs.md) · [03-architecture.md](03-architecture.md) · [04-roadmap.md](04-roadmap.md) · [../AGENTS.md](../AGENTS.md)

---

## 1. Problem

The current site (v1) works, but it holds back the owner's job search in three ways:

1. **It looks dated.** The visual language no longer matches the quality of the work it shows.
2. **It loads slowly.** Every section is a blank shell that client-side JavaScript fills in after it fetches `data/portfolio-data.json`. On top of that, Three.js loads on the first page view to draw the 3D ID badge. As a result, crawlers and link previews see empty sections, and on mobile the page shows up late.
3. **Editing has friction.** Studio can edit content, but saving means downloading a JSON file and committing it by hand. The resume PDF in the repo is a static file that falls out of date whenever the content changes.

v2 is rebuilt **in place in this repository**. The old site is not kept beyond git history. All content carries over, with its facts and context preserved, so the owner never rewrites it from scratch.

## 2. Target users and roles

| ID | Role | Description | Access |
|---|---|---|---|
| R-01 | **Visitor: Engineering recruiter** | Hiring for internships or junior roles in software, AI/CV or embedded work. Skims for 30–90 s and wants proof of depth: projects, stack, education. | Public |
| R-02 | **Visitor: VA / automation client** | Looking for a remote technical virtual assistant who can automate workflows. Wants reliability, communication history, tools, availability. | Public |
| R-03 | **Owner** | Marisa, the only editor. Updates content through Studio. | Studio, behind a passcode |

R-01 and R-02 carry **equal weight**. The site must serve both without making either one feel like an afterthought.

There are no other roles: no accounts, no comments, no visitor logins.

## 3. Core workflows

| ID | Workflow | Roles |
|---|---|---|
| WF-01 | **Scan and qualify.** Land on the home page and understand who Marisa is, which two tracks she offers, and her availability, all within the first viewport. | R-01, R-02 |
| WF-02 | **Go deep on a project.** Filter projects by category or audience, open a project detail page, read the problem → approach → result, and follow the GitHub or live links. | R-01, R-02 |
| WF-03 | **Check credentials.** Look over education, experience and the certifications. The certifications are compact or collapsed by default, and each one can open its PDF or Coursera verify link. | R-01 |
| WF-04 | **Get the resume.** Open the resume for the visitor's track (Engineering or VA/Automation), print it, or download a PDF that always matches the site's content. | R-01, R-02 |
| WF-05 | **Ask the assistant.** Ask the AI chat about skills, projects or availability and get answers drawn from portfolio data only. | R-01, R-02 |
| WF-06 | **Make contact.** Send a message through the contact form, or use the direct email, GitHub or Viber links. | R-01, R-02 |
| WF-07 | **Edit and publish content.** Open the hidden `/studio`, unlock it with the passcode, edit any section, save. The change is committed to GitHub and the site redeploys automatically. | R-03 |
| WF-08 | **Review traffic.** View cookieless visitor analytics in the Cloudflare dashboard. | R-03 |

## 4. Functional scope

### 4.1 MVP (v2.0): replaces v1 entirely

| Area | Scope | SRS refs |
|---|---|---|
| Home page | Every section is rendered at build time into static HTML: intro (with availability status), about, experience and education, skills/stack, featured projects, compact certifications, contact. | FR-01, FR-02 |
| Dual-audience paths | Content is tagged by audience (`engineering`, `automation`). The home page and project index let a visitor see the material most relevant to their track, and neither track is hidden. | FR-03 |
| Projects | Index at `/projects` with filters. One static page per project at `/projects/<slug>`. The layout is redesigned and the content is carried over. | FR-04, FR-05 |
| Certifications | A compact or collapsed presentation, such as grouped and expandable, that takes far less vertical space than the v1 carousel. Each certificate keeps its PDF and verify link. | FR-06 |
| Resume | Two variants, `/resume` (Engineering, the default) and `/resume/va`, built from the same data as the site. Print-ready. A PDF is generated automatically on every deploy. | FR-07 |
| AI chat | Kept. Grounded in data generated at build time, and rate-limited per IP plus a global daily cap stored in Cloudflare KV. | FR-08 |
| Contact | A form that emails the owner through the Gmail API, protected by Turnstile, a honeypot field and a rate limit. Direct email and social links stay as a fallback. | FR-09 |
| Studio | Hidden from the public: no links to it, `noindex`, and excluded from the sitemap. Unlocked with a passcode and a server-side session. Edits all content and commits straight to GitHub, with conflict detection. | FR-10, FR-11 |
| Analytics | Cloudflare Web Analytics: cookieless and free. | FR-12 |
| Platform | Redirects from every legacy URL, light/dark theme, SEO (meta tags, OG image, JSON-LD, sitemap), updated Privacy page, 404 page, a build that fails when the data is invalid. | FR-13 – FR-18 |

### 4.2 Later phases

| Phase | Scope | SRS refs |
|---|---|---|
| v2.1 | Studio media upload (images and certificate thumbnails committed to the repo); Studio deploy-status indicator. | FR-19, FR-20 |
| v2.2 | Streaming chat responses; chat answers that cite the project page they came from. | FR-21 |
| Optional | The 3D badge, or any other WebGL piece, **only if** the design skill decides it earns its place. If it comes back, it must load lazily and must not count against the initial page budget (see NFR-01). | — |

### 4.3 Non-goals

- Blog, CMS database, comments, newsletter, visitor accounts.
- Server-side storage of contact messages or chat transcripts.
- Paid services of any kind. The cost ceiling is **$0/month** (NFR-05).
- Multi-language content. The site is English only.
- Bringing back the v1 3D badge by default. It is **dropped** unless the new design asks for it.
- Keeping v1 code. Only its content, media and behavior *intent* carry over.

## 5. Content carry-over policy

- **The source:** `data/portfolio-data.json` (v1, `lastUpdated` 2026-12-05).
- **Rule:** Keep the context, not the exact wording. Copy may be shortened, restructured or rewritten to fit the new design, but **facts must not change**: names, dates and periods, institutions, issuers, numbers, URLs, verify links, contact details and project outcomes.
- **Enforcement:** an automated "facts preserved" test compares a defined set of fact fields between v1 and v2 (SRS FR-17, test T-TEST-03). Any rewritten copy gets a list of before/after changes for the owner to review before launch.
- **Media:** every file under `pictures/`, `certificate/` and `techstack/` moves to `public/`. Files the v2 data doesn't reference are flagged, not silently deleted.

## 6. Success metrics

| ID | Metric | Target | How measured |
|---|---|---|---|
| SM-01 | Lighthouse (mobile) on Home, a project page, Resume | ≥ 90 in every category | Lighthouse CI, gating every deploy |
| SM-02 | Accessibility | WCAG 2.2 AA; zero serious or critical axe violations | Playwright and axe in CI, plus a manual keyboard pass |
| SM-03 | Content visible without JS | 100% of portfolio content is in the initial HTML | e2e test with JavaScript disabled |
| SM-04 | Time from Studio save to content live | ≤ 5 min | GitHub Actions run duration |
| SM-05 | Resume and site drift | 0: both resume variants and their PDFs come from the same data on every deploy | Generated in CI |
| SM-06 | Monthly cost | $0 | Free-tier limits in the SRS (NFR-05) |
| SM-07 | Conversion intent (tracked, no target) | Contact submissions, resume views, chat sessions | Cloudflare Web Analytics page views plus function logs |
| SM-08 | Legacy links | 100% of v1 URLs resolve to their v2 page | Redirect test (T-TEST-06) |
