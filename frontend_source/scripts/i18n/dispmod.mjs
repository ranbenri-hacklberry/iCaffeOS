// Display-time translation for values that come from Hebrew string lists / name-unit-category props.
// Wraps JSX text children {x}, {x.label}, {ARR[i]} in tr() — values themselves (compared with DB) are untouched.
// Also collects those Hebrew list/prop literals into out/disp-keys.json for the dictionaries.
// Usage: node scripts/i18n/dispmod.mjs [--write]
import fs from 'fs'; import MagicString from 'magic-string';
import { parse } from '@babel/parser'; import _t from '@babel/traverse'; const traverse = _t.default || _t;
const WRITE = process.argv.includes('--write');
const HEB = /[\u0590-\u05FF]/;
const skipped = fs.readFileSync('scripts/i18n/out/skipped.txt', 'utf8') + '\n' + fs.readFileSync('scripts/i18n/out/skipped-admin.txt', 'utf8');
const files = [...new Set(skipped.split('\n').filter(l => /\[(strarray|prop:(name|category|unit|value|status))\]/.test(l)).map(l => l.split(':')[0]))]
  .filter(f => f && fs.existsSync(f) && /\.(jsx|tsx)$/.test(f) && !/_deprecated|\/hotel\/|NotFound/.test(f));
const PROP_KEYS = new Set(['name', 'category', 'unit', 'value', 'status', 'label', 'title']);
const BAD_VAR = /prompt|instruction|system|keyword|pattern|regex|aliases|match/i;
const keys = new Set(); let wraps = 0, changed = 0;
const isTrCall = (n) => n.type === 'CallExpression' && ['tr', 'trI18n', 'trJsx', 't'].includes(n.callee.name);
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8'); let ast; try { ast = parse(src, { sourceType: 'module', plugins: ['jsx', 'typescript'] }); } catch { continue; }
  const ms = new MagicString(src); let n = 0, trImport = null, trBound = false, trLocal = 'tr';
  traverse(ast, { ImportDeclaration(p) { if (p.node.source.value === '@/lib/i18n/tr') { const sp = p.node.specifiers.find(s => s.imported?.name === 'tr'); if (sp) trLocal = sp.local.name; } }, Program(p) { if (trLocal === 'tr' && p.scope.hasBinding('tr') && !p.scope.getBinding('tr').path.isImportSpecifier()) trLocal = null; } });
  if (!trLocal) { console.log('skip (tr shadowed)', f); continue; }
  traverse(ast, {
    ImportDeclaration(p) { if (p.node.source.value === '@/lib/i18n/tr') { trImport = p.node; trBound = p.node.specifiers.some(s => s.imported?.name === 'tr'); } },
    ArrayExpression(p) {
      const els = p.node.elements; if (!els.length || !els.every(e => e && e.type === 'StringLiteral')) return;
      const decl = p.findParent(q => q.isVariableDeclarator()); if (decl && BAD_VAR.test(decl.node.id.name || '')) return;
      els.forEach(e => { if (HEB.test(e.value) && e.value.length <= 160) keys.add(e.value); });
    },
    ObjectProperty(p) {
      const k = p.node.key.name || p.node.key.value; const v = p.node.value;
      if (PROP_KEYS.has(k) && v.type === 'StringLiteral' && HEB.test(v.value) && v.value.length <= 160) keys.add(v.value);
    },
    JSXExpressionContainer(p) {
      if (!p.parentPath.isJSXElement() && !p.parentPath.isJSXFragment()) return; // children only, never attributes
      const e = p.node.expression;
      if (!(e.type === 'Identifier' || e.type === 'MemberExpression' || e.type === 'OptionalMemberExpression')) return;
      const s = src.slice(e.start, e.end);
      if (/^(children|props\.children)$/.test(s) || /(id|Id|ID|price|Price|count|Count|qty|Qty|total|Total|amount|Amount|phone|Phone|time|Time|date|Date|icon|Icon|length|number|Number|email|url|percent|index)$/.test(s)) return;
      if (/\.(name|item_name|full_name|customer_name|driver_name|supplier_name|first_name|last_name)$/.test(s) && !/opt|option|mod|unit|cat|group|day|status|type|role|app/i.test(s)) return;
      ms.overwrite(e.start, e.end, `${trLocal}(${s})`); n++;
    },
  });
  if (!n) continue;
  if (!trBound) { if (trImport) ms.appendLeft(trImport.specifiers.at(-1).end, ', tr'); else ms.prepend("import { tr } from '@/lib/i18n/tr';\n"); }
  wraps += n; changed++; if (WRITE) fs.writeFileSync(f, ms.toString());
}
fs.writeFileSync('scripts/i18n/out/disp-keys.json', JSON.stringify([...keys], null, 1));
console.log({ files: files.length, changed, wraps, keys: keys.size, write: WRITE });
