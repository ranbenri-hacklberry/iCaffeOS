// Fold scripts/i18n/tx-v2/*.tsv (Bn ids from out/v2-todo.tsv) and tx-v2/*.json into tx/v2.json for merge.mjs
import fs from 'fs';
const un = (s) => s.replace(/\\n/g, '\n');
const todo = new Map(fs.readFileSync('scripts/i18n/out/v2-todo.tsv', 'utf8').split('\n').filter(Boolean).map(l => { const i = l.indexOf('\t'); return [l.slice(0, i), un(l.slice(i + 1))]; }));
const out = {}; const issues = [];
const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join();
const add = (k, e, a) => { if (ph(k) !== ph(e) || ph(k) !== ph(a)) { issues.push(k.slice(0, 50)); return; } out[k] = [e, a]; };
for (const f of fs.readdirSync('scripts/i18n/tx-v2').sort()) {
  const t = fs.readFileSync(`scripts/i18n/tx-v2/${f}`, 'utf8');
  if (f.endsWith('.tsv')) for (const l of t.split('\n').filter(Boolean)) { const [id, e, a] = l.split('\t'); const k = todo.get(id); if (!k) { issues.push('bad id ' + id); continue; } add(k, un(e), un(a)); }
  else if (f.endsWith('.json')) for (const [k, [e, a]] of Object.entries(JSON.parse(t))) add(k, e, a);
}
fs.writeFileSync('scripts/i18n/tx/v2.json', JSON.stringify(out, null, 1));
console.log('v2 entries', Object.keys(out).length, 'issues', issues);
