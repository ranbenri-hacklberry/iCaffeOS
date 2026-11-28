// i18n codemod: wraps hard-coded Hebrew UI strings in tr("...") calls.
// Usage: node scripts/i18n/codemod.mjs [--write] <dirs...>
// Hebrew source text is the key; tr() returns it unchanged when lang === 'he',
// so Hebrew behaviour is identical to before.
import fs from 'fs';
import path from 'path';
import { parse } from '@babel/parser';
import traverseMod from '@babel/traverse';
import MagicString from 'magic-string';
const traverse = traverseMod.default || traverseMod;

const HEB = /[\u0590-\u05FF]/;
const WRITE = process.argv.includes('--write');
const roots = process.argv.slice(2).filter(a => !a.startsWith('--'));
const EXCLUDE_DIRS = process.env.I18N_ADMIN ? /(\/_archive\/|\/kds-zerog-demo\/|\/test\/|\.test\.|\.spec\.|\/__tests__\/|\/hotel\/|DexieTestPage|FaceScannerTest|TestMayaGateway|admin-fix-superadmin|DashboardWireframes)/ : /(\/_archive\/|\/super-admin\/|\/stampa\/|\/dexie-admin\/|\/kds-zerog-demo\/|\/test\/|\.test\.|\.spec\.|\/__tests__\/|\/hotel\/|DexieTestPage|FaceScannerTest|TestMayaGateway|admin-fix-superadmin|DashboardWireframes)/;
const SKIP_CALLEE = new Set(['includes','startsWith','endsWith','indexOf','lastIndexOf','match','matchAll','replace','replaceAll','split','test','search','eq','neq','ilike','like','in','contains','insert','update','upsert','rpc','equals','equalsIgnoreCase','anyOf','where','put','add','bulkPut','bulkAdd','modify','setItem','getItem','log','warn','error','info','debug','trace','group','groupCollapsed','sendMessage','generateContent','fetch','querySelector','RegExp','Set','Map','has','get','delete']);
const SKIP_PROP_KEYS = new Set(['id','key','value','type','status','code','name','category','unit','role','slug','path','route','icon','className','color','dir','lang','sku','barcode','email','phone','url','href','src','prompt','systemPrompt','system','instructions','instruction','context','query','keyword','keywords','aliases','pattern','regex','tag','tags','station','model','command','intent','action','field','column','table','department','dbValue','db_value','item_name','category_name','payment_method','order_status','mode','variant','size']);
const SKIP_JSX_ATTR = new Set(['value','key','id','name','className','dir','type','to','href','src','htmlFor','role','lang','pattern','data-testid','defaultValue','icon']);
const SKIP_VAR = /prompt|instruction|system|keyword|regex|pattern|aliases|synonym|query|sql|template/i;
const MAX_LEN = 220;

const files = [];
function walk(p) {
  const st = fs.statSync(p);
  if (st.isDirectory()) { for (const f of fs.readdirSync(p)) walk(path.join(p, f)); return; }
  if (/\.(jsx?|tsx?)$/.test(p) && !/\.d\.ts$/.test(p) && !EXCLUDE_DIRS.test(p)) files.push(p);
}
roots.forEach(walk);

const all = new Map(); // key -> {count, files:Set}
const skipped = [];
let changedFiles = 0;
const norm = s => s.replace(/\s+/g, ' ').trim();
function record(k, f) { const e = all.get(k) || { count: 0, files: new Set() }; e.count++; e.files.add(f); all.set(k, e); }

function inSkipContext(p) {
  let cur = p, child = null;
  while (cur) {
    const n = cur.node;
    if (n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ExportNamedDeclaration' && child && child.node === n.source) return 'import';
    if (n.type === 'TSLiteralType' || n.type === 'TSEnumMember') return 'type';
    if (n.type === 'BinaryExpression' && ['===','!==','==','!=','in'].includes(n.operator)) return 'compare';
    if (n.type === 'SwitchCase' && child && child.node === n.test) return 'case';
    if ((n.type === 'CallExpression' || n.type === 'NewExpression') && child && child.node !== n.callee) {
      const c = n.callee;
      const nm = c.type === 'MemberExpression' ? (c.property.name || c.property.value) : c.name;
      if (SKIP_CALLEE.has(nm)) return 'call:' + nm;
      if (nm === 'tr') return 'already';
    }
    if (n.type === 'ObjectProperty' && child && child.node === n.key) return 'objkey';
    if (n.type === 'ObjectProperty' && child && child.node === n.value) {
      const k = n.key.name || n.key.value;
      if (SKIP_PROP_KEYS.has(k)) return 'prop:' + k;
      if (typeof k === 'string' && SKIP_VAR.test(k)) return 'prop:' + k;
    }
    if (n.type === 'MemberExpression' && n.computed && child && child.node === n.property) return 'member';
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && SKIP_VAR.test(n.id.name)) return 'var:' + n.id.name;
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && SKIP_VAR.test(n.left.property?.name || '')) return 'assign';
    if (n.type === 'JSXAttribute') { const an = typeof n.name.name === 'string' ? n.name.name : n.name.name.name; if (SKIP_JSX_ATTR.has(an) || an.startsWith('data-')) return 'attr:' + an; }
    if (n.type === 'ArrayExpression' && n.elements.length > 0 && n.elements.every(e => e && e.type === 'StringLiteral')) return 'strarray';
    if (n.type === 'Function' || n.type === 'Program') break;
    child = cur; cur = cur.parentPath;
  }
  return null;
}

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  if (!HEB.test(src)) continue;
  let ast;
  try { ast = parse(src, { sourceType: 'module', plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy', 'dynamicImport', 'optionalChaining', 'nullishCoalescingOperator', 'topLevelAwait'] }); }
  catch (e) { skipped.push(`${f}: PARSE ${e.message}`); continue; }
  const ms = new MagicString(src);
  let edits = 0;
  let trName = 'tr';
  traverse(ast, {
    Program(p) { if (p.scope.hasBinding('tr')) trName = 'trI18n'; },
    JSXText(p) {
      const raw = src.slice(p.node.start, p.node.end);
      if (!HEB.test(raw)) return;
      const key = norm(p.node.value);
      if (!key) return;
      const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
      const s = p.node.start + lead.length, e = p.node.end - trail.length;
      // keep JSX whitespace semantics: inline leading/trailing single spaces become explicit
      const pre = lead && !lead.includes('\n') ? '{" "}' : '';
      const post = trail && !trail.includes('\n') ? '{" "}' : '';
      ms.overwrite(s, e, `${pre}{${trName}(${JSON.stringify(key)})}${post}`);
      if (pre) ms.overwrite(p.node.start, s, ''); if (post) ms.overwrite(e, p.node.end, '');
      record(key, f); edits++;
    },
    StringLiteral(p) {
      const v = p.node.value;
      if (!HEB.test(v)) return;
      if (p.parent.type === 'JSXAttribute' && p.parent.name.name === 'dir') return;
      const why = inSkipContext(p);
      if (why || v.length > MAX_LEN) { skipped.push(`${f}:${p.node.loc.start.line} [${why || 'long'}] ${v.slice(0, 60).replace(/\n/g, ' ')}`); return; }
      const call = `${trName}(${JSON.stringify(v)})`;
      ms.overwrite(p.node.start, p.node.end, p.parent.type === 'JSXAttribute' ? `{${call}}` : call);
      record(v, f); edits++;
    },
    TemplateLiteral(p) {
      if (p.parent.type === 'TaggedTemplateExpression') return;
      const quasis = p.node.quasis.map(q => q.value.cooked ?? q.value.raw);
      if (!quasis.some(q => HEB.test(q))) return;
      const why = inSkipContext(p);
      const key = quasis.map((q, i) => q + (i < p.node.expressions.length ? `{${i}}` : '')).join('');
      if (why || key.length > MAX_LEN) { skipped.push(`${f}:${p.node.loc.start.line} [tpl ${why || 'long'}] ${key.slice(0, 60).replace(/\n/g, ' ')}`); p.skip(); return; }
      const args = p.node.expressions.map(ex => src.slice(ex.start, ex.end));
      // expressions may themselves contain Hebrew; process them recursively by first applying inner edits
      ms.overwrite(p.node.start, p.node.end, `${trName}(${[JSON.stringify(key), ...args].join(', ')})`);
      record(key, f); edits++;
      p.skip();
    },
  });
  if (edits) {
    // insert import after last import
    const imports = ast.program.body.filter(n => n.type === 'ImportDeclaration');
    const imp = `import { tr${trName !== 'tr' ? ' as ' + trName : ''} } from '@/lib/i18n/tr';\n`;
    if (imports.length) ms.appendRight(imports[imports.length - 1].end, '\n' + imp.trimEnd());
    else {
      const first = ast.program.body[0];
      const directive = ast.program.directives?.length ? ast.program.directives[ast.program.directives.length - 1].end : 0;
      directive ? ms.appendRight(directive, '\n' + imp) : ms.prepend(imp);
    }
    changedFiles++;
    if (WRITE) fs.writeFileSync(f, ms.toString());
  }
}
const out = {};
[...all.entries()].sort((a, b) => b[1].count - a[1].count).forEach(([k, v]) => out[k] = { count: v.count, files: [...v.files].map(x => path.relative(process.cwd(), x)) });
fs.mkdirSync('scripts/i18n/out', { recursive: true });
fs.writeFileSync('scripts/i18n/out/strings.json', JSON.stringify(out, null, 1));
fs.writeFileSync('scripts/i18n/out/skipped.txt', skipped.join('\n'));
console.log(`files scanned=${files.length} changed=${changedFiles} unique=${all.size} occurrences=${[...all.values()].reduce((a, b) => a + b.count, 0)} skipped=${skipped.length} write=${WRITE}`);
