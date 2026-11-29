import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'OrderCard.jsx'), 'utf8');

describe('kitchen KDS ticket timer', () => {
  it('hides the elapsed timer unless showElapsedTimer is explicitly enabled', () => {
    expect(src).toMatch(/showElapsedTimer\s*=\s*false/);
    expect(src).toMatch(/\{showElapsedTimer \? \(/);
    expect(src).toContain('<FaceliftTimer');
    expect(src.indexOf('{showElapsedTimer ? (')).toBeLessThan(src.indexOf('<FaceliftTimer order='));
  });
});
