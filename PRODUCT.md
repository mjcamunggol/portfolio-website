# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Engineering recruiter (R-01):** hiring for internships or junior roles in software, AI/CV or embedded work. Skims for 30–90 s and wants proof of depth: projects, stack, education.
- **VA / automation client (R-02):** looking for a remote technical virtual assistant who can automate workflows. Wants reliability, communication history, tools and availability.
- **Owner (R-03):** Marisa, the only editor, through the hidden `/studio`.

R-01 and R-02 carry equal weight (PRD §2). Neither track is hidden.

## Product Purpose

The personal portfolio of Marisa Camunggol, a Computer Engineering undergraduate at Mapúa University working remotely from the Philippines. It exists to win interviews and client work: a visitor should understand who she is, which two tracks she offers and whether she is available, within the first viewport (WF-01), and then be able to go deep on a project, check credentials, get a resume, ask the AI assistant, or make contact.

## Positioning

**Dependable remote help** (owner, 2026-12-21): the thing a visitor should remember is that Marisa is a technical person who reliably gets things built and automated, remotely, and communicates well. The engineering breadth (AI and computer vision, full-stack web, FPGA and embedded hardware) is the evidence for that dependability, not a separate pitch.

## Operating Context

Recruiters and clients arrive from a resume, a job board, a LinkedIn or GitHub profile, or a shared link, often on mobile. They compare her against other candidates in a short session, open one or two project pages, and either download the resume or send a message.

## Capabilities and Constraints

- Static Astro site; content comes from `src/content/portfolio.json` only (no copy in components).
- Every piece of content is readable with JS off. Preact islands only for project filters, chat, the contact form and Studio.
- Initial JS on Home ≤ 50 KB gzip; Lighthouse mobile ≥ 90; at most 2 self-hosted font families.
- Light and dark themes, following the system with a manual override.
- No cookies, no tracking beyond the Cloudflare beacon, no paid services.
- Facts in content (names, dates, institutions, URLs, numbers, issuers) never change without the owner.
- Full contract: [docs/design-handoff.md](docs/design-handoff.md).

## Brand Commitments

- **Voice:** calm and precise. Quiet confidence, engineer's clarity, few adjectives.
- **Start fresh** (owner, 2026-12-21): nothing from v1's visual identity carries over: not the teal accent, the MC monogram or the v1 layout. The v1 look is an anti-reference.
- **Avoid:** a generic corporate or template SaaS look; a design so sparse that projects and proof get lost.

## Evidence on Hand

- 10 projects with overviews, sections, screenshots and demo videos (`public/media/`).
- 8 certificates with PDFs and thumbnails (`public/certificates/`), some with Coursera verify links.
- An ID photo (`public/media/idpic.webp`), available as content, not a brand asset.
- Experience (2 entries), education (3), skill groups (4), stack icons (6).
- No testimonials, client logos or metrics beyond the three About stats. Do not invent any.

## Product Principles

1. Proof over claims: show the work and let it carry the argument.
2. Both tracks are first-class; neither reads as an afterthought.
3. Fast and readable everywhere, including with JS off and on a phone.
4. Calm precision in words and in form.

## Accessibility & Inclusion

WCAG 2.2 AA in both themes, zero serious or critical axe violations, full keyboard use, visible focus, `prefers-reduced-motion` respected, layout from 320 px.
