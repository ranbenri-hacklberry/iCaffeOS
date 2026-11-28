// Batch-translate Hebrew UI strings with a LOCAL Ollama model (127.0.0.1 only).
// Usage: node scripts/i18n/translate.mjs <lang en|ar> [model] [limit]
import fs from 'fs';
const lang = process.argv[2];
const model = process.argv[3] || 'gemma4:26b-a4b-it-q4_K_M';
const limit = +(process.argv[4] || 1e9);
const strings = Object.keys(JSON.parse(fs.readFileSync('scripts/i18n/out/strings.json', 'utf8')));
const outFile = `scripts/i18n/out/mt.${lang}.json`;
const done = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
const todo = strings.filter(s => !(s in done)).slice(0, limit);
const LANG = lang === 'en' ? 'English (US)' : 'Arabic (Modern Standard, as used by Arab cafés/restaurants in Israel; use Western digits 0-9)';
const sys = `You translate the user interface of iCaffeOS, a point-of-sale (POS) and back-office system for cafés and restaurants (cashier, kitchen display KDS, inventory, menu editor, employees/shifts, reports, AI assistant "Maya"), from Hebrew to ${LANG}.
Rules: natural, concise restaurant-industry UI wording (e.g. "הזמנה"=order, "קופה"=POS/register, "מטבח"=kitchen, "משמרת"=shift, "מלאי"=inventory, "ספק"=supplier, "תוספות"=modifiers/add-ons, "צ'ק"=check). Keep placeholders like {0} {1} {{count}} exactly. Keep emojis, punctuation, symbols (₪, %, :, •) and line breaks. Keep brand names (iCaffeOS, Maya, Bit, PayBox, WhatsApp) unchanged. Short fragments are button labels or parts of sentences; translate them as such. Hebrew imperative/masculine forms are generic—use neutral forms.
Return ONLY a JSON object mapping each input id to its translation.`;
async function run(batch) {
  const input = Object.fromEntries(batch.map((s, i) => [String(i), s]));
  const r = await fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', body: JSON.stringify({ model, stream: false, format: 'json', think: false, options: { temperature: 0.1, num_ctx: 8192 }, keep_alive: '10m', messages: [{ role: 'system', content: sys }, { role: 'user', content: JSON.stringify(input, null, 0) }] }) });
  const j = await r.json();
  const o = JSON.parse(j.message.content);
  let n = 0;
  batch.forEach((s, i) => { const t = o[String(i)]; if (typeof t === 'string' && t.trim()) { done[s] = t; n++; } });
  return n;
}
const B = 30; const t0 = Date.now();
for (let i = 0; i < todo.length; i += B) {
  try { const n = await run(todo.slice(i, i + B)); } catch (e) { console.error('batch', i, e.message); }
  fs.writeFileSync(outFile, JSON.stringify(done, null, 1));
  console.log(`${lang} ${Math.min(i + B, todo.length)}/${todo.length} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
