/**
 * T-47 / ADR-09: the WebGL route map. Loaded on demand by the RouteMap island,
 * never on a page without the cover. Plain WebGL 1, one full-screen fragment
 * shader, no library: the lines, stations, trains and arrival pulses are all
 * signed-distance shapes, so every edge is antialiased at any size.
 *
 * Colours come from the page's CSS tokens and follow the theme toggle. The
 * loop pauses when the map is off screen or the tab is hidden.
 */
import type { Audience } from './content.ts';
import { LINE_WIDTH, STATION_R, STATION_RING, INTERCHANGE_HALF, MAP_W } from './route-map.ts';
import type { RouteMapData } from './route-map.ts';

const MAX_SEG = 10;
const MAX_STA = 26;
const LINE_INDEX: Record<Audience, number> = { engineering: 0, automation: 1 };

// Train timing, shared by the shader and the arrival check below.
const SPEED = 90;
const TAIL = 160;
const PERIOD_PAD = 260;
const HEAD_LEAD = 60;
const PHASE_TRAIN = 0.5;
const PHASE_LINE = 0.23;

/** Where train `k` on line `l` is at time `t`, in the line's direction of travel. */
export function trainHead(len: number, l: number, k: number, t: number): number {
  const period = len + TAIL + PERIOD_PAD;
  const x = t * SPEED + k * period * PHASE_TRAIN + l * period * PHASE_LINE;
  return (((x % period) + period) % period) - HEAD_LEAD;
}

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
#define MAX_SEG ${MAX_SEG}
#define MAX_STA ${MAX_STA}
uniform vec2 uRes;
uniform float uScale;
uniform float uTime;
uniform float uLen;
uniform vec4 uSeg[MAX_SEG];
uniform vec2 uSegMeta[MAX_SEG];
uniform int uSegCount;
uniform vec4 uSta[MAX_STA];
uniform int uStaCount;
uniform vec3 uColE;
uniform vec3 uColA;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uRule;
uniform float uDark;
uniform vec3 uPointer;
uniform float uTrains;
uniform vec2 uActive;
uniform float uActiveAmt;

const float HALF_W = ${(LINE_WIDTH / 2).toFixed(1)};
const float STA_R = ${STATION_R.toFixed(1)};
const float RING = ${STATION_RING.toFixed(2)};
const float INTER = ${INTERCHANGE_HALF.toFixed(1)};
const float TRAIN_LEN = 22.0;
const float TRAIN_R = 6.0;
const float TAIL = ${TAIL.toFixed(1)};
const float PULSE = 120.0;
const float SPEED = ${SPEED.toFixed(1)};

vec4 over(vec4 dst, vec3 c, float a) {
  return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

float head(float l, float k) {
  float period = uLen + TAIL + ${PERIOD_PAD.toFixed(1)};
  return mod(uTime * SPEED + k * period * ${PHASE_TRAIN.toFixed(2)} + l * period * ${PHASE_LINE.toFixed(2)}, period) - ${HEAD_LEAD.toFixed(1)};
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;
  float px = 1.0 / uScale;
  vec4 col = vec4(0.0);

  // The timetable's dot grid, lifted a little under the cursor.
  float near = uPointer.z * smoothstep(170.0, 0.0, length(p - uPointer.xy));
  vec2 g = p - 20.0 * floor(p / 20.0 + 0.5);
  float gr = max(1.1, 0.6 * px) * (1.0 + 0.5 * near);
  col = over(col, uRule, smoothstep(gr + px, gr - px, length(g)) * (0.35 + 0.65 * near));

  for (int li = 0; li < 2; li++) {
    float l = float(li);
    float bestD = 1e9;
    float bestS = 0.0;
    for (int i = 0; i < MAX_SEG; i++) {
      if (i >= uSegCount) break;
      if (abs(uSegMeta[i].x - l) > 0.5) continue;
      vec2 a = uSeg[i].xy;
      vec2 ba = uSeg[i].zw - a;
      vec2 pa = p - a;
      float bb = dot(ba, ba);
      float h = clamp(dot(pa, ba) / bb, 0.0, 1.0);
      float d = length(pa - ba * h);
      if (d < bestD) { bestD = d; bestS = uSegMeta[i].y + h * sqrt(bb); }
    }
    vec3 lc = mix(uColE, uColA, l);
    // Engineering runs left to right, automation right to left.
    float sDir = li == 0 ? bestS : uLen - bestS;

    float tail = 0.0;
    float body = 0.0;
    float bodyIn = 0.0;
    for (int k = 0; k < 2; k++) {
      float behind = head(l, float(k)) - sDir;
      if (behind > -16.0 && behind < TAIL) {
        float f = 1.0 - max(behind, 0.0) / TAIL;
        tail = max(tail, f * f * smoothstep(-16.0, 6.0, behind));
      }
      float along = behind < 0.0 ? -behind : max(behind - TRAIN_LEN, 0.0);
      float cd = length(vec2(along, bestD));
      body = max(body, smoothstep(TRAIN_R + px, TRAIN_R - px, cd));
      bodyIn = max(bodyIn, smoothstep(TRAIN_R - 2.4 + px, TRAIN_R - 2.4 - px, cd));
    }
    tail *= uTrains;
    body *= uTrains;
    bodyIn *= uTrains;

    col = over(col, lc, tail * exp(-bestD / 7.0) * mix(0.2, 0.45, uDark));
    vec3 shine = mix(uPaper, vec3(1.0), uDark);
    col = over(col, mix(lc, shine, tail * 0.5), smoothstep(HALF_W + px, HALF_W - px, bestD));
    col = over(col, lc, body);
    col = over(col, uPaper, bodyIn);
  }

  for (int i = 0; i < MAX_STA; i++) {
    if (i >= uStaCount) break;
    vec4 st = uSta[i];
    float kind = st.w;
    float inter = step(1.5, kind);
    vec2 q = p - st.xy;
    q.y -= clamp(q.y, -INTER * inter, INTER * inter);
    float dist = length(q);
    float fi = float(i);
    float act = (abs(fi - uActive.x) < 0.5 || abs(fi - uActive.y) < 0.5) ? uActiveAmt : 0.0;
    float r = STA_R * (1.0 + 0.3 * uPointer.z * smoothstep(80.0, 0.0, length(p - st.xy)) + 0.2 * act);

    float pulse = 0.0;
    for (int li = 0; li < 2; li++) {
      float l = float(li);
      float onLine = inter > 0.5 ? 1.0 : 1.0 - step(0.5, abs(kind - l));
      float sd = li == 0 ? st.z : uLen - st.z;
      for (int k = 0; k < 2; k++) {
        float since = head(l, float(k)) - sd;
        if (since > 0.0 && since < PULSE) {
          float ph = since / PULSE;
          float ring = smoothstep(1.2 + px, 1.2 - px, abs(dist - (r + ph * 18.0)));
          pulse = max(pulse, ring * (1.0 - ph) * (1.0 - ph) * onLine);
        }
      }
    }
    vec3 rc = inter > 0.5 ? uInk : mix(uColE, uColA, kind);
    col = over(col, rc, pulse * 0.7 * uTrains);
    col = over(col, rc, act * 0.4 * smoothstep(1.0 + px, 1.0 - px, abs(dist - (r + 5.0))));
    col = over(col, rc, smoothstep(r + px, r - px, dist));
    col = over(col, uPaper, (1.0 - act) * smoothstep(r - RING + px, r - RING - px, dist));
  }

  gl_FragColor = col;
}
`;

type RGB = [number, number, number];

/** `#rrggbb`, `#rgb` or `rgb(r g b)` / `rgb(r, g, b)` to 0–1 channels. */
export function parseColor(value: string): RGB | null {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1] ?? '';
    const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as RGB;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v);
  if (rgb) return [rgb[1], rgb[2], rgb[3]].map((n) => Number(n) / 255) as RGB;
  return null;
}

const luminance = ([r, g, b]: RGB): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Start compiling; the status is checked later, once the driver is done. */
function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

const COMPLETION_STATUS_KHR = 0x91b1;

/**
 * Resolve once the program has linked, without blocking the main thread:
 * with KHR_parallel_shader_compile the driver compiles in the background
 * and we poll once a frame. Asking for LINK_STATUS straight away would stall
 * the page until the compile finished (hundreds of ms on slow devices).
 */
function linked(gl: WebGLRenderingContext, prog: WebGLProgram): Promise<boolean> {
  const done = () => gl.getProgramParameter(prog, gl.LINK_STATUS) === true;
  if (!gl.getExtension('KHR_parallel_shader_compile')) return Promise.resolve(done());
  return new Promise((resolve) => {
    const poll = () => {
      if (gl.isContextLost()) resolve(false);
      else if (gl.getProgramParameter(prog, COMPLETION_STATUS_KHR) === true) resolve(done());
      else requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}

export interface RouteMapHooks {
  /** The first frame is on the canvas: the static SVG can hide. */
  onReady(): void;
  /** The GPU dropped the context: show the static SVG again. */
  onLost(): void;
  /** A train reached station `index` (stations with a project only). */
  onArrive?(index: number): void;
}

export interface RouteMapHandle {
  stop(): void;
  /** Highlight these station indices (at most two: one per line). */
  setActive(indices: number[]): void;
}

/** Start drawing; resolves to a handle, or null when WebGL is unavailable or fails. */
export async function startRouteMap(
  canvas: HTMLCanvasElement,
  map: RouteMapData,
  hooks: RouteMapHooks,
): Promise<RouteMapHandle | null> {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!(await linked(gl, prog))) return null;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(prog, name);

  // Static geometry.
  const seg = new Float32Array(MAX_SEG * 4);
  const segMeta = new Float32Array(MAX_SEG * 2);
  let segCount = 0;
  for (const line of map.lines) {
    let s = 0;
    for (let i = 1; i < line.points.length && segCount < MAX_SEG; i++) {
      const a = line.points[i - 1];
      const b = line.points[i];
      if (!a || !b) continue;
      seg.set([a[0], a[1], b[0], b[1]], segCount * 4);
      segMeta.set([LINE_INDEX[line.audience], s], segCount * 2);
      s += Math.hypot(b[0] - a[0], b[1] - a[1]);
      segCount++;
    }
  }
  const sta = new Float32Array(MAX_STA * 4);
  const stations = map.stations.slice(0, MAX_STA);
  stations.forEach((st, i) => {
    sta.set([st.x, st.y, st.s, st.on === 'interchange' ? 2 : LINE_INDEX[st.on]], i * 4);
  });
  gl.uniform4fv(u('uSeg'), seg);
  gl.uniform2fv(u('uSegMeta'), segMeta);
  gl.uniform1i(u('uSegCount'), segCount);
  gl.uniform4fv(u('uSta'), sta);
  gl.uniform1i(u('uStaCount'), stations.length);
  gl.uniform1f(u('uLen'), map.length);

  const uRes = u('uRes');
  const uScale = u('uScale');
  const uTime = u('uTime');
  const uPointer = u('uPointer');
  const uTrains = u('uTrains');
  const uActive = u('uActive');
  const uActiveAmt = u('uActiveAmt');
  gl.uniform2f(uActive, -1, -1);
  let active: number[] = [];
  let activeAmt = 0;

  // Stations a train can arrive at, with their distance in the direction of travel.
  const stops = map.stations.flatMap((st, i) => {
    if (!st.slug || st.on === 'interchange') return [];
    const l = LINE_INDEX[st.on];
    return [{ i, l, d: l === 0 ? st.s : map.length - st.s }];
  });

  const readPalette = () => {
    const css = getComputedStyle(canvas);
    const get = (name: string, fallback: RGB): RGB =>
      parseColor(css.getPropertyValue(name)) ?? fallback;
    const paper = get('--paper', [0.95, 0.94, 0.91]);
    gl.uniform3fv(u('uColE'), get('--line-eng', [0.7, 0.19, 0.11]));
    gl.uniform3fv(u('uColA'), get('--line-auto', [0.14, 0.35, 0.55]));
    gl.uniform3fv(u('uPaper'), paper);
    gl.uniform3fv(u('uInk'), get('--ink', [0.09, 0.1, 0.11]));
    gl.uniform3fv(u('uRule'), get('--rule', [0.79, 0.76, 0.71]));
    gl.uniform1f(u('uDark'), luminance(paper) < 0.5 ? 1 : 0);
  };
  readPalette();

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uScale, w / MAP_W);
  };
  resize();

  // The cursor, eased so the grid and stations swell smoothly.
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, on: 0, target: 0 };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const r = canvas.getBoundingClientRect();
    const k = MAP_W / r.width;
    pointer.tx = (e.clientX - r.left) * k;
    pointer.ty = (e.clientY - r.top) * k;
    const pad = 60;
    pointer.target =
      e.clientX > r.left - pad &&
      e.clientX < r.right + pad &&
      e.clientY > r.top - pad &&
      e.clientY < r.bottom + pad
        ? 1
        : 0;
    if (pointer.on === 0) {
      pointer.x = pointer.tx;
      pointer.y = pointer.ty;
    }
  };

  let raf = 0;
  let visible = true;
  let last = 0;
  let clock = 0;
  let trains = 0;
  let ready = false;

  const frame = (now: number) => {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    const before = clock;
    clock += dt;
    if (hooks.onArrive && dt > 0) {
      for (const stop of stops) {
        for (let k = 0; k < 2; k++) {
          const h0 = trainHead(map.length, stop.l, k, before);
          const h1 = trainHead(map.length, stop.l, k, clock);
          if (h1 >= h0 && h0 < stop.d && h1 >= stop.d) hooks.onArrive(stop.i);
        }
      }
    }
    activeAmt += ((active.length ? 1 : 0) - activeAmt) * (1 - Math.exp(-dt * 14));
    gl.uniform1f(uActiveAmt, activeAmt);
    trains = Math.min(1, trains + dt / 0.8);
    const ease = 1 - Math.exp(-dt * 10);
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    pointer.on += (pointer.target - pointer.on) * (1 - Math.exp(-dt * 6));

    gl.uniform1f(uTime, clock);
    gl.uniform1f(uTrains, 1 - (1 - trains) ** 3);
    gl.uniform3f(uPointer, pointer.x, pointer.y, pointer.on);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!ready) {
      ready = true;
      hooks.onReady();
    }
    schedule();
  };
  const schedule = () => {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };

  const io = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) schedule();
    else pause();
  });
  io.observe(canvas);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const onVisibility = () => (document.hidden ? pause() : schedule());
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pointermove', onMove, { passive: true });
  const themeObserver = new MutationObserver(readPalette);
  themeObserver.observe(document.documentElement, { attributeFilter: ['data-theme'] });

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    pause();
    io.disconnect();
    ro.disconnect();
    themeObserver.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('webglcontextlost', onLost);
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    stop();
    hooks.onLost();
  };
  canvas.addEventListener('webglcontextlost', onLost);

  schedule();
  return {
    stop,
    setActive(indices) {
      const next = indices.slice(0, 2);
      if (next.length) {
        if (next.join() !== active.join()) activeAmt = 0;
        gl.uniform2f(uActive, next[0] ?? -1, next[1] ?? -1);
      }
      active = next;
    },
  };
}
