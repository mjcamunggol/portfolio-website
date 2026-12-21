/**
 * T-47 / ADR-09: the WebGL layer of the home cover's route map. It renders an
 * empty canvas over the static SVG (RouteMap.astro), waits for the SVG's
 * draw-in to finish, then loads the renderer and fades in on the same
 * geometry, so the hand-off is invisible. With reduced motion, or without
 * WebGL, it never starts and the SVG stays. Decorative: aria-hidden.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { RouteMapData } from '../lib/route-map.ts';

const REDUCED = '(prefers-reduced-motion: reduce)';

export default function RouteMap({ map }: { map: RouteMapData }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const host = canvas.closest<HTMLElement>('[data-route-map]');
    const motion = window.matchMedia(REDUCED);
    let stop: (() => void) | null = null;
    let starting = false;
    let cancelled = false;

    const off = () => {
      stop?.();
      stop = null;
      canvas.dataset['state'] = 'off';
      if (host) delete host.dataset['gl'];
    };

    const on = async () => {
      if (motion.matches || stop || starting) return;
      starting = true;
      try {
        const svg = host?.querySelector('svg');
        const drawing = svg && 'getAnimations' in svg ? svg.getAnimations({ subtree: true }) : [];
        await Promise.all(drawing.map((a) => a.finished.catch(() => undefined)));
        const { startRouteMap } = await import('../lib/route-map-gl.ts');
        if (cancelled || motion.matches) return;
        stop = startRouteMap(canvas, map, {
          onReady: () => {
            canvas.dataset['state'] = 'running';
            if (host) host.dataset['gl'] = 'on';
          },
          onLost: () => {
            stop = null;
            off();
          },
        });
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
      off();
    };
  }, [map]);

  return <canvas ref={ref} class="route-map-gl" aria-hidden="true" data-state="off" />;
}
