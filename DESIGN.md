# Design: Railway timetable

**Chosen by the owner 2026-12-21 (T-41).** Seed reference `seed:82a7832f312a6e8c`. Product truth lives in [PRODUCT.md](PRODUCT.md); the data contract in [docs/design-handoff.md](docs/design-handoff.md). Tokens live in [`src/styles/tokens.css`](src/styles/tokens.css); this file explains them.

## The world

A well-made printed railway timetable: matte paper, black ink, hairline rules, tabular figures, and coloured line routes. It is the visual form of the positioning, **dependable remote help**: everything listed, on time, readable at a glance. Two tracks become two lines: the **Engineering line** (red) and the **Automation line** (blue). Availability is a service notice.

Physical scene: a recruiter at a desk in daylight, or a client on a phone between messages. So paper (light) is the default; the dark theme is the same timetable at night, not a separate mood.

## Color (Restrained: tinted neutrals, two line colours that do real work)

| Token | Light | Dark | Job |
|---|---|---|---|
| `--paper` | `#f3f0e8` | `#111316` | Page ground |
| `--sheet` | `#fbfaf6` | `#181b1f` | Raised panels: table bodies, the chat dialog, form fields |
| `--ink` | `#17191c` | `#ebe7de` | Text, heavy rules |
| `--ink-muted` | `#55585e` | `#a3a39d` | Secondary text (≥ 6:1) |
| `--rule` | `#c9c3b5` | `#3a3d42` | Hairlines between rows (decorative) |
| `--line-eng` | `#b3301c` | `#ff7a63` | Engineering line: route, audience marker, links in that context |
| `--line-auto` | `#235a8c` | `#7fb1e6` | Automation line, and the default link/focus colour |
| `--ok` | `#1d6e3a` | `#5fc583` | "Running": available, success |
| `--warn` | `#8a5a00` | `#e3b04b` | "Delayed": rate-limited, retry later |

Every text pair is ≥ 5.2:1 in both themes. Line colours are never decoration: they mark which track a row belongs to, or an action.

## Type

One self-hosted variable family, **Archivo** (`@fontsource-variable/archivo`, width 62–125, weight 100–900), latin subset preloaded. Widths do the work a second family would:

| Role | Size (fluid) | Width / weight | Notes |
|---|---|---|---|
| Display (the name, page h1) | `clamp(2.75rem, 1.6rem + 5.5vw, 5.75rem)` | 75 / 800 | Tracking −0.03em, line-height 0.95, uppercase only on the home cover |
| Heading (section) | `clamp(1.5rem, 1.2rem + 1.4vw, 2.25rem)` | 85 / 750 | Literal names: "Projects", "Experience" |
| Table head | 0.75rem | 100 / 650 | Uppercase, tracking +0.06em, `--ink-muted` |
| Row title | 1.125rem | 100 / 650 | |
| Body | 1rem (17px root on ≥ 48rem) | 100 / 400 | Line-height 1.55, measure ≤ 68ch |
| Small / meta | 0.875rem | 100 / 450 | Periods, issuers, categories |

Figures are always `font-variant-numeric: tabular-nums`. No monospace anywhere except code in Studio's JSON tab.

## Layout

- Container `min(100% - 2 * var(--gutter), 72rem)`; gutter `clamp(1rem, 4vw, 2.5rem)`.
- Sections are **timetable panels**: a heavy 3px ink rule on top, the literal section name, then rows. No cards, no section numbers.
- Rows are a grid: on ≥ 48rem, `[title] 1fr [meta] auto [line] auto`; below, they stack with meta under the title.
- Space scale (rem): 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6. Section gap 4–6. More space above a heading than below.
- Works from 320 px. Tables never scroll sideways: they reflow.

## Components

- **Cover (home intro):** the name at display size; title and subtitle as the route description; the service notice row ("Service status" + a filled dot in `--ok` + the availability label); the two line routes, each a link with a coloured 4px track and a station dot, going to `/projects?audience=…`; the content CTAs as plain buttons. Photo sits inside the cover as a small framed portrait, not a hero image.
- **Line marker (`Audiences`):** a short coloured bar plus the line name. Both lines shown when an item serves both.
- **Project row:** title (link), result-first summary, category and period in the meta column, line markers. The whole row is not a link; the title is.
- **Project page:** a "route" header (title, headline, a facts strip of category, role, period), then stops: overview and each section as a numbered stop on a vertical line in the project's line colour. Prev/next as "Previous service / Next service".
- **Certifications:** grouped `<details>` per category styled as fold-out timetable panels, closed by default; each row: title, issuer, date, PDF and Verify links.
- **Buttons:** primary = ink fill, paper text, radius 4px; secondary = 1px ink border. Pills only for line markers' compact form.
- **Focus:** 2px `--line-auto` outline, 3px offset, on everything.

## Depth

Flat paper. Elevation only for things that float: the chat dialog and its launcher, `--shadow-float: 0 12px 32px -12px rgb(0 0 0 / 0.28), 0 2px 6px rgb(0 0 0 / 0.08)`. Panels use rules, never shadows. Radius: 4px controls, 8px dialog and media.

## Motion

- **The authored moment:** on the home cover, the two line routes draw in from left to right (`clip-path` inset, 700ms, `cubic-bezier(0.16, 1, 0.3, 1)`), the second 120ms after the first, then the station dots appear. Nothing else on the page animates on load.
- Interaction: row hover tints to `--sheet` (120ms); `<details>` open with no animation; the chat dialog rises 8px and fades in (200ms, same ease-out), and closes faster (140ms).
- `prefers-reduced-motion: reduce`: routes are already drawn, the dialog only fades, no transforms.

## State vocabulary (islands)

Borrowed from service notices, always with a plain sentence after it:

| State | Label | Colour |
|---|---|---|
| Available / success | Running | `--ok` |
| Rate-limited, retry later | Delayed | `--warn` |
| Upstream down, offline, error | Not in service | `--line-eng` |
| Loading | Arriving… | `--ink-muted` |

The plain sentence carries the meaning; the label never stands alone. Every failure shows the email fallback.

## WebGL (ADR-09)

**No.** The timetable is paper and ink; a 3D piece would fight it and spend the budget. T-47 is not needed.

## Copy lengths (for T-48)

| Field | Target |
|---|---|
| `intro.headline` | ≤ 32 characters |
| `intro.subtitle` | ≤ 140 characters |
| `intro.eyebrow` | ≤ 60, no `//` code costume (shown as the route description, not above the name) |
| `about.paragraphs` | 2 paragraphs, each ≤ 300 characters |
| `project.summary` | ≤ 160 characters, result first |
| `project.headline` | ≤ 70 characters |
| `experience.bullets` | ≤ 140 characters each, ≤ 4 per role |
| `skills.subtitle` | ≤ 60 characters |

## Do / don't

**Do:** rules and rows; tabular figures; literal labels; line colours only where they mean a track or an action; real content at full density.

**Don't:** cards, gradients, glass, glows, eyebrow labels above headings, section numbers, big-number stat heroes, monospace costume, emoji or unicode icons, the v1 teal or dark-neon look.
