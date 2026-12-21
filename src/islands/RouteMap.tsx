/**
 * T-47 / ADR-09: the live layer of the home cover's route map.
 *
 * - Station links: each station is a real link to its project, in an SVG
 *   overlay positioned by attributes (no inline styles, for the CSP), so
 *   keyboard, screen-reader and no-JS visitors get them too.
 * - Station board: the project for the station being hovered or focused, or
 *   the one a train is arriving at. Server-rendered with the first project.
 *   On narrow screens it sits below the map with Previous / Next.
 * - WebGL: an empty canvas over the static SVG (RouteMap.astro). Once the
 *   SVG's draw-in ends, the renderer loads and fades in on the same geometry.
 *   With reduced motion or without WebGL it never starts; the SVG stays and
 *   the board does not advance on its own.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Audience } from '../lib/content.ts';
import { MAP_H, MAP_W, type RouteMapData, type StationProject } from '../lib/route-map.ts';
import type { RouteMapHandle } from '../lib/route-map-gl.ts';
import './RouteMap.css';

const REDUCED = '(prefers-reduced-motion: reduce)';
/** How long the board keeps a project after the pointer or focus leaves it. */
const RELEASE_MS = 1200;
/** Fewest milliseconds between two train-driven board changes. */
const ARRIVAL_GAP_MS = 6000;
/** After Previous / Next, trains leave the board alone for this long. */
const NAV_HOLD_MS = 10000;

const LINE_NAME: Record<Audience, string> = {
  engineering: 'Engineering',
  automation: 'Automation',
};

export const linesLabel = (audiences: readonly Audience[]): string =>
  audiences.length > 1
    ? `${audiences.map((a) => LINE_NAME[a]).join(' and ')} lines`
    : audiences[0]
      ? `${LINE_NAME[audiences[0]]} line`
      : '';

/** The board's short form: its colour marks already name both lines. */
const boardLabel = (audiences: readonly Audience[]): string =>
  audiences.length > 1 ? 'Both lines' : linesLabel(audiences);

type Source = 'default' | 'user' | 'train';

export default function RouteMap({ map }: { map: RouteMapData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<RouteMapHandle | null>(null);
  const [shown, setShown] = useState<{ slug: string | undefined; source: Source }>({
    slug: map.projects[0]?.slug,
    source: 'default',
  });

  const bySlug = useMemo(() => new Map(map.projects.map((p) => [p.slug, p])), [map]);
  const project: StationProject | undefined = shown.slug ? bySlug.get(shown.slug) : undefined;
  const shownSlug = useRef(shown.slug);
  shownSlug.current = shown.slug;
  const indicesOf = (slug: string | undefined): number[] =>
    map.stations.flatMap((s, i) => (slug && s.slug === slug ? [i] : []));

  // Who holds the board: a hovered or focused station, or Previous / Next until a time.
  const hold = useRef({ slug: null as string | null, until: 0, lastTrain: 0 });
  const release = useRef<number | undefined>(undefined);

  const grab = (slug: string) => {
    window.clearTimeout(release.current);
    hold.current.slug = slug;
    setShown({ slug, source: 'user' });
  };
  const keep = () => window.clearTimeout(release.current);
  const letGo = () => {
    window.clearTimeout(release.current);
    release.current = window.setTimeout(() => {
      hold.current.slug = null;
    }, RELEASE_MS);
  };
  const step = (by: number) => {
    const list = map.projects;
    if (list.length === 0) return;
    const at = list.findIndex((p) => p.slug === shown.slug);
    const next = list[(at + by + list.length) % list.length];
    if (!next) return;
    hold.current.until = performance.now() + NAV_HOLD_MS;
    setShown({ slug: next.slug, source: 'user' });
  };

  // A train reached station `index`: show its project, unless someone is choosing.
  const arrive = useRef((index: number) => {
    const now = performance.now();
    const h = hold.current;
    if (h.slug || now < h.until || now - h.lastTrain < ARRIVAL_GAP_MS) return;
    const slug = map.stations[index]?.slug;
    if (!slug) return;
    h.lastTrain = now;
    setShown({ slug, source: 'train' });
  });

  // Highlight every station of the shown project, on the canvas and the SVG.
  useEffect(() => {
    const indices = indicesOf(shown.slug);
    glRef.current?.setActive(indices);
    const host = canvasRef.current?.closest<HTMLElement>('[data-route-map]');
    host?.querySelectorAll('[data-station]').forEach((el) => {
      const i = Number(el.getAttribute('data-station'));
      if (indices.includes(i)) el.setAttribute('data-active', '');
      else el.removeAttribute('data-active');
    });
  }, [shown.slug, map]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const host = canvas.closest<HTMLElement>('[data-route-map]');
    const motion = window.matchMedia(REDUCED);
    let starting = false;
    let cancelled = false;

    const off = () => {
      glRef.current?.stop();
      glRef.current = null;
      canvas.dataset['state'] = 'off';
      if (host) delete host.dataset['gl'];
    };

    const on = async () => {
      if (motion.matches || glRef.current || starting) return;
      starting = true;
      try {
        const svg = host?.querySelector('svg[data-static]');
        const drawing = svg && 'getAnimations' in svg ? svg.getAnimations({ subtree: true }) : [];
        await Promise.all(drawing.map((a) => a.finished.catch(() => undefined)));
        const { startRouteMap } = await import('../lib/route-map-gl.ts');
        if (cancelled || motion.matches) return;
        const handle = await startRouteMap(canvas, map, {
          onReady: () => {
            canvas.dataset['state'] = 'running';
            if (host) host.dataset['gl'] = 'on';
          },
          onLost: () => {
            glRef.current = null;
            off();
          },
          onArrive: (i) => arrive.current(i),
        });
        if (cancelled || motion.matches) {
          handle?.stop();
          off();
          return;
        }
        glRef.current = handle;
        // Highlight whatever the board already shows.
        glRef.current?.setActive(indicesOf(shownSlug.current));
      } finally {
        starting = false;
      }
    };

    const onMotion = () => (motion.matches ? off() : void on());
    motion.addEventListener('change', onMotion);
    void on();
    return () => {
      cancelled = true;
      motion.removeEventListener('change', onMotion);
      window.clearTimeout(release.current);
      off();
    };
  }, [map]);

  return (
    <>
      <canvas ref={canvasRef} class="route-map-gl" aria-hidden="true" data-state="off" />
      <svg
        class="route-map-hits"
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        role="group"
        aria-label="Project stations"
      >
        {map.stations.map((s, i) => {
          const p = s.slug ? bySlug.get(s.slug) : undefined;
          if (!p) return null;
          return (
            <a
              key={i}
              href={`/projects/${p.slug}`}
              aria-label={`${p.title} (${linesLabel(p.audiences)})`}
              onPointerEnter={() => grab(p.slug)}
              onPointerLeave={letGo}
              onFocus={() => grab(p.slug)}
              onBlur={letGo}
            >
              <circle class="hit" cx={s.x} cy={s.y} r="16" />
              <circle class="ring" cx={s.x} cy={s.y} r="15" />
            </a>
          );
        })}
      </svg>
      {project && (
        <div
          class="route-board"
          data-source={shown.source}
          onPointerEnter={keep}
          onPointerLeave={() => hold.current.slug && letGo()}
        >
          <div class="route-board-body" key={project.slug}>
            <p class="route-board-line">
              <span class="route-board-marks" aria-hidden="true">
                {project.audiences.map((a) => (
                  <span key={a} class="route-board-mark" data-line={a} />
                ))}
              </span>
              {boardLabel(project.audiences)}
              {shown.source === 'train' && <span class="route-board-state">Arriving</span>}
            </p>
            <p class="route-board-title">
              <a href={`/projects/${project.slug}`}>{project.title}</a>
            </p>
            <p class="route-board-summary">{project.summary}</p>
          </div>
          <div class="route-board-nav">
            <button type="button" aria-label="Previous project" onClick={() => step(-1)}>
              <Chevron flip />
            </button>
            <button type="button" aria-label="Next project" onClick={() => step(1)}>
              <Chevron />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Chevron({ flip = false }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d={flip ? 'M10 3 5 8l5 5' : 'M6 3l5 5-5 5'}
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}
