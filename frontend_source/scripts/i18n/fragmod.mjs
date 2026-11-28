// Join split JSX sentences: <p>{tr("A")} {x} {tr("B")}</p>  ->  <p>{trJsx("A {0} B", x)}</p>
// Hebrew output is unchanged (same node sequence). Usage: node scripts/i18n/fragmod.mjs [--write]
import fs from 'fs'; import path from 'path'; import MagicString from 'magic-string';
import { parse } from '@babel/parser'; import _t from '@babel/traverse'; const traverse = _t.default || _t;
const WRITE = process.argv.includes('--write');
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(jsx|tsx)$/.test(f.name)) files.push(p); } })('src');
const INLINE = new Set(['b', 'strong', 'span', 'em', 'i', 'u', 'a', 'code', 'small', 'mark']);
const HEB = /[\u0590-\u05FF]/;
const trCall = (c) => c.type === 'JSXExpressionContainer' && c.expression.type === 'CallExpression' && ['tr', 'trI18n'].includes(c.expression.callee.name) && c.expression.arguments[0]?.type === 'StringLiteral';
function cleanText(v) { // babel's JSX whitespace rules
  const lines = v.split(/\r\n|\n|\r/); let last = 0; lines.forEach((l, i) => { if (/[^ \t]/.test(l)) last = i; });
  let out = '';
  lines.forEach((line, i) => { const first = i === 0, isLast = i === lines.length - 1; let t = line.replace(/\t/g, ' ');
    if (!first) t = t.replace(/^[ ]+/, ''); if (!isLast) t = t.replace(/[ ]+$/, '');
    if (t) { if (i !== last) t += ' '; out += t; } });
  return out;
}
const newKeys = new Map(); let changedFiles = 0, conv = 0;
for (const f of files) {
  if (/\/hotel\/|_archive|\.test\./.test(f)) continue;
  const src = fs.readFileSync(f, 'utf8'); if (!src.includes('tr(')) continue;
  let ast; try { ast = parse(src, { sourceType: 'module', plugins: ['jsx', 'typescript'] }); } catch { continue; }
  const ms = new MagicString(src); const done = []; let trName = null;
  traverse(ast, { ImportDeclaration(p) { if (p.node.source.value === '@/lib/i18n/tr') trName = p; } });
  const qualifies = (node) => {
    const ch = node.children;
    if (ch.some(c => c.type === 'JSXSpreadChild' || (c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression'))) return null;
    const trs = ch.filter(trCall); if (!trs.length) return null;
    const inlineEl = ch.some(c => c.type === 'JSXElement' && INLINE.has(c.openingElement.name.name));
    if (trs.length < 2 && !inlineEl) return null;
    let tpl = '', args = [];
    for (const c of ch) {
      if (c.type === 'JSXText') { tpl += cleanText(c.value); continue; }
      if (trCall(c)) { const call = c.expression; let s = call.arguments[0].value; const extra = call.arguments.slice(1);
        if (extra.some(a => a.type === 'SpreadElement')) return null;
        const base = args.length; s = s.replace(/\{(\d+)\}/g, (m, i) => `{${base + +i}}`); extra.forEach(a => args.push(src.slice(a.start, a.end))); tpl += s; continue; }
      if (c.type === 'JSXExpressionContainer' && c.expression.type === 'StringLiteral') { tpl += c.expression.value; continue; }
      if (c.type === 'JSXExpressionContainer' && c.expression.type === 'TemplateLiteral' && !c.expression.expressions.length) { tpl += c.expression.quasis[0].value.cooked; continue; }
      if (c.type === 'JSXExpressionContainer') { tpl += `{${args.length}}`; args.push(src.slice(c.expression.start, c.expression.end)); continue; }
      if (c.type === 'JSXElement' || c.type === 'JSXFragment') { tpl += `{${args.length}}`; args.push(src.slice(c.start, c.end)); continue; }
      return null;
    }
    if (!HEB.test(tpl) || tpl.length > 400) return null;
    return { tpl, args };
  };
  traverse(ast, { JSXElement(p) {
    const q = qualifies(p.node); if (!q) return;
    if (done.some(d => p.node.start >= d[0] && p.node.end <= d[1])) return; // inside an already converted element
    const ch = p.node.children; const start = ch[0].start, end = ch[ch.length - 1].end;
    const lead = q.tpl.match(/^\s*/)[0], trail = q.tpl.match(/\s*$/)[0]; const key = q.tpl.trim();
    if (!key) return;
    const keyArgs = key.match(/\{(\d+)\}/g) || []; if (new Set(keyArgs).size !== q.args.length) return;
    let code = `{trJsx(${JSON.stringify(key)}${q.args.map(a => ', ' + a).join('')})}`;
    if (lead) code = `{${JSON.stringify(lead)}}` + code; if (trail) code = code + `{${JSON.stringify(trail)}}`;
    ms.overwrite(start, end, code); done.push([p.node.start, p.node.end]); conv++;
    newKeys.set(key, (newKeys.get(key) || []).concat(f.replace('src/', '') + ':' + p.node.loc.start.line));
  } });
  if (!done.length) continue;
  if (trName) { const spec = trName.node.specifiers; if (!spec.some(s => s.imported?.name === 'trJsx')) ms.appendLeft(spec[spec.length - 1].end, ', trJsx'); }
  else ms.prepend("import { trJsx } from '@/lib/i18n/tr';\n");
  changedFiles++; if (WRITE) fs.writeFileSync(f, ms.toString());
}
const prev = fs.existsSync('scripts/i18n/out/frag-keys.json') ? JSON.parse(fs.readFileSync('scripts/i18n/out/frag-keys.json', 'utf8')) : {};
for (const [k, v] of newKeys) prev[k] = v;
fs.writeFileSync('scripts/i18n/out/frag-keys.json', JSON.stringify(prev, null, 1));
console.log({ files: changedFiles, converted: conv, keys: newKeys.size, write: WRITE });
