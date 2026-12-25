import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { imageSize, publicImageSize } from '../../src/lib/image-size.ts';

function png(width: number, height: number): Uint8Array {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function webp(chunk: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Uint8Array {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(32, 4);
  b.write('WEBP', 8, 'latin1');
  b.write(chunk, 12, 'latin1');
  if (chunk === 'VP8 ') {
    b.set([0x9d, 0x01, 0x2a], 23);
    b.writeUInt16LE(width & 0x3fff, 26);
    b.writeUInt16LE(height & 0x3fff, 28);
  } else if (chunk === 'VP8L') {
    b[20] = 0x2f;
    const bits = (width - 1) | ((height - 1) << 14);
    b.writeUInt32LE(bits >>> 0, 21);
  } else {
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
  }
  return b;
}

function jpeg(width: number, height: number): Uint8Array {
  return Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
  ]);
}

describe('T-31 image-size (AGENTS.md: images carry width and height)', () => {
  it.each([
    ['PNG', png(1200, 630), 1200, 630],
    ['lossy WebP', webp('VP8 ', 640, 480), 640, 480],
    ['lossless WebP', webp('VP8L', 300, 200), 300, 200],
    ['extended WebP', webp('VP8X', 4000, 3000), 4000, 3000],
    ['JPEG', jpeg(800, 600), 800, 600],
  ])('reads a %s header', (_label, bytes, width, height) => {
    expect(imageSize(bytes)).toEqual({ width, height });
  });

  it.each([
    ['width and height', '<svg xmlns="x" width="1102" height="278" viewBox="0 0 1 1">', 1102, 278],
    ['px units', '<?xml version="1.0"?>\n<svg width="64px" height="32px">', 64, 32],
    ['a viewBox only', '<svg viewBox="0 0 24 12" xmlns="x">', 24, 12],
    ['percent sizes and a viewBox', '<svg width="100%" height="100%" viewBox="0,0,48,48">', 48, 48],
  ])('reads an SVG with %s', (_label, text, width, height) => {
    expect(imageSize(Buffer.from(`${text}</svg>`))).toEqual({ width, height });
  });

  it('returns undefined for anything else', () => {
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined();
    expect(imageSize(Buffer.from('<svg width="1em" height="1em">'))).toBeUndefined();
  });

  it('reads the real site images under public/', () => {
    expect(publicImageSize('/media/og-preview.png')).toEqual({ width: 1200, height: 630 });
    for (const file of readdirSync('public/certificates/thumbs')) {
      const size = publicImageSize(`/certificates/thumbs/${file}`);
      expect(size?.width, file).toBeGreaterThan(0);
      expect(size?.height, file).toBeGreaterThan(0);
    }
  });

  it('refuses paths outside public/ and missing files', () => {
    expect(() => publicImageSize('/../package.json')).toThrow();
    expect(() => publicImageSize('/media/does-not-exist.png')).toThrow(/does-not-exist/);
  });
});
