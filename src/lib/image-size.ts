/**
 * T-31: width and height of the raster images under public/, read from the
 * file header at build time. Content media rarely carry dimensions, and
 * AGENTS.md requires them on every image (no layout shift, NFR-01). Covers
 * PNG, WebP (lossy, lossless, extended) and baseline/progressive JPEG.
 */
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export interface Size {
  width: number;
  height: number;
}

const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

export function imageSize(bytes: Uint8Array): Size | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const has = (n: number): boolean => bytes.byteLength >= n;

  if (has(24) && bytes[0] === 0x89 && ascii(bytes, 1, 'PNG') && ascii(bytes, 12, 'IHDR')) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (has(30) && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {
    if (ascii(bytes, 12, 'VP8 ')) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    if (ascii(bytes, 12, 'VP8L')) {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (ascii(bytes, 12, 'VP8X')) {
      const u24 = (at: number): number =>
        (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);
      return { width: u24(24) + 1, height: u24(27) + 1 };
    }
    return undefined;
  }

  const svg = svgSize(bytes);
  if (svg) return svg;

  if (has(4) && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 <= bytes.byteLength) {
      if (bytes[at] !== 0xff) return undefined;
      const marker = bytes[at + 1] ?? 0;
      // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      }
      at += 2 + view.getUint16(at + 2);
    }
  }
  return undefined;
}

/** SVG: numeric (px) width and height on the root element, else its viewBox. */
function svgSize(bytes: Uint8Array): Size | undefined {
  const head = new TextDecoder().decode(bytes.subarray(0, 4096));
  const root = /<svg\b[^>]*>/i.exec(head)?.[0];
  if (!root) return undefined;
  const attr = (name: string): string | undefined =>
    new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(root)?.[1];
  const px = (v: string | undefined): number | undefined => {
    const m = v === undefined ? null : /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/.exec(v);
    return m?.[1] === undefined ? undefined : Math.round(Number(m[1]));
  };
  const width = px(attr('width'));
  const height = px(attr('height'));
  if (width && height) return { width, height };
  const box = attr('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box?.length === 4 && box.every(Number.isFinite)) {
    const [, , w = 0, h = 0] = box;
    if (w > 0 && h > 0) return { width: Math.round(w), height: Math.round(h) };
  }
  return undefined;
}

const PUBLIC_DIR = resolve('public');

/** Size of a site path like `/media/x.webp`. Throws if the file is missing or unreadable. */
export function publicImageSize(sitePath: string): Size | undefined {
  const file = resolve(PUBLIC_DIR, `.${sitePath}`);
  if (!file.startsWith(PUBLIC_DIR + sep)) throw new Error(`Not under public/: ${sitePath}`);
  return imageSize(readFileSync(file));
}
