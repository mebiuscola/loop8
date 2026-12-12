// Concept index in the browser (docs/tasks/016-concept-index-ui.md). Fixed acceptance test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,go,waitFor,waitText,click,fill,text} from './helpers/app.mjs';

function pdf(words){const content='BT /F1 12 Tf 50 700 Td ('+words+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

const select=(ui,selector,words)=>waitFor(ui,`(()=>{
 const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(words)}));
 if(!el)return false;
 const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let at=0,node,start=null,end=null;const from=el.textContent.indexOf(${JSON.stringify(words)}),to=from+${words.length};
 while((node=walker.nextNode())){const len=node.textContent.length;if(!start&&from<at+len)start=[node,from-at];if(!end&&to<=at+len){end=[node,to-at];break;}at+=len;}
 const r=document.createRange();r.setStart(...start);r.setEnd(...end);const s=getSelection();s.removeAllRanges();s.addRange(r);
 el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));return true;
})()`,{label:'select '+words});

const first='Freud finds the uncanny in a familiar house that turns strange at night.';
const second='The uncanny returns when the narrator walks through every quiet room again.';

test('concept index: create an entry, follow it across weeks, underline in the reader, file a passage, hide a place',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-concepts-ui-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  const course=await api('/api/courses',{name:'Gothic'});
  const weeks=[];
  for(const [n,words] of [[3,first],[7,second]]){
   const p=await api('/api/projects',{courseId:course.id,week:n});
   const route='/api/projects/'+p.id;
   const up=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reading'+n+'.pdf'},body:pdf(words)});assert.equal(up.status,201);
   const ref=(await up.json()).files.find(f=>f.role==='reading');
   assert.equal((await fetch(base+route+'/parsed?source='+ref.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:words}])})).status,200);
   weeks.push({id:p.id,ref:ref.id});
  }
  ui=await launchRenderer(base,{});

  // 1. The concept index is a global page in the course list; a new entry shows its weeks.
  await openApp(ui,'/w/'+weeks[0].id+'/overview');
  await click(ui,'概念索引','nav a');
  await waitFor(ui,"location.hash==='#/concepts'",{label:'concept index opened'});
  await click(ui,'新建条目');
  await fill(ui,'名称','uncanny');
  await click(ui,'保存','dialog button');
  await waitText(ui,'2 周','main');

  // 2. The entry page lists both weeks with their source; "打开" goes to the reader.
  await click(ui,'uncanny','main a');
  await waitFor(ui,"location.hash.startsWith('#/concepts/')",{label:'entry page'});
  await waitText(ui,'第 7 周','main');
  const page=await text(ui,'main');
  assert.match(page,/第 3 周/);assert.match(page,/文献原文/);assert.match(page,/Gothic/);
  const entryHash=await ui.evaluate('location.hash');
  await click(ui,'打开','main .hit a');
  await waitFor(ui,"location.hash.includes('/read/ref/')",{label:'reader opened'});

  // 3. The reader underlines the entry in the original; its card counts the weeks and opens the entry.
  await waitFor(ui,"[...document.querySelectorAll('main p[lang=en] .concept-term')].some(e=>/uncanny/i.test(e.textContent))",{label:'underline'});
  await ui.evaluate("(()=>{document.querySelector('main p[lang=en] .concept-term').click();return true;})()");
  await waitText(ui,'出现在 2 周');
  await click(ui,'打开条目');
  await waitFor(ui,`location.hash===${JSON.stringify(entryHash)}`,{label:'back to the entry'});

  // 4. A passage without the word is filed under the entry from the selection toolbar.
  await go(ui,'/w/'+weeks[1].id+'/read/ref/'+encodeURIComponent(weeks[1].ref)+'/p/1');
  await select(ui,'main p[lang=en]','every quiet room');
  await click(ui,'归到条目…');
  await click(ui,'uncanny','dialog button');
  // 等本次保存和条目刷新完成。自动命中也包含这段话，只核对手动归入的原文。
  await waitText(ui,'已归到「uncanny」','dialog[open][aria-label="归到条目"]');
  await click(ui,'打开条目','dialog[open] a');
  await waitFor(ui,`location.hash===${JSON.stringify(entryHash)}`,{label:'已打开归入的条目'});
  await waitText(ui,'我归到这里的原文','main');
  assert.equal(await text(ui,'main .filed .excerpt'),'every quiet room');

  // 5. Selected words become a new entry.
  await go(ui,'/w/'+weeks[0].id+'/read/ref/'+encodeURIComponent(weeks[0].ref)+'/p/1');
  await select(ui,'main p[lang=en]','Freud');
  await click(ui,'加入概念索引');
  await waitFor(ui,"document.querySelector('dialog input')?.value==='Freud'",{label:'name prefilled'});
  await fill(ui,'类型','person');
  await click(ui,'保存','dialog button');
  // 只有新建请求和索引刷新都完成后，对话框才显示本次新增的名称。
  await waitText(ui,'已加入「Freud」','dialog[open][aria-label="加入概念索引"]');
  const list=await api('/api/concepts');
  const freud=list.entries.find(e=>e.name==='Freud');
  assert(freud,JSON.stringify(list.entries));assert.equal(freud.type,'person');assert.equal(freud.weeks,1);

  // 6. "不是这个意思" hides a place; it can be restored.
  await go(ui,entryHash.slice(1));
  await waitText(ui,'第 7 周','main');
  await click(ui,'不是这个意思','main .hit button');
  await waitText(ui,'已隐藏','main');
  await click(ui,'恢复','main button');
  await waitFor(ui,"document.querySelectorAll('main .hit').length===2",{label:'restored'});
 }finally{await ui?.close?.();child.kill();await new Promise(r=>child.exitCode!==null?r():child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
