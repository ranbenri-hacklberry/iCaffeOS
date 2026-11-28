import fs from 'fs'; import {parse} from '@babel/parser'; import _t from '@babel/traverse'; const traverse=_t.default||_t;
const files=process.argv.slice(2);
for(const f of files){const src=fs.readFileSync(f,'utf8');const ast=parse(src,{sourceType:'module',plugins:['jsx','typescript']});
traverse(ast,{ArrayExpression(p){const els=p.node.elements;if(!els.length||!els.every(e=>e&&e.type==='StringLiteral'))return;if(!els.some(e=>/[\u0590-\u05FF]/.test(e.value)))return;
let par=p.parentPath,label='';if(par.isVariableDeclarator())label='var '+par.node.id.name;else if(par.isObjectProperty())label='prop '+(par.node.key.name||par.node.key.value);else label=par.node.type;
console.log(f.replace('src/','')+':'+p.node.loc.start.line,label,'n='+els.length,JSON.stringify(els.slice(0,4).map(e=>e.value)).slice(0,110));}});}
