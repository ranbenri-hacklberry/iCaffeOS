// Replaces hard-coded dir="rtl" with dir={uiDir()} and 'he-IL' locale literals with uiLocale().
import fs from 'fs'; import path from 'path';
import { parse } from '@babel/parser'; import traverseMod from '@babel/traverse'; import MagicString from 'magic-string';
const traverse = traverseMod.default || traverseMod;
const WRITE = process.argv.includes('--write');
const roots = process.argv.slice(2).filter(a => !a.startsWith('--'));
const EX = /(\/_archive\/|\/super-admin\/|\/stampa\/|\/dexie-admin\/|\/kds-zerog-demo\/|\/test\/|\.test\.|\/hotel\/)/;
const files = []; const walk = p => { const s = fs.statSync(p); if (s.isDirectory()) fs.readdirSync(p).forEach(f => walk(path.join(p, f))); else if (/\.(jsx?|tsx?)$/.test(p) && !EX.test(p)) files.push(p); };
roots.forEach(walk);
let nDir = 0, nLoc = 0, nFiles = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8'); if (!/dir="rtl"|dir='rtl'|he-IL/.test(src)) continue;
  let ast; try { ast = parse(src, { sourceType: 'module', plugins: ['jsx', 'typescript', 'decorators-legacy'] }); } catch { console.log('PARSE', f); continue; }
  const ms = new MagicString(src); const need = new Set();
  traverse(ast, {
    JSXAttribute(p) { const v = p.node.value; if (p.node.name.name === 'dir' && v && v.type === 'StringLiteral' && v.value === 'rtl') { ms.overwrite(v.start, v.end, '{uiDir()}'); need.add('uiDir'); nDir++; } },
    StringLiteral(p) {
      if (p.node.value !== 'he-IL') return;
      const par = p.parent; if (par.type === 'BinaryExpression' || par.type === 'ObjectProperty' && par.key === p.node || par.type === 'JSXAttribute') return;
      ms.overwrite(p.node.start, p.node.end, 'uiLocale()'); need.add('uiLocale'); nLoc++;
    },
  });
  if (!need.size) continue;
  const imports = ast.program.body.filter(n => n.type === 'ImportDeclaration');
  const existing = imports.find(n => n.source.value === '@/lib/i18n/tr');
  if (existing) { const names = existing.specifiers.map(s => s.imported.name); const add = [...need].filter(n => !names.includes(n)); if (add.length) ms.appendLeft(existing.specifiers[existing.specifiers.length - 1].end, ', ' + add.join(', ')); }
  else { const imp = `import { ${[...need].join(', ')} } from '@/lib/i18n/tr';`; imports.length ? ms.appendRight(imports[imports.length - 1].end, '\n' + imp) : ms.prepend(imp + '\n'); }
  nFiles++; if (WRITE) fs.writeFileSync(f, ms.toString());
}
console.log({ nFiles, nDir, nLoc, WRITE });
