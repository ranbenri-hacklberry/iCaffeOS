// Merge translation batches (scripts/i18n/tx/*.tsv: id\ten\tar, ids index scripts/i18n/out/order.json)
// into src/locales/ui/{en,ar}.json. Keeps existing entries; validates {n} placeholders.
import fs from 'fs';
const order = JSON.parse(fs.readFileSync('scripts/i18n/out/order.json', 'utf8'));
const load = l => { try { return JSON.parse(fs.readFileSync(`src/locales/ui/${l}.json`, 'utf8')); } catch { return {}; } };
const en = load('en'), ar = load('ar');
const ws = (src, t) => src.match(/^\s*/)[0] + t.trim() + src.match(/\s*$/)[0];
const ph = s => (s.match(/\{\d+\}/g) || []).sort().join(',');
let n = 0, bad = [];
for (const f of fs.readdirSync('scripts/i18n/tx').filter(f => f.endsWith('.tsv')).sort()) {
  for (const line of fs.readFileSync(`scripts/i18n/tx/${f}`, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const [id, e, a] = line.split('\t');
    const key = order[+id];
    if (key === undefined || e === undefined || a === undefined) { bad.push(`${f}: ${line.slice(0, 40)}`); continue; }
    const E = ws(key, e.replace(/\\n/g, '\n')), A = ws(key, a.replace(/\\n/g, '\n'));
    if (ph(E) !== ph(key) || ph(A) !== ph(key)) bad.push(`${f}#${id} placeholder mismatch`);
    en[key] = E; ar[key] = A; n++;
  }
}
// Manual entries (keys not produced by the codemod): tx/*.json { "<hebrew>": ["en", "ar"] }
for (const f of fs.readdirSync('scripts/i18n/tx').filter(f => f.endsWith('.json'))) {
  for (const [k, [e, a]] of Object.entries(JSON.parse(fs.readFileSync(`scripts/i18n/tx/${f}`, 'utf8')))) {
    if (ph(e) !== ph(k) || ph(a) !== ph(k)) bad.push(`${f}: placeholder mismatch ${k.slice(0, 30)}`);
    en[k] = e; ar[k] = a; n++;
  }
}
const sortObj = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
fs.writeFileSync('src/locales/ui/en.json', JSON.stringify(sortObj(en), null, 1) + '\n');
fs.writeFileSync('src/locales/ui/ar.json', JSON.stringify(sortObj(ar), null, 1) + '\n');
console.log(`merged ${n}; en=${Object.keys(en).length} ar=${Object.keys(ar).length} of ${order.length}; issues=${bad.length}`);
bad.slice(0, 20).forEach(b => console.log(' !', b));
