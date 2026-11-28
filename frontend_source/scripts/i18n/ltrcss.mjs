// Generate src/styles/i18n-ltr.css: mirrors physical Tailwind classes (written for the RTL-first UI)
// when an element is actually laid out LTR (English). Scoped to html[dir="ltr"] + :dir(ltr), so
// Hebrew and Arabic rendering is untouched. Re-run after UI changes: node scripts/i18n/ltrcss.mjs
import fs from 'fs'; import path from 'path';
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(jsx?|tsx?)$/.test(f.name)) files.push(p); } })('src');
const SCREENS = { '': null, sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const tokens = new Set();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?<![\w-])((?:(?:sm|md|lg|xl|2xl):)?-?(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-(?:tl|tr|bl|br)|space-x-reverse|divide-x-reverse|inset-x|mx|px|m|p|rounded|border)(?:-[\w./\[\]%#()]+)?)(?![\w-])/g)) tokens.add(m[1]);
const spacing = (v) => { if (v === 'px') return '1px'; if (v === '0') return '0px'; if (v === 'auto') return 'auto'; if (v === 'full') return '100%';
  if (/^\[.+\]$/.test(v)) return v.slice(1, -1).replace(/_/g, ' '); if (/^\d+(\.\d+)?$/.test(v)) return `${+v * 0.25}rem`;
  if (/^\d+\/\d+$/.test(v)) { const [a, b] = v.split('/'); return `${(+a / +b * 100).toFixed(6).replace(/\.?0+$/, '')}%`; } return null; };
const RADIUS = { '': '0.25rem', none: '0px', sm: '0.125rem', md: '0.375rem', lg: '0.5rem', xl: '0.75rem', '2xl': '1rem', '3xl': '1.5rem', full: '9999px' };
const radius = (v) => (v in RADIUS ? RADIUS[v] : /^\[.+\]$/.test(v) ? v.slice(1, -1) : null);
const bw = (v) => (v === '' ? '1px' : /^\d+$/.test(v) ? `${v}px` : /^\[.+\]$/.test(v) ? v.slice(1, -1) : null);
const esc = (s) => s.replace(/([^\w-])/g, '\\$1');
const notCls = (pfx) => `:not([class^="${pfx}"]):not([class*=" ${pfx}"]):not([class*=":${pfx}"])`;
const out = { '': [], sm: [], md: [], lg: [], xl: [], '2xl': [] };
const props = []; // @property declarations
const rule = (scr, cls, decls, extra = '') => out[scr].push(`html[dir="ltr"] .${esc(cls)}:dir(ltr)${extra} { ${decls} }`);
for (const tok of [...tokens].sort()) {
  const m = tok.match(/^(?:(sm|md|lg|xl|2xl):)?(-?)(.*)$/); const scr = m[1] || ''; const neg = m[2]; const body = m[3];
  let r;
  if ((r = body.match(/^(m|p)([lr])-(.+)$/))) {
    let v = spacing(r[3]); if (!v) continue; if (neg) v = `-${v}`;
    const P = r[1] === 'm' ? 'margin' : 'padding'; const from = r[2] === 'l' ? 'left' : 'right', to = from === 'left' ? 'right' : 'left';
    rule(scr, tok, `${P}-${to}: ${v};`);
    rule(scr, tok, `${P}-${from}: var(--ltr-${r[1]}x, 0px);`, notCls(`${r[1]}${to[0]}-`) + notCls(`-${r[1]}${to[0]}-`));
  } else if ((r = body.match(/^(m|p)x?-(.+)$/)) && !neg) { // base for resets
    const v = spacing(r[2]); if (!v) continue; rule(scr, tok, `--ltr-${r[1]}x: ${v};`);
  } else if ((r = body.match(/^(left|right)-(.+)$/))) {
    if (r[2] === '1/2') continue; // centering (left-1/2 -translate-x-1/2) must not move
    let v = spacing(r[2]); if (!v) continue; if (neg) v = `-${v}`;
    const to = r[1] === 'left' ? 'right' : 'left';
    rule(scr, tok, `${to}: ${v};`);
    rule(scr, tok, `${r[1]}: var(--ltr-ix, auto);`, notCls(`${to}-`) + notCls(`-${to}-`));
  } else if ((r = body.match(/^inset-x-(.+)$/)) && !neg) {
    const v = spacing(r[1]); if (v) rule(scr, tok, `--ltr-ix: ${v};`);
  } else if ((r = body.match(/^border-([lr])(?:-(\d+|\[[^\]]+\]))?$/))) {
    const v = bw(r[2] || ''); if (!v) continue; const from = r[1] === 'l' ? 'left' : 'right', to = from === 'left' ? 'right' : 'left';
    rule(scr, tok, `border-${to}-width: ${v}; border-${to}-style: solid;`);
    rule(scr, tok, `border-${from}-width: var(--ltr-bw, 0px);`, notCls(`border-${to[0]}`));
  } else if ((r = body.match(/^border(?:-(\d+|\[[^\]]+\]))?$/))) {
    const v = bw(r[1] || ''); if (v) rule(scr, tok, `--ltr-bw: ${v};`);
  } else if ((r = body.match(/^rounded-([lr])(?:-(.+))?$/))) {
    const v = radius(r[2] || ''); if (!v) continue; const s = r[1] === 'l' ? 'left' : 'right', o = s === 'left' ? 'right' : 'left';
    rule(scr, tok, `border-top-${o}-radius: ${v}; border-bottom-${o}-radius: ${v};`);
    rule(scr, tok, `border-top-${s}-radius: var(--ltr-r, 0px); border-bottom-${s}-radius: var(--ltr-r, 0px);`, notCls(`rounded-${o[0]}`));
  } else if ((r = body.match(/^rounded-(tl|tr|bl|br)(?:-(.+))?$/))) {
    const v = radius(r[2] || ''); if (!v) continue; const map = { tl: ['top-left', 'top-right'], tr: ['top-right', 'top-left'], bl: ['bottom-left', 'bottom-right'], br: ['bottom-right', 'bottom-left'] };
    const [from, to] = map[r[1]]; const opp = { tl: 'tr', tr: 'tl', bl: 'br', br: 'bl' }[r[1]];
    rule(scr, tok, `border-${to}-radius: ${v};`);
    rule(scr, tok, `border-${from}-radius: var(--ltr-r, 0px);`, notCls(`rounded-${opp}`));
  } else if ((r = body.match(/^rounded(?:-(.+))?$/)) && !neg) {
    const v = radius(r[1] || ''); if (v) rule(scr, tok, `--ltr-r: ${v};`);
  } else if (body === 'space-x-reverse' && !scr) {
    out[''].push(`html[dir="ltr"] .space-x-reverse:dir(ltr) > :not([hidden]) ~ :not([hidden]) { --tw-space-x-reverse: 0; }`);
  } else if (body === 'divide-x-reverse' && !scr) {
    out[''].push(`html[dir="ltr"] .divide-x-reverse:dir(ltr) > :not([hidden]) ~ :not([hidden]) { --tw-divide-x-reverse: 0; }`);
  }
}
for (const n of ['--ltr-mx', '--ltr-px', '--ltr-ix', '--ltr-bw', '--ltr-r']) props.push(`@property ${n} { syntax: '*'; inherits: false; }`);
const arrows = ['arrow-right', 'arrow-left', 'chevron-right', 'chevron-left', 'chevrons-right', 'chevrons-left', 'arrow-big-right', 'arrow-big-left', 'arrow-right-circle', 'arrow-left-circle', 'circle-arrow-right', 'circle-arrow-left', 'circle-chevron-right', 'circle-chevron-left', 'move-right', 'move-left', 'arrow-right-left', 'corner-down-left', 'corner-down-right', 'undo', 'redo', 'undo-2', 'redo-2'];
let css = `/* AUTO-GENERATED by scripts/i18n/ltrcss.mjs — do not edit by hand.\n * The UI is RTL-first; in English (html[dir=ltr]) physical left/right utilities are mirrored\n * and directional arrows are flipped. Hebrew/Arabic are unaffected. */\n${props.join('\n')}\n`;
css += `html[dir="ltr"] :is(${arrows.map(a => '.lucide-' + a).join(', ')}):dir(ltr) { scale: -1 1; }\n`;
css += `html[dir="ltr"] .text-left:dir(ltr) { text-align: right; }\n`.replace(/.*\n/, ''); // (text-left intentionally not mirrored)
css += out[''].join('\n') + '\n';
for (const s of ['sm', 'md', 'lg', 'xl', '2xl']) if (out[s].length) css += `@media (min-width: ${SCREENS[s]}px) {\n${out[s].join('\n')}\n}\n`;
fs.writeFileSync('src/styles/i18n-ltr.css', css);
console.log('tokens', tokens.size, 'rules', Object.values(out).reduce((a, b) => a + b.length, 0), 'bytes', css.length);
