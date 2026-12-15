/**
 * Offline experiment: run a local VLM (Ollama) on labelled ceiling-camera images and score it.
 *   node src/host/camera/tools/evalCeilingCam.mjs <dir with ground_truth.json + images> [--model qwen3.5:9b-q8_0] [--url http://127.0.0.1:11434] [--only a.png,b.png]
 * ground_truth.json: { images: [ { file, frame_w, frame_h, zones: [{table_id, label, polygon}], truth: [{table_id, stage, people}], unassigned } ] }
 * Writes <dir>/results/<model>/{overlay-*.png, raw-*.json} and <dir>/results/<model>/report.json
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import Ajv from 'ajv';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const dir = path.resolve(args[0]);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const model = opt('model', 'qwen3.5:9b-q8_0');
const base = opt('url', 'http://127.0.0.1:11434');
const crops = args.includes('--crops'); // one model call per table on a cropped, upscaled zone
const fromDir = opt('from', ''); // re-score saved raw model outputs with the current adapter (no model call)
const only = opt('only', '')?.split(',').filter(Boolean);
const outDir = path.join(dir, 'results', (opt('tag', '') ? opt('tag', '') + '-' : '') + (crops ? 'crops-' : '') + model.replace(/[^\w.-]/g, '_'));
fs.mkdirSync(outDir, { recursive: true });

// Load the (browser-targeted) adapter in plain Node: swap its JSON import for a file read.
const camDir = path.resolve('src/host/camera');
const tmpAdapter = path.join(os.tmpdir(), `cameraAdapter-${process.pid}.mjs`);
fs.writeFileSync(tmpAdapter, fs.readFileSync(path.join(camDir, 'cameraAdapter.js'), 'utf8').replace(/import schema from '\.\/detectionSchema\.json';/, `import fs from 'node:fs'; const schema = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(camDir, 'detectionSchema.json'))}, 'utf8'));`));
const A = await import(pathToFileURL(tmpAdapter).href);
const schema = JSON.parse(fs.readFileSync('src/host/camera/detectionSchema.json', 'utf8'));
const template = fs.readFileSync('src/host/camera/vlmPrompt.md', 'utf8');
const ajv = new Ajv({ strict: false, validateFormats: false });
const validateSchema = ajv.compile(schema);

const gt = JSON.parse(fs.readFileSync(path.join(dir, 'ground_truth.json'), 'utf8'));
const colors = ['#ff3b30', '#34c759', '#0a84ff', '#ffcc00', '#bf5af2', '#ff9500', '#00c7be', '#ff2d92'];
async function overlay(img, file) {
  const polys = img.zones.map((z, i) => {
    const c = colors[i % colors.length]; const pts = z.polygon.map((p) => p.join(',')).join(' ');
    const [x, y] = z.polygon.reduce((m, p) => (p[1] < m[1] ? p : m), z.polygon[0]);
    return `<polygon points="${pts}" fill="${c}" fill-opacity="0.08" stroke="${c}" stroke-width="4"/><rect x="${x}" y="${Math.max(0, y - 30)}" width="${14 * (z.table_id.length) + 16}" height="30" fill="${c}"/><text x="${x + 8}" y="${Math.max(22, y - 7)}" font-size="22" font-family="Helvetica" font-weight="bold" fill="#000">${z.table_id}</text>`;
  }).join('');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${img.frame_w}" height="${img.frame_h}">${polys}</svg>`);
  const buf = await sharp(path.join(dir, img.file)).resize(img.frame_w, img.frame_h).composite([{ input: svg }]).jpeg({ quality: 88 }).toBuffer();
  fs.writeFileSync(path.join(outDir, `overlay-${img.file.replace(/\.\w+$/, '')}.jpg`), buf);
  return buf;
}

const rows = []; const t0all = Date.now();
for (const img of gt.images) {
  if (only?.length && !only.includes(img.file)) continue;
  const buf = await overlay(img, img.file);
  async function ask(zonesForCall, imageBuf) {
    const prompt = A.renderPrompt(template, { cameraId: 'ceiling-test', frameW: img.frame_w, frameH: img.frame_h, zones: { tables: zonesForCall } });
    const body = { model, stream: false, think: false, format: A.modelOutputSchema(zonesForCall.map((z) => z.table_id)), options: { temperature: 0, num_ctx: 8192, num_predict: 3000 }, messages: [{ role: 'user', content: prompt, images: [imageBuf.toString('base64')] }] };
    try {
      const r = await fetch(`${base}/api/chat`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      const j = await r.json(); return { text: j.message?.content || '', err: j.error || null };
    } catch (e) { return { text: '', err: String(e) }; }
  }
  const t = Date.now(); let text = ''; let err = null; let savedSec = null;
  const rawName = `raw-${img.file.replace(/\.\w+$/, '')}.json`;
  if (fromDir) { const r = JSON.parse(fs.readFileSync(path.join(path.resolve(fromDir), rawName), 'utf8')); text = r.text; err = r.error; savedSec = r.seconds; }
  else if (!crops) ({ text, err } = await ask(img.zones, buf));
  else {
    const merged = { tables: [], unassigned_people_count: 0 }; const texts = [];
    for (const z of img.zones) {
      const xs = z.polygon.map((p) => p[0]); const ys = z.polygon.map((p) => p[1]);
      const pad = 0.06; const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad * img.frame_w)); const y0 = Math.max(0, Math.floor(Math.min(...ys) - pad * img.frame_h));
      const x1 = Math.min(img.frame_w, Math.ceil(Math.max(...xs) + pad * img.frame_w)); const y1 = Math.min(img.frame_h, Math.ceil(Math.max(...ys) + pad * img.frame_h));
      const full = await sharp(path.join(dir, img.file)).resize(img.frame_w, img.frame_h).png().toBuffer();
      const cbuf = await sharp(full).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).resize({ width: 1024 }).jpeg({ quality: 90 }).toBuffer();
      fs.writeFileSync(path.join(outDir, `crop-${img.file.replace(/\.\w+$/, '')}-${z.table_id}.jpg`), cbuf);
      const r = await ask([{ table_id: z.table_id, label: z.label }], cbuf);
      texts.push(r.text); if (r.err) err = r.err;
      const pr = A.parseModelText(r.text); if (pr.ok && Array.isArray(pr.value.tables)) merged.tables.push(...pr.value.tables);
    }
    text = JSON.stringify(merged);
  }
  const sec = savedSec ?? (Date.now() - t) / 1000;
  const parsed = A.parseModelText(text);
  const row = { file: img.file, seconds: +sec.toFixed(1), error: err, json_parsed: parsed.ok, schema_valid: false, adapter_valid: false, tables: [] };
  fs.writeFileSync(path.join(outDir, `raw-${img.file.replace(/\.\w+$/, '')}.json`), JSON.stringify({ text, error: err, seconds: sec }, null, 1));
  if (parsed.ok) {
    const wrapped = { schema_version: 1, camera_id: 'ceiling-test', captured_at: new Date().toISOString(), model, frame_w: img.frame_w, frame_h: img.frame_h, ...parsed.value };
    row.schema_valid = !!validateSchema(wrapped); row.schema_errors = row.schema_valid ? undefined : ajv.errorsText(validateSchema.errors).slice(0, 300);
    const v = A.validateFrame(wrapped, { zoneIds: img.zones.map((z) => z.table_id) });
    row.adapter_valid = v.ok; row.warnings = v.warnings;
    row.unassigned = { truth: img.unassigned ?? null, got: wrapped.unassigned_people_count };
    if (v.ok) for (const tr of img.truth) {
      const g = v.frame.tables.find((x) => x.table_id === tr.table_id);
      row.tables.push({ table_id: tr.table_id, truth_stage: tr.stage, got_stage: g.inferred_stage, model_stage: g.model_stage, model_stage_ok: g.model_stage === tr.stage, stage_source: g.stage_source, stage_ok: g.inferred_stage === tr.stage, stage_conf: g.stage_confidence, truth_people: tr.people, ambiguous: !!tr.ambiguous, got_people: g.people_count, people_err: Math.abs(g.people_count - tr.people), props: g.props });
    }
  }
  rows.push(row);
  console.log(img.file, `${row.seconds}s`, row.json_parsed ? 'json' : 'NOJSON', row.schema_valid ? 'schema✓' : 'schema✗', row.tables.map((x) => `${x.table_id}:${x.truth_stage}→${x.got_stage}${x.stage_ok ? '✓' : '✗'}(m:${x.model_stage})/${x.truth_people}→${x.got_people}`).join(' '));
}
const tabs = rows.flatMap((r) => r.tables.map((x) => ({ ...x, file: r.file })));
const stages = ['free', 'seated', 'ordered', 'eating', 'bill', 'bussing'];
const perStage = Object.fromEntries(stages.map((s) => { const t = tabs.filter((x) => x.truth_stage === s); return [s, { n: t.length, correct: t.filter((x) => x.stage_ok).length }]; }));
const confusion = {}; for (const x of tabs) { const k = `${x.truth_stage}→${x.got_stage}`; confusion[k] = (confusion[k] || 0) + 1; }
const summary = {
  model, images: rows.length, json_parsed_rate: rows.filter((r) => r.json_parsed).length / rows.length, schema_valid_rate: rows.filter((r) => r.schema_valid).length / rows.length, adapter_valid_rate: rows.filter((r) => r.adapter_valid).length / rows.length,
  avg_seconds: +(rows.reduce((s, r) => s + r.seconds, 0) / rows.length).toFixed(1), tables_scored: tabs.length,
  stage_accuracy_model_label_only: +(tabs.filter((x) => x.model_stage_ok).length / (tabs.length || 1)).toFixed(3),
  stage_accuracy: +(tabs.filter((x) => x.stage_ok).length / (tabs.length || 1)).toFixed(3),
  stage_accuracy_excl_ambiguous: +(tabs.filter((x) => !x.ambiguous && x.stage_ok).length / (tabs.filter((x) => !x.ambiguous).length || 1)).toFixed(3),
  people_exact_rate: +(tabs.filter((x) => x.people_err === 0).length / (tabs.length || 1)).toFixed(3), people_within1_rate: +(tabs.filter((x) => x.people_err <= 1).length / (tabs.length || 1)).toFixed(3),
  people_mae: +(tabs.reduce((s, x) => s + x.people_err, 0) / (tabs.length || 1)).toFixed(2), per_stage: perStage, confusion, total_seconds: Math.round((Date.now() - t0all) / 1000),
};
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary, null, 1));
fs.unlinkSync(tmpAdapter);
