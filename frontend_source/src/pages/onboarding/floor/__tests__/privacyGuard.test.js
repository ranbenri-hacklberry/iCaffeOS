// Source scan of the floor onboarding code: no cloud endpoints, no AI/cloud SDKs, no writes under public/,
// no identity features. Reads files only.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(__dirname, '..');
const files = fs.readdirSync(DIR).filter((f) => /\.(jsx?|tsx?)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(DIR, f), 'utf8')]);

describe('floor onboarding privacy guard', () => {
  it('has source files to scan', () => { expect(files.length).toBeGreaterThanOrEqual(4); });
  it('contains no absolute http(s) URL other than the SVG namespace', () => {
    for (const [f, src] of files) {
      const urls = (src.match(/https?:\/\/[^\s'"`)]+/g) || []).filter((u) => u !== 'http://www.w3.org/2000/svg');
      expect(urls, f).toEqual([]);
    }
  });
  it('references no cloud AI or storage provider', () => {
    const banned = /x\.ai|grok|openai|anthropic|gemini|replicate|stability|fal\.ai|supabase\.co|storage\.from\(|firebase|cloudinary|s3\.amazonaws/i;
    for (const [f, src] of files) expect(banned.test(src), f).toBe(false);
  });
  it('never writes the photo under public/ or into the build', () => {
    for (const [f, src] of files) expect(/['"`]\/?public\//.test(src), f).toBe(false);
  });
  it('adds no identity features (faces, embeddings, person ids)', () => {
    const banned = /faceapi|face-api|embedding|FaceScanner|person_id|recogni[sz]e/i;
    for (const [f, src] of files) expect(banned.test(src), f).toBe(false);
  });
});
