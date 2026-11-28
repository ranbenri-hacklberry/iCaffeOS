// Find JSX elements whose children mix tr("...") text with other expressions/elements (split sentences)
import fs from 'fs'; import path from 'path'; import {parse} from '@babel/parser'; import _t from '@babel/traverse'; const traverse=_t.default||_t;
const files=[];(function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name);if(f.isDirectory())walk(p);else if(/\.(jsx|tsx)$/.test(f.name))files.push(p);}})('src');
const isTr=c=>c.type==='JSXExpressionContainer'&&c.expression.type==='CallExpression'&&['tr','trI18n'].includes(c.expression.callee.name)&&c.expression.arguments[0]?.type==='StringLiteral';
let n=0,byKind={};const samples=[];
for(const f of files){if(/hotel|_archive/.test(f))continue;const src=fs.readFileSync(f,'utf8');if(!src.includes('tr('))continue;let ast;try{ast=parse(src,{sourceType:'module',plugins:['jsx','typescript']});}catch{continue}
traverse(ast,{JSXElement(p){const ch=p.node.children.filter(c=>!(c.type==='JSXText'&&!c.value.trim()));const trs=ch.filter(isTr);if(!trs.length||ch.length<2)return;
const others=ch.filter(c=>!isTr(c));if(!others.length)return;
const kinds=others.map(c=>c.type==='JSXElement'?('el:'+(c.openingElement.name.name||'?')):c.type==='JSXExpressionContainer'?'expr:'+c.expression.type:c.type);
const k=kinds.every(x=>x.startsWith('expr:')&&!x.includes('Logical')&&!x.includes('Conditional')&&!x.includes('JSX'))?'exprOnly':kinds.every(x=>/^el:(b|strong|span|em|i|u|code|br)$/.test(x)||x.startsWith('expr:'))?'inline':'other';
byKind[k]=(byKind[k]||0)+1;n++;if(samples.length<25&&k!=='other')samples.push(f.replace('src/','')+':'+p.node.loc.start.line+' '+k+' | '+src.slice(p.node.start,p.node.end).replace(/\s+/g,' ').slice(0,170));}});}
console.log(n,byKind);console.log(samples.join('\n'));
