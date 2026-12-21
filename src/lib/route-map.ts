/**
 * T-47 / ADR-09: the geometry of the home cover's route map. The static SVG
 * (RouteMap.astro) and the WebGL renderer (route-map-gl.ts) both draw from
 * this, so the canvas can fade in over the SVG without a visible jump.
 *
 * Map units: a 1000 × 240 box. The two tracks share a corridor at each end
 * and split around their stations in the middle, like a schematic transit
 * map (octilinear: horizontal runs and 45° bends only).
 */
import type { Audience } from './content.ts';

export const MAP_W = 1000;
export const MAP_H = 240;
export const LINE_WIDTH = 8;
/** Outer radius of a station marker, and the width of its ring. */
export const STATION_R = 9;
export const STATION_RING = 3.5;
/** Half the gap between the two lines in the shared corridor. */
export const INTERCHANGE_HALF = 10;
/** Most stations drawn per line, so a long project list stays legible. */
export const MAX_STATIONS = 12;

export type Point = readonly [number, number];

export interface MapLine {
  audience: Audience;
  points: Point[];
  length: number;
}

export interface MapStation {
  x: number;
  y: number;
  /** The line it sits on, or both at an interchange. */
  on: Audience | 'interchange';
  /** Distance along the line from its first point, in map units. */
  s: number;
  /** The project this station stands for (none at an interchange). */
  slug?: string;
}

/** What the station board shows for a project. */
export interface StationProject {
  slug: string;
  title: string;
  summary: string;
  audiences: Audience[];
}

export interface RouteMapData {
  lines: MapLine[];
  stations: MapStation[];
  length: number;
  /** Each project once, in the order its first station appears. */
  projects: StationProject[];
}

const PATHS: Record<Audience, Point[]> = {
  engineering: [
    [30, 110],
    [250, 110],
    [320, 40],
    [680, 40],
    [750, 110],
    [970, 110],
  ],
  automation: [
    [30, 130],
    [250, 130],
    [320, 200],
    [680, 200],
    [750, 130],
    [970, 130],
  ],
};

/** The shared corridor: both lines run INTERCHANGE_HALF either side of this. */
const CORRIDOR_Y = 120;
/** The two interchanges, at the ends of the corridor. */
const CORRIDOR_X = [30, 970] as const;

/** The run between the two bends, where a line's own stations sit. */
const STATION_RUN = { from: 2, to: 3 } as const;

const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Distance along the polyline to the start of point `index`. */
function lengthTo(points: Point[], index: number): number {
  let total = 0;
  for (let i = 1; i <= index; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) total += dist(a, b);
  }
  return total;
}

/**
 * One station per project on its line, in content order. A project on both
 * tracks gets a station on each line, as a real station can serve two lines.
 */
export function buildRouteMap(
  lines: { audience: Audience; projects: StationProject[] }[],
): RouteMapData {
  const mapLines: MapLine[] = [];
  const stations: MapStation[] = [];
  const projects = new Map<string, StationProject>();
  for (const { audience, projects: own } of lines) {
    const points = PATHS[audience];
    const length = lengthTo(points, points.length - 1);
    mapLines.push({ audience, points, length });

    const a = points[STATION_RUN.from];
    const b = points[STATION_RUN.to];
    if (!a || !b) continue;
    const start = lengthTo(points, STATION_RUN.from);
    const shown = own.slice(0, MAX_STATIONS);
    const n = shown.length;
    shown.forEach((project, index) => {
      const t = (index + 1) / (n + 1);
      if (!projects.has(project.slug)) projects.set(project.slug, project);
      stations.push({
        x: a[0] + (b[0] - a[0]) * t,
        y: a[1] + (b[1] - a[1]) * t,
        on: audience,
        s: start + dist(a, b) * t,
        slug: project.slug,
      });
    });
  }
  const length = Math.max(0, ...mapLines.map((l) => l.length));
  if (mapLines.length > 0) {
    stations.push({ x: CORRIDOR_X[0], y: CORRIDOR_Y, on: 'interchange', s: 0 });
    stations.push({ x: CORRIDOR_X[1], y: CORRIDOR_Y, on: 'interchange', s: length });
  }
  return { lines: mapLines, stations, length, projects: [...projects.values()] };
}

/** SVG path data for a polyline. */
export const pathD = (points: Point[]): string =>
  points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
