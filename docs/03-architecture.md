# 03 — System Architecture

**Status:** Draft · **Date:** 2026-12-20
**Related:** [01-prd.md](01-prd.md) · [02-srs.md](02-srs.md) · [04-roadmap.md](04-roadmap.md) · [../AGENTS.md](../AGENTS.md)

---

## 1. Overview

```
                    ┌──────────────────────── GitHub: mjcamunggol/portfolio-website ──────────────────────┐
                    │  main  ── src/content/portfolio.json (single content source)                        │
   Owner (R-03) ───►│  ▲ commit (Contents API)                     push ──► GitHub Actions                │
   /studio          │  │                                                   lint · test · build · e2e/axe  │
                    └──┼───────────────────────────────────────────────── · lighthouse · resume PDFs ─────┘
                       │                                                            │ wrangler pages deploy
                       │                                                            ▼
 ┌─────────────────────┴───────────────────────── Cloudflare (free tier) ───────────────────────────────────┐
 │  Pages (static dist/)  ── HTML/CSS/islands, media, PDFs, _headers, _redirects                            │
 │  Pages Functions       ── /api/chat  /api/contact  /api/studio/*  /project (legacy redirect)            │
 │  Workers KV            ── RATE_LIMIT namespace (fixed-window counters, TTL)                             │
 │  Web Analytics · Turnstile                                                                               │
 └───────────┬───────────────────────────┬──────────────────────────────┬───────────────────────────────────┘
             ▼                           ▼                              ▼
       Gemini API                  Gmail API (OAuth                GitHub REST API
       (chat)                      refresh token)                  (Studio read/commit)
```

**Core principle:** the public site is entirely static. Its content is baked in at build time, so the network only adds risk on the Functions side. Functions do just four things: chat, contact, Studio, and the one legacy redirect.

## 2. Architecture decisions

| ADR | Decision | Why | Alternatives rejected |
|---|---|---|---|
| ADR-01 | **Astro 7 with `output: "static"`**, deployed to Cloudflare Pages, and a separate `functions/` directory for Pages Functions. No SSR adapter. | Ships zero JS by default and adds islands only where something is interactive. Fixes the v1 problems of empty-shell SEO and slow loading. Content collections with Zod make the data typed. Free. Functions sit next to the static output with no adapter coupling. | **Next.js:** heavier runtime; on Cloudflare it needs OpenNext; overkill for one owner. **SvelteKit:** good, but SSR adapter complexity for no benefit here. **Eleventy:** no built-in islands or typed content. **Keep vanilla:** that is the v1 problem. |
| ADR-02 | **Preact** for islands (`@astrojs/preact`) | About 4 KB runtime. Enough for the chat widget, the contact form, project filters and the Studio editor's nested forms. | React (≈ 45 KB); hand-written vanilla JS for Studio's nested array editing (too much code to maintain). |
| ADR-03 | **One JSON content file**, `src/content/portfolio.json`, loaded into Astro through `file()` loaders per collection, all validated by `shared/schema.ts` | Studio commits atomically with a single blob `sha`, so conflict detection is trivial. It keeps the v1 mental model. ~40 KB is well within limits. | One file per entry (Markdown collections): Studio would need multi-file commits through the Git Data API, and partial-commit failure modes. |
| ADR-04 | **GitHub Actions builds, tests and deploys** with `wrangler pages deploy dist` (Direct Upload). Cloudflare's own Git build is turned off. | Deploys are *gated* on tests and Lighthouse (NFR-10). The runner already has Playwright, so it can generate the resume PDFs. Studio commits deploy through the same pipeline. | Cloudflare Git builds: they deploy even when CI fails, and generating PDFs inside the CF build image is fragile. Verified at T-00 (see the ADR-04 note below): the existing Git-connected project can take `wrangler pages deploy` uploads, so no new project is needed. |
| ADR-05 | **Workers KV fixed-window rate limiting**, with keys `rl:<scope>:<hmac(ip)>:<window>` and a TTL equal to the window (minimum 60 s) | Free. Survives across isolates, unlike v1's in-memory `Map`. | Durable Objects: exact counts, but they need a separate Worker script, which is more moving parts. Workers Rate Limiting binding: unconfirmed for Pages Functions. In-memory: resets per isolate, so it doesn't really work. **Trade-off accepted:** KV is eventually consistent (≈ 60 s), so limits are approximate. That's fine at portfolio scale. |
| ADR-06 | **Contact sends one email, to the owner only.** The visitor sees a reference ID on screen. The v1 confirmation email to the visitor is removed. | A form that emails whatever address the visitor typed can be abused to spam third parties, and it doubles Gmail quota use. | Keep the confirmation email behind Turnstile: still abusable, and of little value to the visitor. |
| ADR-07 | **The Studio shell is a static, unlisted page.** All authority is enforced by the API (session cookie + Origin). | Simpler than v1, where the server delivered the UI as an HTML payload. The editor code holds no secrets. The hiding (no links, noindex, robots, no sitemap entry) is for discoverability, not security. | Server-delivered UI (v1): complex, string-built HTML that is hard to test. |
| ADR-08 | **Resume PDFs are generated by Playwright in CI** from the built `/resume` and `/resume/va` pages, written into `dist/resume/` before deploy | The PDF can never drift from the site (SM-05). Free. | Committing a static PDF by hand (v1 drift problem). Cloudflare Browser Rendering: quota and plan limits are uncertain. |
| ADR-09 | **The 3D badge is dropped by default.** Any WebGL the design brings back must be its own lazily loaded island, with a static fallback and support for reduced motion. **2026-12-21:** the badge stays dropped; the one WebGL piece is the home cover's route map (T-47), plain WebGL with no Three.js, which meets these rules. | Three.js was the largest piece of v1's slow first load. | — |
| ADR-10 | **Cloudflare Web Analytics** (cookieless beacon) | Free, needs no consent banner, already on Cloudflare. | GA4 (cookies plus a consent banner), Plausible (paid). |
| ADR-11 | **The chat context is generated at build time** (`scripts/build-chat-context.ts` → `functions/_generated/chat-context.json`, bundled into the Function) | Saves an asset fetch on every request (v1 called `ASSETS.fetch`). The context matches the deployed content exactly. | Fetching the JSON at runtime. |

### ADR-04 note: T-00 findings (2026-12-20)

- **The live site is a Git-connected Cloudflare Pages project.** Every commit on `main` has a `Cloudflare Pages` check run from the `cloudflare-workers-and-pages` app. `/api/chat` answers 405 to a GET, so the Functions are live there.
- **Wrangler uploads work on Git-connected projects.** Cloudflare's Direct Upload docs say existing Git-integrated projects can still create deployments manually with `wrangler pages deploy`. What can't be done is converting the project to Direct Upload, or using dashboard drag and drop.
- **Plan:** keep the existing project and its secrets. At cutover (T-61), go to Settings → Build → Branch control, turn off automatic production deployments, and set preview branches to None. From then on, CI deploys with wrangler.
- **Until cutover:** Cloudflare's Git integration also builds *preview* deployments for pushed branches, `v2` included, using the v1 build settings. Turn preview branch builds off (or exclude `v2`) **before pushing `v2`**.
- **Project name:** still needs confirming in the dashboard; `.env.example` mentions `portfolio-website`. Note that `portfolio-website.pages.dev` belongs to an unrelated site, so this project's `*.pages.dev` hostname has a suffix. It goes into the CI deploy step and the origin allowlist (SRS §6.1).
- **A second copy is published to GitHub Pages** (`mjcamunggol.github.io/portfolio-website/`, built by the `pages-build-deployment` workflow). It duplicates content for search engines and its Functions don't work. It gets turned off at cutover (T-65).
- **The repo is public**, so GitHub Actions minutes are unlimited (RISK-02 closed).

## 3. Module boundaries

| Module | Path | Responsibility | Depends on |
|---|---|---|---|
| **Schema** | `shared/schema.ts` | Zod schema for v2, the exported types, and cross-field checks (unique slugs and ids, media files exist when run at build) | zod |
| **Content access** | `src/lib/content.ts` | Typed getters: `getProfile()`, `getProjects({audience, featured})`, `getResume(variant)`. The only place components read data from. | Astro content collections, Schema |
| **Resume selection** | `src/lib/resume.ts` | Pure function `(content, variant) → ResumeModel`: filters by audience, orders, applies `maxProjects` and `maxCerts` | Schema types |
| **Pages** | `src/pages/**` | Routing and composing sections. No logic beyond calling Content access. | Content access, components |
| **Components / islands** | `src/components/**`, `src/islands/**` | **Owned by the design skill.** They take typed props and never read JSON directly. | Content types |
| **Function kit** | `functions/_lib/` | `http.ts` (envelope, errors, request ID), `origin.ts`, `ratelimit.ts` (KV), `session.ts` (HMAC), `crypto.ts` (constant-time compare, IP hash), `env.ts` (typed env, fails closed when something is missing) | Web Crypto, KV |
| **Integrations** | `functions/_lib/gemini.ts`, `gmail.ts`, `github.ts`, `turnstile.ts` | Thin clients that each throw an `UpstreamError` | fetch |
| **Endpoints** | `functions/api/**`, `functions/project.ts` | Parse → guard (origin, size, rate limit, auth) → act → respond | Function kit, Integrations, Schema |
| **Build scripts** | `scripts/` | `migrate-v1.ts`, `check-data.ts`, `build-chat-context.ts`, `generate-resume-pdf.ts`, `check-facts.ts` | Schema |

**Hard rule:** `shared/` must not import from `src/` or `functions/`. `functions/` must not import from `src/`. Both may import `shared/`.

## 4. Data storage

### 4.1 Content (git)
- `src/content/portfolio.json` holds the canonical content (schema in SRS §3).
- `public/media/**` holds images, videos and posters (migrated from `pictures/` and `techstack/`). `public/certificates/**` holds the PDFs and `thumbs/`.
- History, audit trail and rollback all come from git.

### 4.2 Workers KV: `RATE_LIMIT` namespace

| Key pattern | Value | TTL | Written when |
|---|---|---|---|
| `rl:chat:<ipHash>:<floor(now/600s)>` | count (string int) | 600 s | every chat request |
| `rl:chat-global:<YYYYMMDD>` | count | 86,400 s | every chat request |
| `rl:contact:<ipHash>:<floor(now/3600s)>` | count | 3,600 s | every contact request that passes validation |
| `rl:studio-fail:<ipHash>:<floor(now/900s)>` | count | 900 s | only on a failed login |
| `rl:studio-save:<sessionIat>:<floor(now/3600s)>` | count | 3,600 s | every save |

There are no indexes: KV is accessed by key only. Values are read, incremented, then written. Races between parallel requests can under-count by a few, which is acceptable (ADR-05).

### 4.3 No other storage
No database. Contact messages exist only in the owner's Gmail. Chat transcripts exist only in the visitor's browser memory and are gone on reload.

## 5. Request flows

### 5.1 Public page view
`GET /` → the Pages edge serves `dist/index.html` (static, with long-cache hashed assets) → the analytics beacon loads after `load` → the chat island loads on `client:idle` or when first clicked.

### 5.2 Chat (API-01)
```
browser ─POST /api/chat─► origin check ─► size ≤ 8KB ─► zod parse ─► KV: per-IP + global counters
   ─► over limit? 429 ─► gemini.generate(system + chat-context.json + last ≤10 turns)
   ─► 200 { reply }  |  upstream fail → 502 UPSTREAM_ERROR (UI shows fallback + email link)
   KV unavailable → 429 (fail closed, NFR-06)
```

### 5.3 Contact (API-02)
```
browser ─POST─► origin ─► size ─► zod ─► honeypot empty? ─► turnstile.verify(token, ip)
   ─► KV per-IP counter (skipped if KV down) ─► gmail.getAccessToken(refresh) ─► gmail.send(owner)
   ─► 200 { referenceId }
```

### 5.4 Studio session lifecycle (API-03 to API-05)
```
POST /api/studio/session {code}
  origin ─► KV fail-counter ≥5? 429 ─► constantTimeEq(sha256(code), sha256(STUDIO_ACCESS_CODE))
    fail → KV fail-counter++ → 401 INVALID_CREDENTIALS
    ok   → token = b64u({iat,exp:+4h,v}) + "." + b64u(HMAC(SESSION_SECRET, payload))
           Set-Cookie __Host-studio (HttpOnly, Secure, SameSite=Strict, Max-Age=14400) → 200
Every /api/studio/* request: parse cookie → verify HMAC → check exp → else 401
DELETE → Set-Cookie with Max-Age=0
Revoke all: rotate SESSION_SECRET
```

### 5.5 Studio save to deploy (API-06, API-07)
```
GET  /api/studio/content ─► github.getContents(CONTENT_PATH, BRANCH) ─► {content, sha}
 ... owner edits in Preact editor (client-side zod validation for instant feedback) ...
PUT  /api/studio/content {content, sha, message}
   ─► session ─► origin ─► size ≤512KB ─► KV save counter ─► schema.parse (server is authoritative)
   ─► github.putContents(path, base64(json), sha, message)
        409/422 sha mismatch → 409 CONFLICT (UI: reload latest, re-apply)
   ─► 200 {commitSha, newSha}
GitHub push → Actions CI (≈3–4 min) → all gates pass → wrangler pages deploy → live
```

### 5.6 CI/CD pipeline (`.github/workflows/ci.yml`)
```
on: push(main), pull_request
jobs:
  verify:  npm ci → typecheck → lint → check:data → test (vitest: schema, lib, functions)
  build:   check:data → astro build → build-chat-context → upload dist artifact
  e2e:     serve dist → playwright (smoke, no-JS, redirects*, axe) → generate resume PDFs into dist
  lhci:    lighthouse-ci against served dist (assert ≥0.90 all categories)
  deploy:  (main only, needs all) wrangler pages deploy dist --project-name <project> --branch main
pull_request → deploy to preview branch (pages.dev preview URL) instead of production
```
\*Redirect tests run against `wrangler pages dev dist`, which emulates `_redirects` and the Functions.

## 6. External integrations

| Service | Purpose | Auth | Free-tier limit that matters | Failure behavior |
|---|---|---|---|---|
| Gemini API | Chat replies | `GEMINI_API_KEY` | RPM and RPD caps on the free model | 502, and the UI shows a fallback |
| Gmail API | Contact email | OAuth refresh token (`gmail.send`) | Daily send quota (well above need) | 502, and the UI shows the email address |
| Cloudflare Turnstile | Bot check on contact | site key and secret key | Free | `BOT_CHECK_FAILED` |
| GitHub REST (Contents) | Studio read and commit | Fine-grained PAT | 5,000 requests per hour | 502 or 409 |
| GitHub Actions | CI, PDFs, deploy | — | Public repo: unlimited. Private: 2,000 min/mo (≈ 6 min per run → about 300 runs/mo) | The deploy does not happen, and the live site keeps the last good build |
| Cloudflare Web Analytics | Traffic | Beacon token | Free | The site is unaffected |

## 7. Failure modes

| ID | Failure | Impact | Mitigation |
|---|---|---|---|
| FM-01 | A Studio commit has valid schema but broken copy (a typo) | Wrong content goes live | Git revert from Studio history (P2) or GitHub. Deploy is gated on tests, not on prose. |
| FM-02 | CI fails after a Studio commit | Content is committed but not live | The live site keeps the previous build. The owner sees the failure through GitHub notifications (FR-20 in P2). |
| FM-03 | Two Studio tabs save | The later save would overwrite the earlier one | `sha` optimistic lock returns 409 (API-07) |
| FM-04 | The KV write quota (1k/day) is used up | Rate limits can't count | Chat fails closed (429). Contact relies on Turnstile alone. Studio login fails closed. |
| FM-05 | Gemini free-tier quota is used up | Chat is unavailable | 429 or 502 mapped to a friendly fallback. Global daily cap of 300 to stay under the quota. |
| FM-06 | The GitHub PAT expires | Studio can't save | 502 with the code `UPSTREAM_ERROR` and the message "GitHub token rejected". A rotation date is noted in AGENTS.md. |
| FM-07 | A secret is missing in production | The endpoint would be insecure | `env.ts` fails closed with 503 `MISCONFIGURED` |
| FM-08 | A prompt injection through chat | The model says something off-brand | System prompt guardrails, a context-only answering policy, no tools or actions available to the model, output rendered as text |
| FM-09 | Content references a missing media file | Broken image | `check:data` checks that the file exists, and the build fails |
| FM-10 | A legacy deep link is missed | 404 for old shared links | The redirect table test (T-TEST-06) |

## 8. Trade-offs accepted

- **Approximate rate limits** (KV consistency, ADR-05) in exchange for zero cost and no extra Worker.
- **Saves take minutes to go live** (Studio commit, then CI, then deploy). That is the price of gated deploys and a git audit trail. There is no instant preview of a saved change. An *unsaved* preview inside Studio can come later.
- **The Studio editor code is public**, though unlinked. Security relies on the API, not on the UI being hidden (ADR-07).
- **One content file:** a whole-file `sha` lock means two edits to different sections still conflict. That's acceptable with one editor.
