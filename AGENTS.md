# AGENTS.md — mjcamunggol.com v2

Rules for any AI agent or human working in this repo. Specs: [docs/01-prd.md](docs/01-prd.md) · [docs/02-srs.md](docs/02-srs.md) · [docs/03-architecture.md](docs/03-architecture.md) · [docs/04-roadmap.md](docs/04-roadmap.md).
When code and docs disagree, **stop and flag it**. Do not quietly pick one.

## Stack (approved)

| Concern | Choice |
|---|---|
| Site | Astro 7, `output: "static"`, TypeScript strict |
| Islands | Preact (`@astrojs/preact`), `@preact/signals` |
| Validation | Zod (one schema in `shared/schema.ts`) |
| Backend | Cloudflare Pages Functions (`functions/`), Workers KV (`RATE_LIMIT`) |
| Tests | Vitest, Playwright, @axe-core/playwright, @lhci/cli |
| Tooling | npm, Node 22 LTS, ESLint (typescript-eslint, astro), Prettier, Wrangler |
| Astro integrations | `@astrojs/preact`, `@astrojs/sitemap` |

**Adding a dependency** needs a one-line reason in the PR. Every dependency must be free and actively maintained. A dependency that ships client JS must fit the 50 KB initial-JS budget (NFR-01). **Not allowed:** UI kits that bundle large runtimes (MUI and the like), jQuery, analytics SDKs other than the Cloudflare beacon, anything that sets cookies, paid services.

## Repo layout

```
.
├── AGENTS.md
├── astro.config.mjs · tsconfig.json · wrangler.toml · lighthouserc.json · playwright.config.ts · vitest.config.ts
├── docs/                      # PRD, SRS, architecture, roadmap, design-handoff
├── shared/
│   └── schema.ts              # v2 content schema + types (imports nothing from src/ or functions/)
├── src/
│   ├── content/portfolio.json # THE content source (Studio commits here)
│   ├── content.config.ts
│   ├── lib/                   # content.ts, resume.ts (pure, tested)
│   ├── layouts/
│   ├── components/            # static .astro components (design-owned)
│   ├── islands/               # Preact: ChatWidget, ContactForm, ProjectFilters, studio/*
│   ├── styles/                # tokens + global CSS (design-owned)
│   └── pages/                 # index, projects/, resume/, privacy, 404, studio
├── functions/
│   ├── _lib/                  # http, env, origin, crypto, ratelimit, session, gemini, gmail, github, turnstile
│   ├── _generated/            # chat-context.json (build output, git-ignored)
│   ├── api/chat.ts · api/contact.ts · api/studio/session.ts · api/studio/content.ts
│   └── project.ts             # legacy ?slug= redirect
├── public/
│   ├── media/ · certificates/ · favicons, og image
│   ├── _headers · _redirects · robots.txt
├── scripts/                   # migrate-v1, check-data, check-facts, build-chat-context, generate-resume-pdf
├── tests/
│   ├── unit/ · functions/ · e2e/ · fixtures/
└── .github/workflows/ci.yml
```

Import boundaries: `shared/` imports nothing local. `functions/` may import `shared/` and `functions/_generated/`, never `src/`. Components get data **only** through `src/lib/content.ts` props, never by importing the JSON.

## Naming

- Files: components and islands `PascalCase.astro`/`.tsx`; everything else `kebab-case.ts`. Media files: `kebab-case.webp`, with no spaces.
- Content ids and slugs: `kebab-case`, matching `/^[a-z0-9-]+$/`. **A slug never changes after launch.** If one must, add a redirect.
- Error codes: `SCREAMING_SNAKE`, only from the SRS §4.1 table. Add new ones to the SRS first.
- Requirement IDs (`FR-xx`, `API-xx`, `T-xx`, `ADR-xx`) go in PR titles or bodies and in test `describe` names.
- Branches: `v2/<task-id>-<slug>` (e.g. `v2/T-25-studio-content-api`). Commits use Conventional Commits (`feat:`, `fix:`, `content(studio):`, `chore:`, `test:`, `docs:`).

## Coding standards

- TypeScript `strict`, no `any` (use `unknown` and narrow it). Parse every external input with Zod at the boundary.
- Functions: every handler follows the same order: method guard → origin → size → parse → rate limit/auth → act → envelope. **Exception:** `PUT /api/studio/content` checks the session before reading the body (method → origin → session → size → save counter → parse → act, architecture §5.5), so an anonymous caller never gets a 512 KB body read and schema-checked; saves the schema rejects still count toward the 30/hour limit. Use `functions/_lib/http.ts` helpers, never ad-hoc `new Response`.
- Fail closed when a secret or binding is missing (`MISCONFIGURED` 503). Never fall back to an insecure default.
- Logs: `console.log(JSON.stringify({ reqId, route, status, code, ms }))` only. **Never log** message bodies, emails, names, raw IPs, tokens or passcodes.
- Never put HTML strings together from user or content data without `escapeHtml`. In islands, render text as text, never as `innerHTML`.
- Public pages ship no JS unless an island needs it. Use the cheapest directive that works: `client:visible`, then `client:idle`, then `client:load` (needs a justification).
- Images: give width and height, `loading="lazy"` below the fold, Astro `<Image>` for raster sources. Videos: `preload="none"` plus a poster.
- Accessibility is required: semantic landmarks, one `h1` per page, labelled controls, visible focus, `prefers-reduced-motion` respected.
- Content copy belongs in `portfolio.json`, never hard-coded in components. UI microcopy (button labels) is fine in components.

## Content rules

- `src/content/portfolio.json` is changed **only** through Studio, or in a PR that passes `npm run check:data` and `npm run check:facts`.
- Rewriting copy is allowed. Changing facts (dates, names, URLs, numbers, issuers, verify links) is not, unless the owner says so in chat or the PR.
- Media that content references must exist under `public/`. Delete media only after checking that nothing references it.

## Env and secrets

- Real values live **only** in the Cloudflare dashboard (Pages → Settings → Variables and Secrets, for both Production and Preview) and in GitHub Actions secrets. `.env.example` lists the names. Local development uses `.dev.vars` (git-ignored).
- Never commit, echo, log or paste secret values, including in tests (use fixtures like `test-secret-…`).
- Agents do not create, rotate or enter secrets. The owner does (roadmap T-04).
- `PUBLIC_*` variables are build-time and public by design. Never put a secret in a `PUBLIC_*` variable.
- **GitHub PAT:** fine-grained, this repo only, Contents read and write plus Metadata read. Expiry and rotation date: `____-__-__` (owner fills this in at T-04).
- Full list: SRS §7.

## Verification commands

```bash
npm ci
npm run typecheck        # astro check, then tsc --noEmit -p functions
npm run lint
npm run check:data       # schema + media existence + uniqueness
npm run check:facts      # v1→v2 fact preservation (until legacy/ is deleted at T-63)
npm test                 # vitest: unit + functions
npm run build            # check:data, then astro build + build-chat-context
npm run test:e2e         # playwright vs wrangler pages dev dist (includes axe + redirects)
npm run lhci             # lighthouse CI, asserts ≥0.90
npm run resume:pdf       # writes dist/resume/*.pdf
npx wrangler pages dev dist   # local site + functions (reads .dev.vars)
```

Before you claim a task is done, run every command up to `test:e2e` and show the output. CI is the source of truth for `lhci`.

## Don'ts

- Don't push to `main` or deploy to production by hand. CI deploys.
- Don't link to `/studio` from anywhere, or add it to the sitemap.
- Don't add cookies, tracking, or third-party scripts beyond Turnstile and the Cloudflare beacon.
- Don't bring back the visitor confirmation email (ADR-06), runtime content fetching on public pages (FR-01), or in-memory rate limiting (ADR-05).
