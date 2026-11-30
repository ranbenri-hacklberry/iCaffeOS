import { describe, it, expect, vi } from 'vitest';
import { checkVisualHealth, generateDishVisual } from '../visualClient';

describe('visualClient.js', () => {
  it('reports unavailable when health returns imageGen: false', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: true, imageGen: false }),
    }));
    const h = await checkVisualHealth({ fetchImpl });
    expect(h.available).toBe(false);
  });

  it('polls dish-visual job to done and downloads blob', async () => {
    const fakeBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    let pollCount = 0;

    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith('/dish-visual')) {
        return {
          ok: true,
          json: async () => ({
            id: 'job-1',
            job: { id: 'job-1', status: 'queued', position: 1 },
            prompt: 'knolling prompt',
            seed: 42,
            workflowHash: 'abc123',
            grid: { cols: 2, rows: 1 },
          }),
        };
      }
      if (url.endsWith('/image/job-1')) {
        pollCount++;
        return {
          ok: true,
          json: async () => ({
            job: pollCount === 1
              ? { id: 'job-1', status: 'running', position: 0 }
              : { id: 'job-1', status: 'done', position: 0, width: 512, height: 384 },
          }),
        };
      }
      if (url.endsWith('/image/job-1/file')) {
        return { ok: true, blob: async () => fakeBlob };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

    const statuses = [];
    const res = await generateDishVisual(
      { kind: 'knolling', dishEn: 'Sabich', ingredients: [{ nameEn: 'tahini' }] },
      { fetchImpl, pollMs: 1, onStatus: (j) => statuses.push(j.status) }
    );

    expect(res.ok).toBe(true);
    expect(res.seed).toBe(42);
    expect(res.grid).toEqual({ cols: 2, rows: 1 });
    expect(statuses).toEqual(['running', 'done']);
  });

  it('cancels job cleanly when AbortSignal aborts', async () => {
    const ctl = new AbortController();
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith('/dish-visual')) {
        setTimeout(() => ctl.abort(), 5);
        return {
          ok: true,
          json: async () => ({ id: 'job-2', job: { id: 'job-2', status: 'queued', position: 1 } }),
        };
      }
      if (url.endsWith('/cancel')) {
        return { ok: true, json: async () => ({ cancelled: true }) };
      }
      return { ok: true, json: async () => ({ job: { id: 'job-2', status: 'running' } }) };
    });

    const res = await generateDishVisual(
      { kind: 'plated', dishEn: 'Sabich' },
      { fetchImpl, pollMs: 30, signal: ctl.signal }
    );
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('cancelled');
    expect(fetchImpl).toHaveBeenCalledWith(expect.stringContaining('/image/job-2/cancel'), expect.anything());
  });
});
