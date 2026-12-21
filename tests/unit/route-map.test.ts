import { describe, expect, it } from 'vitest';
import { buildRouteMap, MAP_H, MAP_W, MAX_STATIONS, pathD } from '../../src/lib/route-map.ts';
import { parseColor } from '../../src/lib/route-map-gl.ts';

const both = (eng: number, auto: number) =>
  buildRouteMap([
    { audience: 'engineering', count: eng },
    { audience: 'automation', count: auto },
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
