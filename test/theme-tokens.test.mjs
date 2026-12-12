// Card 027 (fixed acceptance test): the "Endless August" fused theme — warm paper, soft lavender,
// a serif display face and the shared SaaS-style components — lives in tokens.css and base.css,
// and components use only variables (no raw colours).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../web/src/',import.meta.url));
const tokens=readFileSync(join(root,'styles/tokens.css'),'utf8');
const base=readFileSync(join(root,'styles/base.css'),'utf8');
function token(name){const m=tokens.match(new RegExp(`--${name}:([^;]+);`));assert.ok(m,`token --${name} is defined`);return m[1].trim();}
function resolve(value,depth=0){const m=value.match(/^var\(--([a-z0-9-]+)\)$/i);return m&&depth<5?resolve(token(m[1]),depth+1):value;}
function svelteFiles(dir){return readdirSync(dir).flatMap(name=>{const p=join(dir,name);return statSync(p).isDirectory()?svelteFiles(p):p.endsWith('.svelte')?[p]:[];});}

test('the theme is warm paper with a soft lavender accent and a serif display face',()=>{
 assert.equal(resolve(token('bg-app')).toLowerCase(),'#f4f0e6');
 assert.equal(resolve(token('bg-raised')).toLowerCase(),'#fffdf8');
 assert.equal(resolve(token('accent')).toLowerCase(),'#5b5793');
 assert.equal(resolve(token('bg-sidebar')).toLowerCase(),'#e9e3d4');
 assert.match(token('font-display'),/Noto Serif SC/);
 assert.match(token('font-mono'),/monospace/);
 assert.ok(token('highlight'),'the one high-energy colour (countdowns, "now") is a token');
 assert.ok(token('radius-pill')&&token('radius-lg')&&token('shadow-primary'),'pill, large radius and primary shadow tokens exist');
 assert.doesNotMatch(tokens,/teal/i,'the old deep-teal palette is gone');
});

test('base styles give the shared components: buttons, pill segmented control, chips, cards',()=>{
 for(const cls of ['.btn','.btn-primary','.btn-quiet','.seg','.chip','.card'])assert.ok(base.includes(cls+'{')||base.includes(cls+' ')||base.includes(cls+':'),`${cls} is styled in base.css`);
 assert.match(base,/h1,h2[^{]*\{[^}]*font-family:var\(--font-display\)/,'headings use the display face');
});

test('components use only variables, never raw colour values',()=>{
 const offenders=[];
 for(const file of [...svelteFiles(join(root,'components')),join(root,'App.svelte')]){
  const style=(readFileSync(file,'utf8').match(/<style[^>]*>([\s\S]*?)<\/style>/)||[,''])[1];
  for(const m of style.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi))offenders.push(`${file.slice(root.length)}: ${m[0]}`);
 }
 assert.deepEqual(offenders,[]);
});
