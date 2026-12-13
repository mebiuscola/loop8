// Card 027 (fixed acceptance test): the "Endless August" fused theme lives in tokens.css and base.css,
// and components use only variables (no raw colours).
// Card 032 (user decision 2026-12-12): lavender as the only accent, one bundled serif family (Noto Serif
// SC) for the whole interface, nothing below 13px. Card 033 (user, same day): the beige comes back —
// warm beige page, cream cards, a slightly deeper beige course list.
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

test('the theme is warm beige with cream cards and a soft lavender accent',()=>{
 assert.equal(resolve(token('bg-app')).toLowerCase(),'#f5f1e8');
 assert.equal(resolve(token('bg-raised')).toLowerCase(),'#fffdf8');
 assert.equal(resolve(token('accent')).toLowerCase(),'#5b5793');
 assert.equal(resolve(token('bg-sidebar')).toLowerCase(),'#efe9dc');
 assert.match(resolve(token('font-display')),/Noto Serif SC/);
 assert.match(token('font-mono'),/monospace/);
 assert.ok(token('highlight'),'the "now" marker colour is a token');
 assert.doesNotMatch(resolve(token('highlight')),/amber|#f2b544/i,'no bright amber: lavender is the only accent');
 assert.ok(token('radius-pill')&&token('radius-lg')&&token('shadow-primary'),'pill, large radius and primary shadow tokens exist');
 assert.doesNotMatch(tokens,/teal/i,'the old deep-teal palette is gone');
});

// 2026-12-13 (user decision): controls in a bundled sans, titles and reading text in the bundled serif.
test('controls in a bundled sans, titles and reading text in the bundled serif, sizes from 13px',()=>{
 assert.equal(token('font-ui'),'var(--font-sans)','controls, lists and labels use the sans');
 for(const name of ['font-display','font-reading'])assert.equal(token(name),'var(--font-serif)',`--${name} uses the serif`);
 assert.match(token('font-serif'),/^"Source Serif 4 Variable","Noto Serif SC Variable"/);
 assert.match(token('font-sans'),/^"Inter Variable","Noto Sans SC Variable"/);
 const main=readFileSync(join(root,'main.ts'),'utf8');
 for(const pkg of ['source-serif-4','noto-serif-sc','noto-sans-sc','inter'])assert.match(main,new RegExp(`import '@fontsource-variable/${pkg}'`),`${pkg} is bundled with the app, not loaded from the network`);
 for(const m of tokens.matchAll(/--text-[a-z0-9]+:(\d+)px/g))assert.ok(Number(m[1])>=13,`font size ${m[0]} is at least 13px`);
 assert.ok(Number(token('text-reading').replace('px',''))>=16,'reading text is at least 16px');
});

test('base styles give the shared components: buttons, pill segmented control, chips, cards',()=>{
 for(const cls of ['.btn','.btn-primary','.btn-quiet','.seg','.chip','.card'])assert.ok(base.includes(cls+'{')||base.includes(cls+' ')||base.includes(cls+':'),`${cls} is styled in base.css`);
 assert.match(base,/h1,h2\{[^}]*font-family:var\(--font-display\)/,'page and card titles use the display face');
});

test('components use only variables, never raw colour values',()=>{
 const offenders=[];
 for(const file of [...svelteFiles(join(root,'components')),join(root,'App.svelte')]){
  const style=(readFileSync(file,'utf8').match(/<style[^>]*>([\s\S]*?)<\/style>/)||[,''])[1];
  for(const m of style.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi))offenders.push(`${file.slice(root.length)}: ${m[0]}`);
 }
 assert.deepEqual(offenders,[]);
});
