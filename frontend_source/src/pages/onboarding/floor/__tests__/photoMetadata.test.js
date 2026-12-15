import { describe, it, expect } from 'vitest';
import { stripImageMetadata, hasImageMetadata, sniffImageType } from '../photoMetadata';

const seg = (marker, payload) => { const len = payload.length + 2; return [0xff, marker, len >> 8, len & 255, ...payload]; };
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
export function fakeJpegWithExif() {
  return new Uint8Array([
    0xff, 0xd8,
    ...seg(0xe0, ascii('JFIF\0\x01\x01')),
    ...seg(0xe1, ascii('Exif\0\0GPS32.0853N34.7818E')),
    ...seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>')),
    ...seg(0xfe, ascii('comment: phone model')),
    ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0x34, 0x56, 0xff, 0xd9,
  ]);
}
const crc = () => [0, 0, 0, 0];
const chunk = (type, data) => [data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...ascii(type), ...data, ...crc()];
export function fakePngWithText() {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', new Array(13).fill(0)), ...chunk('tEXt', ascii('Author\0someone')), ...chunk('eXIf', ascii('MM\0*GPS')),
    ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
}

describe('photo metadata stripping', () => {
  it('removes EXIF/GPS, XMP and comments from JPEG and keeps image data', () => {
    const src = fakeJpegWithExif();
    expect(hasImageMetadata(src)).toBe(true);
    const out = stripImageMetadata(src);
    expect(hasImageMetadata(out)).toBe(false);
    const text = String.fromCharCode(...out);
    expect(text).not.toContain('GPS');
    expect(text).not.toContain('Exif');
    expect(text).not.toContain('xmpmeta');
    expect(text).toContain('JFIF');
    expect([...out.slice(-5)]).toEqual([0x12, 0x34, 0x56, 0xff, 0xd9]);
    expect(sniffImageType(out)).toBe('image/jpeg');
  });
  it('removes text and eXIf chunks from PNG', () => {
    const out = stripImageMetadata(fakePngWithText());
    expect(hasImageMetadata(out)).toBe(false);
    const text = String.fromCharCode(...out);
    expect(text).toContain('IHDR');
    expect(text).toContain('IDAT');
    expect(text).not.toContain('Author');
    expect(text).not.toContain('GPS');
  });
  it('rejects other formats', () => {
    expect(() => stripImageMetadata(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toThrow('unsupported_image');
  });
});
