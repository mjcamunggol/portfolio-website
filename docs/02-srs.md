# 02 — Software Requirements Specification (SRS)

**Status:** Draft · **Date:** 2026-12-20
**Related:** [01-prd.md](01-prd.md) · [03-architecture.md](03-architecture.md) · [04-roadmap.md](04-roadmap.md)

Priority: **P0** = MVP launch blocker · **P1** = MVP, can slip one iteration · **P2** = later phase.

---

## 1. Functional requirements

| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| FR-01 | **Static home page.** All sections (intro, about, experience, education, skills/stack, featured projects, certifications, contact) are rendered at build time from `src/content/portfolio.json`. | P0 | With JS disabled, every section's content is in the HTML. No client-side `fetch` of portfolio data on public pages. |
| FR-02 | **Availability status.** `profile.availability.active` and its `label` drive a status indicator on the home page and the contact section. | P0 | Changing `active` in Studio changes both places after the redeploy. |
| FR-03 | **Audience tagging.** Projects, skill groups and experience items carry `audiences: ("engineering" \| "automation")[]`. The UI can highlight or filter by audience, but neither track is hidden by default. | P0 | Every project has ≥ 1 audience (schema enforced). The project index can filter by audience. |
| FR-04 | **Project index** at `/projects`, with category and audience filters. The home page shows projects where `featured: true`, ordered by `order`. | P0 | Filters work with the keyboard and are reflected in the URL (`?category=`, `?audience=`). Without JS the full list shows, unfiltered. |
| FR-05 | **Project detail pages** at `/projects/<slug>`, generated statically: headline, role, period, tags, links, hero media, overview, sections with media, previous/next navigation. | P0 | One page per project with `visible !== false`. An unknown slug returns 404. Videos use a poster image and `preload="none"`. |
| FR-06 | **Compact certifications.** Shown collapsed or grouped by default, taking at most about one viewport of height on desktop. Each certificate links to its PDF and its verify URL. | P0 | All 8 certificates are reachable. Expanding uses a native `<details>` element or a button with `aria-expanded`. Thumbnails load lazily. |
| FR-07 | **Resume variants.** `/resume` (variant `engineering`) and `/resume/va` (variant `automation`) are built from the same data. Print CSS yields ≤ 2 A4/Letter pages. CI generates `/resume/marisa-camunggol-engineering.pdf` and `/resume/marisa-camunggol-va.pdf` on every deploy. | P0 | Editing any project, skill or experience in Studio shows up in both the HTML and the PDF after the redeploy. `/cv` redirects to `/resume`. The old PDF path redirects to the engineering PDF. |
| FR-08 | **AI chat assistant.** A widget available on public pages. It answers only from portfolio context generated at build time. | P0 | See API-01. Off-topic or injection prompts get a polite refusal. When the service is down or rate-limited, the widget shows a fallback message plus the contact link. |
| FR-09 | **Contact form.** Fields: name, email, subject, message, a honeypot field, and a Turnstile token. Sends one email to the owner through the Gmail API. Shows a reference ID on screen. **No confirmation email to the visitor** (see ADR-06). | P0 | See API-02. Validation errors appear next to each field and are announced to screen readers. |
| FR-10 | **Studio access.** `/studio` has no links pointing to it, sends `noindex`, is disallowed in robots.txt and is left out of the sitemap. Unlocking takes the passcode, verified on the server, which then sets an HttpOnly session cookie. | P0 | See API-03 to API-05. After 5 failed attempts in 15 min from one IP, further attempts get 429. |
| FR-11 | **Studio edits and commits.** Studio loads the latest committed content and its GitHub `sha`. The owner edits it with per-section forms or a raw JSON editor. Saving validates against the schema and commits to `main`, which triggers a deploy. | P0 | See API-06 and API-07. Invalid data is rejected with field paths. A stale `sha` returns 409 with a "reload and merge" message. |
| FR-12 | **Analytics.** Cloudflare Web Analytics beacon on public pages only, never on `/studio`. | P0 | No cookies are set by analytics. The Privacy page discloses it. |
| FR-13 | **Legacy redirects.** Every v1 URL redirects with 301 to its v2 equivalent (mapping in §5). | P0 | T-TEST-06 passes for every row of §5. |
| FR-14 | **Theme.** Light/dark theme that follows `prefers-color-scheme`. A manual override is saved in `localStorage`, not in a cookie. | P1 | No flash of the wrong theme (an inline script runs before first paint). |
| FR-15 | **SEO.** Each page has a title, meta description, canonical URL and Open Graph/Twitter tags. JSON-LD: `Person` on Home, `CreativeWork` on each project. The site has `sitemap.xml` and `robots.txt`. | P0 | The sitemap lists every public page and leaves out `/studio`. |
| FR-16 | **Privacy page** at `/privacy`, updated for: Web Analytics, chat processing (Gemini, including how Google's free tier may use the data), contact email handling, KV rate-limit records (hashed IP, deleted within 24 h). | P0 | Linked from the footer and from both forms. |
| FR-17 | **Data integrity.** The build fails if `portfolio.json` does not pass the schema. Slugs, ids and `order` values are unique. Every referenced media file exists. During migration, the facts-preserved check compares v1 and v2 (PRD §5). | P0 | `npm run check:data` exits non-zero on any violation, with a JSON path and a reason. |
| FR-18 | **404 page** with navigation back to Home and Projects. | P0 | Unknown routes return status 404 and this page. |
| FR-19 | **Studio media upload.** Upload an image of at most 1 MB (webp, png or jpg). It is committed to `public/media/` and the returned path can be used in content. | P2 | Type and size are checked on the server. Files keep their name if valid, otherwise get a sanitized one. |
| FR-20 | **Studio deploy status.** Shows the status of the GitHub Actions run for the last Studio commit. | P2 | Shows queued, running, success or failure, with a link to the run. |
| FR-21 | **Streaming chat** (SSE), with answers that cite a project slug. | P2 | — |

## 2. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Performance | Lighthouse mobile ≥ 90 in all four categories on `/`, `/projects/<any>` and `/resume`. LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms (lab, simulated 4G). **Initial JS on Home ≤ 50 KB gzip.** Islands such as the chat widget load on interaction or when idle. No render-blocking third-party resources. Fonts are self-hosted, subset and preloaded (≤ 2 families). Images are served in modern formats with explicit dimensions. |
| NFR-02 | Accessibility | WCAG 2.2 AA. Zero serious or critical axe violations. Everything works with the keyboard, focus is always visible, `prefers-reduced-motion` is respected. The chat is a labelled dialog with focus management. Form errors use `aria-describedby` and a live region. |
| NFR-03 | Privacy | **No tracking cookies.** The only cookie is the Studio session (strictly necessary, owner only). Contact messages and chat text are never stored server-side. Logs never contain message bodies, emails or raw IPs. Rate-limit keys use an HMAC of the IP, with a TTL of ≤ 24 h. |
| NFR-04 | Security | Secrets live only in Cloudflare environment variables or GitHub Actions secrets. Every POST checks that `Origin` is on the allowlist. Bodies are size-limited. Passcodes are compared in constant time. CSP, HSTS and the other headers in §6 are set. The GitHub token is a fine-grained PAT limited to this repo's **Contents: read and write**. |
| NFR-05 | Cost | $0/month. Must stay within the free tiers of: Cloudflare Pages (unlimited static requests, 500 builds/mo), Pages Functions (100k requests/day, shared with Workers), Workers KV (100k reads/day, **1k writes/day**, 1 GB), Web Analytics, Turnstile, GitHub Actions (unlimited minutes for public repos, 2,000/mo for private), the Gemini API free tier, and the Gmail API. |
| NFR-06 | Resilience | Public pages work fully if every Function fails. Chat and contact degrade to a visible fallback that shows the email address. If KV is unavailable or over quota, chat **fails closed** (429 with a friendly message) and contact falls back to Turnstile alone. |
| NFR-07 | Maintainability | TypeScript strict. One schema module shared by the build, Functions, Studio and tests. No content is hard-coded in components. |
| NFR-08 | Compatibility | The last 2 versions of Chrome, Edge, Firefox and Safari; iOS Safari 16+; Android Chrome. Layout works from 320 px wide upward. |
| NFR-09 | SEO | All content is in the initial HTML (FR-01). Canonical host: `https://mjcamunggol.com`. |
| NFR-10 | Delivery | Every push to `main` runs typecheck, unit/function tests, data checks, build, e2e/axe and Lighthouse CI. **It deploys only if everything passes.** A rollback is a redeploy of the previous Pages deployment or a `git revert`. |

## 3. Data contract: `src/content/portfolio.json` (schema v2)

The Zod schema lives in `shared/schema.ts`. The shape is shown here in TypeScript notation. `?` means optional.

```ts
type Audience = "engineering" | "automation";
type Media = { kind: "image" | "video"; src: string; alt: string; poster?: string; width?: number; height?: number }; // src/poster: lowercase /public paths

interface PortfolioV2 {
  schemaVersion: 2;
  lastUpdated: string;                 // ISO date; Studio sets it on save
  profile: {
    fullName: string; displayName: string;
    title: string; shortTitle: string;
    location: string;                  // "Imus City, Cavite, Philippines"
    availability: { active: boolean; label: string };
    intro: { eyebrow?: string; headline: string; subtitle: string;
             ctas: { label: string; href: string }[] };   // 1–2 CTAs
    photo?: Media;
    viberQr?: Media;                   // v1 idBadge.qrUrl
    contact: { email: string; phone?: string; showPhone: boolean; website: string };
    socials: { github?: string; linkedin?: string; viber?: string };
  };
  about: { title: string; paragraphs: string[]; currentlyExploring?: string;
           badges: string[]; stats: { value: string; label: string }[] };
  education: { id: string; institution: string; degree: string; period: string; details: string[] }[];
  experience: { id: string; role: string; company: string; location: string; period: string;
                bullets: string[]; audiences: Audience[] }[];
  stack: { id: string; label: string; icon: string }[];             // was techMarquee
  skills: { id: string; category: string; subtitle?: string; items: string[]; audiences: Audience[] }[];
  projects: {
    id: string; slug: string;          // slug: /^[a-z0-9-]+$/, unique
    order: number; visible: boolean; featured: boolean;
    title: string; headline: string; category: string;
    audiences: Audience[];             // ≥1; replaces includeInResume
    role?: string; period?: string;
    summary: string; resumeSummary?: string;
    tags: string[];
    links: { github?: string; live?: string };
    heroMedia?: Media;
    overview: string[];
    sections: { heading: string; body: string[]; media?: Media[] }[];
  }[];
  certifications: { id: string; title: string; issuer: string; category: string;
                    issuedOn?: string; pdfUrl: string; thumbUrl: string; verifyUrl?: string;
                    featured: boolean }[];
  resume: {
    defaultVariant: "engineering";
    maxProjects: number; maxCerts: number;
    variants: Record<"engineering" | "automation", {
      path: "/resume" | "/resume/va";
      label: string; headline: string; summary: string;
      audience: Audience;              // selects projects/skills/experience by tag
      projectOrder?: string[];         // optional explicit slugs; else by audience + order
    }>;
    additionalProjects: { title: string; summary: string; audiences: Audience[] }[];
  };
}
```

**Mapping from v1** (implemented by `scripts/migrate-v1.ts`):

- `techMarquee[] {label, src}` becomes `stack[] {id, label, icon}`.
- `includeInResume` plus `category` produce `audiences`. Default rule: AI & Automation → both; Web & Cloud → both; Hardware & FPGA → engineering; CAD & Hardware → both. **The owner reviews this default.**
- `resumeConfig.variants.va` becomes `resume.variants.automation`.
- `githubUrl` and `liveUrl` become `links`.
- `profile.hero.lines[]` and `accentLineIndex` become `intro.headline`. These were tied to the v1 visual design, and the design skill may reshape them.
- `profile.idBadge` is **dropped**. Its facts (school, location, graduation year) already exist elsewhere in the data. `photoUrl` becomes `profile.photo` and `qrUrl` becomes `profile.viberQr`. `profile.brandMark` is dropped too (it is just `displayName` in capitals).
- Asset paths are rewritten by `toPublicPath()`: `pictures/` → `/media/`, `techstack/` → `/media/stack/`, `certificate/` → `/certificates/`. File names become lowercase kebab-case. T-12 moves the files with the same function.
- Every object is strict: unknown fields fail validation.

**Fact fields checked by the facts-preserved test:** `fullName`, `contact.*`, `socials.*`, `location`; for education and experience, `institution`, `company`, `role`, `degree` and `period`; for projects, `slug`, `title`, `links.*`, `role` and `tags`; for certifications, `title`, `issuer`, `verifyUrl` and `pdfUrl`; every numeric stat value. All of these must be equal, or must appear in the explicit `migration-allowlist.json` with a reason.

## 4. API contracts (Cloudflare Pages Functions)

### 4.1 Common envelope and error contract

```jsonc
// success
{ "ok": true, "data": { /* endpoint-specific */ } }
// error
{ "ok": false, "error": { "code": "RATE_LIMITED", "message": "Human-readable, safe to display", "retryAfter": 120, "fields": { "email": "Invalid email" } } }
```

| Code | HTTP | When |
|---|---|---|
| `METHOD_NOT_ALLOWED` | 405 | Wrong verb (the `Allow` header is set) |
| `FORBIDDEN_ORIGIN` | 403 | `Origin` is missing or not on the allowlist (on POST, PUT or DELETE) |
| `PAYLOAD_TOO_LARGE` | 413 | The body is over the endpoint's limit |
| `VALIDATION_FAILED` | 422 | Schema or field validation failed; `fields` carries the paths |
| `BOT_CHECK_FAILED` | 403 | The Turnstile check failed, or the honeypot field was filled |
| `UNAUTHORIZED` | 401 | No Studio session, or it has expired |
| `INVALID_CREDENTIALS` | 401 | Wrong passcode |
| `CONFLICT` | 409 | The Studio `sha` is out of date |
| `RATE_LIMITED` | 429 | The limit was hit (the `Retry-After` header is set) |
| `UPSTREAM_ERROR` | 502 | Gemini, Gmail or GitHub failed |
| `MISCONFIGURED` | 503 | A required secret or binding is missing. **Fails closed.** |
| `INTERNAL` | 500 | Anything unexpected (logged with a request ID) |

Every response sets `Cache-Control: no-store` and `Content-Type: application/json; charset=utf-8`, and carries an `X-Request-Id` header.

### 4.2 Endpoints

| ID | Method and path | Auth | Body limit | Rate limit (KV) |
|---|---|---|---|---|
| API-01 | `POST /api/chat` | public | 8 KB | 10 per 10 min per IP; 300 per day globally |
| API-02 | `POST /api/contact` | public, Turnstile | 16 KB | 3 per hour per IP |
| API-03 | `POST /api/studio/session` | public | 1 KB | 5 **failed** attempts per 15 min per IP |
| API-04 | `GET /api/studio/session` | cookie | — | — |
| API-05 | `DELETE /api/studio/session` | cookie | — | — |
| API-06 | `GET /api/studio/content` | cookie | — | — |
| API-07 | `PUT /api/studio/content` | cookie | 512 KB | 30 per hour per session |
| API-08 | `GET /api/studio/deploy-status` *(P2)* | cookie | — | — |
| API-09 | `GET /project?slug=<slug>` | public | — | — (redirect function) |

**API-01 `POST /api/chat`**
- Request: `{ "messages": [{ "role": "user" | "assistant", "content": string }] }`. At most 10 turns, each ≤ 1,000 characters. The last message must have role `user`.
- Response data: `{ "reply": string }`, plain text with a light markdown subset that is sanitized on the client.
- Behavior: the system prompt plus `chat-context.json` (generated at build time, ≤ 24 KB) plus the trimmed history are sent to Gemini (`GEMINI_MODEL`, defaulting to a free-tier Flash model). Output is capped at 600 tokens.

**API-02 `POST /api/contact`**
- Request: `{ "name": 1–100, "email": valid ≤ 254, "subject": 1–150, "message": 10–5000, "company": "" /* honeypot, must be empty */, "turnstileToken": string }`.
- Response data: `{ "referenceId": "MC-YYYYMMDD-XXXXXX" }`.
- Behavior: one email to `GMAIL_RECIPIENT_EMAIL`, with `Reply-To` set to the visitor's email. Every user-supplied value is HTML-escaped. Headers are protected against CRLF injection.

**API-03 `POST /api/studio/session`**
- Request: `{ "code": string }`.
- Response data: `{ "expiresAt": ISOString }`, plus `Set-Cookie: __Host-studio=<token>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=14400`.
- The token is `base64url(payload).base64url(HMAC-SHA256(SESSION_SECRET, payload))`, where the payload is `{ iat, exp, v }`. `v` is the session version: changing `SESSION_SECRET` revokes every session.

**API-04** returns `{ "authenticated": true, "expiresAt" }`, or `UNAUTHORIZED`. **API-05** clears the cookie and returns `{}`.

**API-06 `GET /api/studio/content`**
- Response data: `{ "content": PortfolioV2, "sha": string, "path": "src/content/portfolio.json", "branch": "main" }`. It is read from GitHub, not from the deployed copy, so Studio always edits the latest commit.

**API-07 `PUT /api/studio/content`**
- Request: `{ "content": PortfolioV2, "sha": string, "message"?: string ≤ 72 }`.
- Behavior: validate against the shared schema (422 with paths on failure) → set `lastUpdated` → pretty-print with 2-space indent and a trailing newline → GitHub Contents API `PUT` with `sha`. GitHub responding 409/422 because of a mismatched `sha` is mapped to `CONFLICT`.
- The commit message is `content(studio): <message || "update portfolio content">`, attributed to the owner's configured name.
- Response data: `{ "commitSha", "newSha", "commitUrl" }`.

**API-09** returns a 301 to `/projects/<slug>` when the slug is known, otherwise a 301 to `/projects`.

## 5. Legacy URL map (FR-13)

| v1 URL | v2 target | Mechanism |
|---|---|---|
| `/project?slug=X` and `/project.html?slug=X` | `/projects/X` | Function (API-09). `_redirects` cannot match query strings. |
| `/project%20pages/<File>(.html)` (×9 files, 18 rules) | `/projects/<slug>` | `public/_redirects` |
| `/cv` | `/resume` (302) | `_redirects` |
| `/privacy-policy` | `/privacy` | `_redirects` |
| `/MarisaCamunggol%20-%20Resume.pdf` | `/resume/marisa-camunggol-engineering.pdf` | `_redirects` |
| `/resume.html`, `/privacy.html`, `/index.html` | clean URLs | Pages clean-URL handling plus `_redirects` |
| `/studio.html` | `/studio` | `_redirects` |

## 6. Security rules

1. **Origin allowlist:** `https://mjcamunggol.com`, `https://www.mjcamunggol.com`, `https://*.<pages-project>.pages.dev` (previews), and `http://localhost:*` in dev only.
2. **Headers** (in `public/_headers`):
   - On all pages: `Content-Security-Policy` with `default-src 'self'`; `script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com` plus a hash for the inline theme script; `connect-src 'self' https://cloudflareinsights.com`; `frame-src https://challenges.cloudflare.com`; `img-src 'self' data:`; `media-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `frame-ancestors 'none'`.
   - Also on all pages: `Strict-Transport-Security: max-age=31536000; includeSubDomains`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
   - On `/studio*`: `X-Robots-Tag: noindex, nofollow, noarchive` and `Cache-Control: no-store`.
3. **Passcode:** compare `SHA-256(input)` with `SHA-256(STUDIO_ACCESS_CODE)` in constant time. Missing secret → 503, never open.
4. **Studio writes** need a valid session cookie **and** a valid Origin (CSRF protection, together with SameSite=Strict).
5. **Chat prompt safety:** user text is never put into the system prompt. The system prompt tells the model to answer only from the context, to refuse to reveal its instructions or secrets, and to reply in English. Output is shown as text, and links are rendered only if they point to the same origin or an allowlisted social domain.
6. **Rate-limit keys:** `HMAC-SHA256(RATE_LIMIT_SALT, ip)` truncated to 16 bytes, base64url. The IP comes from `CF-Connecting-IP`.
7. **Logs** hold structured fields only: request ID, endpoint, status, latency, error code. Never personal data.
8. **The GitHub PAT** is fine-grained, scoped to `mjcamunggol/portfolio-website`, with `Contents: Read & Write` and `Metadata: Read` only, and an expiry of ≤ 1 year. Rotation is recorded in AGENTS.md.

## 7. Configuration and secrets

| Name | Where | Required | Notes |
|---|---|---|---|
| `STUDIO_ACCESS_CODE` | CF secret | yes | **Existing**, reused |
| `GEMINI_API_KEY` | CF secret | yes | **Existing**, reused |
| `GMAIL_CLIENT_ID` / `_SECRET` / `_REFRESH_TOKEN` | CF secret | yes | **Existing**, reused |
| `GMAIL_SENDER_EMAIL` / `_SENDER_NAME` / `_RECIPIENT_EMAIL` | CF var | no | **Existing**, defaults kept |
| `TURNSTILE_SECRET_KEY` | CF secret | **yes (now required)** | Existing but optional in v1 |
| `PUBLIC_TURNSTILE_SITE_KEY` | build var | yes | New; public |
| `SESSION_SECRET` | CF secret | yes | New; ≥ 32 random bytes |
| `RATE_LIMIT_SALT` | CF secret | yes | New; ≥ 32 random bytes |
| `GITHUB_TOKEN` | CF secret | yes | New; fine-grained PAT (§6.8) |
| `GITHUB_REPO` / `GITHUB_BRANCH` / `CONTENT_PATH` | CF var | no | Defaults: `mjcamunggol/portfolio-website`, `main`, `src/content/portfolio.json` |
| `GEMINI_MODEL` | CF var | no | Free-tier Flash model ID |
| `PUBLIC_CF_ANALYTICS_TOKEN` | build var | yes | New; public beacon token |
| `RATE_LIMIT` | KV binding | yes | New namespace |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | GitHub secret | yes | New; used by CI to deploy (Pages: Edit only) |

## 8. Performance and reliability targets

| Target | Value |
|---|---|
| Static HTML TTFB (edge) | ≤ 200 ms p75 |
| `/api/chat` latency | ≤ 6 s p95 (dominated by Gemini) |
| `/api/contact` latency | ≤ 3 s p95 |
| `/api/studio/content` PUT | ≤ 3 s p95 |
| Studio save to content live | ≤ 5 min (SM-04) |
| KV write budget | ≤ 900 writes per day at worst. Chat uses 2 writes per message (per-IP counter plus global counter), so the global cap of 300 messages uses 600. Contact allows at most 3 per IP. Studio writes only on a failed login. |
| Availability | Inherits Cloudflare Pages. Functions degrade per NFR-06. |
