import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gridFor, buildKnollingPrompt, buildPanPrompt, buildPlatedPrompt, computeWorkflowHash } from '../dishVisuals.mjs';
import { createMenuImportService } from '../server.mjs';
import { buildWorkflow } from '../images.mjs';

function reqJson(port, path, { method = 'POST', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

describe('dishVisuals.mjs', () => {
  it('computes gridFor table for 1..12 and rejects out of range', () => {
    const expected = {
      1: { cols: 1, rows: 1 },
      2: { cols: 2, rows: 1 },
      3: { cols: 3, rows: 1 },
      4: { cols: 2, rows: 2 },
      5: { cols: 3, rows: 2 },
      6: { cols: 3, rows: 2 },
      7: { cols: 3, rows: 3 },
      8: { cols: 3, rows: 3 },
      9: { cols: 3, rows: 3 },
      10: { cols: 4, rows: 3 },
      11: { cols: 4, rows: 3 },
      12: { cols: 4, rows: 3 },
    };
    for (const [n, grid] of Object.entries(expected)) {
      assert.deepEqual(gridFor(Number(n)), grid);
    }
    assert.throws(() => gridFor(0));
    assert.throws(() => gridFor(13));
  });

  it('builds knolling prompt with ordered single-instance ingredients, anti-duplication guardrails, surface variants, and clipping', () => {
    const pStainless = buildKnollingPrompt({
      dishEn: 'Sabich Bowl',
      ingredients: [
        { nameEn: 'tahini', visualHintEn: 'ramekin of tahini' },
        { nameEn: 'arugula', visualHintEn: 'fresh arugula' },
      ],
      surface: 'stainless',
    });
    assert.ok(pStainless.includes('invisible 2x1 grid'));
    assert.ok(pStainless.includes('exactly 2 separate components'));
    assert.ok(pStainless.includes('1. exactly one single group or small bowl of ramekin of tahini; 2. exactly one single group or small bowl of fresh arugula'));
    assert.ok(pStainless.includes('each ingredient appears exactly once'));
    assert.ok(pStainless.includes('no duplicates'));
    assert.ok(pStainless.includes('no repeated items'));
    assert.ok(pStainless.includes("no item placed inside another item's bowl"));
    assert.ok(pStainless.includes('brushed stainless-steel kitchen counter'));

    const pWood = buildKnollingPrompt({
      dishEn: 'Sabich "Special"\nLine',
      ingredients: [{ nameEn: 'egg', visualHintEn: 'boiled egg' }],
      surface: 'wood',
    });
    assert.ok(pWood.includes('light oak wood board'));
    assert.ok(!pWood.includes('"Special"'));
  });

  it('builds buildPanPrompt for single GN pan ingredient (G1)', () => {
    const p = buildPanPrompt({ ingredientEn: 'creamy tahini sauce' });
    assert.ok(p.includes('single stainless steel gastronorm pan filled with creamy tahini sauce'));
    assert.ok(p.includes('pan fills the frame'));
    assert.ok(p.includes('no utensils'));
  });

  it('builds plated prompt and deterministic workflowHash', () => {
    const p = buildPlatedPrompt({ dishEn: 'Sabich Bowl', platedEn: 'Sabich bowl with tahini', style: 'rustic' });
    assert.ok(p.includes('Sabich bowl with tahini'));
    assert.ok(p.includes('rustic wooden cafe table'));

    const h1 = computeWorkflowHash(buildWorkflow({ prompt: p, width: 512, height: 512, seed: 42 }));
    const h2 = computeWorkflowHash(buildWorkflow({ prompt: p, width: 512, height: 512, seed: 42 }));
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);
  });
});

describe('POST /api/menu-import/dish-visual route', () => {
  it('validates header, kind, size, body cap, and enqueues on shared queue with mocked ComfyUI', async () => {
    const calls = [];
    const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const mockFetch = async (url, init) => {
      calls.push(url);
      if (url.endsWith('/queue')) return { ok: true, json: async () => ({ queue_running: [], queue_pending: [] }) };
      if (url.endsWith('/prompt')) return { ok: true, json: async () => ({ prompt_id: 'p-123' }) };
      if (url.includes('/history/p-123')) {
        return {
          ok: true,
          json: async () => ({
            'p-123': { status: { status_str: 'success' }, outputs: { 12: { images: [{ filename: 'out.png', subfolder: '', type: 'temp' }] } } },
          }),
        };
      }
      if (url.includes('/view?')) return { ok: true, arrayBuffer: async () => fakePng };
      return { ok: true, json: async () => ({}) };
    };

    const svc = createMenuImportService({ env: { MENU_IMPORT_PORT: '0', MENU_IMPORT_IDLE_UNLOAD_MS: '60000' }, fetchImpl: mockFetch });
    const addr = await svc.listen();
    try {
      // Missing header -> 400
      const rNoHdr = await reqJson(addr.port, '/api/menu-import/dish-visual', { body: { kind: 'plated', dishEn: 'Toast' } });
      assert.equal(rNoHdr.status, 400);

      // Bad kind -> 400
      const rBadKind = await reqJson(addr.port, '/api/menu-import/dish-visual', {
        headers: { 'x-icaffeos-menuimport': '1' },
        body: { kind: 'video', dishEn: 'Toast' },
      });
      assert.equal(rBadKind.status, 400);

      // Bad size -> 400
      const rBadSize = await reqJson(addr.port, '/api/menu-import/dish-visual', {
        headers: { 'x-icaffeos-menuimport': '1' },
        body: { kind: 'plated', dishEn: 'Toast', size: '16:9' },
      });
      assert.equal(rBadSize.status, 400);

      // Oversize body -> 413
      const rHuge = await reqJson(addr.port, '/api/menu-import/dish-visual', {
        headers: { 'x-icaffeos-menuimport': '1' },
        body: JSON.stringify({ kind: 'plated', dishEn: 'x'.repeat(25000) }),
      });
      assert.equal(rHuge.status, 413);

      // Valid knolling request -> 202 and enqueues
      const rOk = await reqJson(addr.port, '/api/menu-import/dish-visual', {
        headers: { 'x-icaffeos-menuimport': '1' },
        body: {
          kind: 'knolling',
          dishEn: 'Sabich Bowl',
          surface: 'wood',
          seed: 777,
          ingredients: [{ nameEn: 'tahini', visualHintEn: 'small bowl of tahini' }],
        },
      });
      assert.equal(rOk.status, 202);
      assert.equal(rOk.json.seed, 777);
      assert.deepEqual(rOk.json.grid, { cols: 1, rows: 1 });
      assert.equal(rOk.json.job.width, 512);
      assert.equal(rOk.json.job.height, 384);
      assert.ok(rOk.json.workflowHash);

      // Valid pan request -> 202 and enqueues with 512x512 square default
      const rPan = await reqJson(addr.port, '/api/menu-import/dish-visual', {
        headers: { 'x-icaffeos-menuimport': '1' },
        body: {
          kind: 'pan',
          ingredientEn: 'roasted eggplant slices',
          seed: 888,
        },
      });
      assert.equal(rPan.status, 202);
      assert.equal(rPan.json.kind, 'pan');
      assert.equal(rPan.json.job.width, 512);
      assert.equal(rPan.json.job.height, 512);
      assert.ok(rPan.json.prompt.includes('gastronorm pan filled with roasted eggplant slices'));
    } finally {
      await svc.close();
    }
  });
});
