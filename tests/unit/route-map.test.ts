import { describe, expect, it } from 'vitest';
import {
  buildRouteMap,
  MAP_H,
  MAP_W,
  MAX_STATIONS,
  pathD,
  type StationProject,
} from '../../src/lib/route-map.ts';
import { parseColor, trainHead } from '../../src/lib/route-map-gl.ts';
import { linesLabel } from '../../src/islands/RouteMap.tsx';

const project = (slug: string, audiences: StationProject['audiences']): StationProject => ({
  slug,
  title: slug,
  summary: `${slug} summary`,
  audiences,
});
const list = (prefix: string, n: number, audiences: StationProject['audiences']) =>
  Array.from({ length: n }, (_, i) => project(`${prefix}-${i}`, audiences));
const both = (eng: number, auto: number) =>
  buildRouteMap([
    { audience: 'engineering', projects: list('e', eng, ['engineering']) },
    { audience: 'automation', projects: list('a', auto, ['automation']) },
  ]);

describe('T-47 route map geometry (ADR-09)', () => {
  it('draws one station per visible project on each line, plus two interchanges', () => {
    const map = both(3, 5);
    expect(map.stations.filter((s) => s.on === 'engineering')).toHaveLength(3);
    expect(map.stations.filter((s) => s.on === 'automation')).toHaveLength(5);
    expect(map.stations.filter((s) => s.on === 'interchange')).toHaveLength(2);
  });

  it('caps the stations per line and handles an empty line', () => {
    const map = both(40, 0);
    expect(map.stations.filter((s) => s.on === 'engineering')).toHaveLength(MAX_STATIONS);
    expect(map.stations.filter((s) => s.on === 'automation')).toHaveLength(0);
  });

  it('keeps everything inside the map box, with stations in order along their line', () => {
    const map = both(6, 6);
    for (const l of map.lines) {
      for (const [x, y] of l.points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(MAP_W);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(MAP_H);
      }
      const own = map.stations.filter((s) => s.on === l.audience);
      const along = own.map((s) => s.s);
      expect(along).toEqual([...along].sort((a, b) => a - b));
      for (const s of own) {
        expect(s.s).toBeGreaterThan(0);
        expect(s.s).toBeLessThan(l.length);
      }
    }
  });

  it('gives both lines the same length, so trains keep the same timing', () => {
    const map = both(1, 1);
    expect(map.lines[0]!.length).toBeCloseTo(map.lines[1]!.length);
    expect(map.length).toBeCloseTo(map.lines[0]!.length);
  });

  it('ties each station to its project, and gives a two-track project a station on each line', () => {
    const shared = project('shared', ['engineering', 'automation']);
    const map = buildRouteMap([
      { audience: 'engineering', projects: [shared, project('e', ['engineering'])] },
      { audience: 'automation', projects: [shared] },
    ]);
    expect(map.stations.filter((s) => s.slug === 'shared').map((s) => s.on)).toEqual([
      'engineering',
      'automation',
    ]);
    expect(map.projects.map((p) => p.slug)).toEqual(['shared', 'e']);
    expect(map.stations.filter((s) => s.on === 'interchange' && s.slug)).toHaveLength(0);
  });

  it('names the lines a project runs on', () => {
    expect(linesLabel(['engineering'])).toBe('Engineering line');
    expect(linesLabel(['engineering', 'automation'])).toBe('Engineering and Automation lines');
  });

  it('moves trains forward and wraps them, so arrivals can be detected', () => {
    const len = 1000;
    const a = trainHead(len, 0, 0, 1);
    const b = trainHead(len, 0, 0, 1.5);
    expect(b).toBeGreaterThan(a);
    for (let t = 0; t < 60; t += 0.7) {
      const h = trainHead(len, 1, 1, t);
      expect(h).toBeGreaterThanOrEqual(-60);
      expect(h).toBeLessThan(len + 160 + 260 - 60);
    }
  });

  it('writes SVG path data from the points', () => {
    expect(
      pathD([
        [0, 1],
        [2, 3],
      ]),
    ).toBe('M0 1 L2 3');
  });

  it('reads token colours for the shader', () => {
    expect(parseColor('#ff0000')).toEqual([1, 0, 0]);
    expect(parseColor(' #fff ')).toEqual([1, 1, 1]);
    expect(parseColor('rgb(0, 51, 255)')).toEqual([0, 0.2, 1]);
    expect(parseColor('oklch(0.5 0.1 20)')).toBeNull();
  });
});
