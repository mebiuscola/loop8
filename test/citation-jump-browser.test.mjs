// Card 024 fixed acceptance test: a Deep Dive citation opens the cited paragraph in the bilingual
// reading page of the app (no separate page), highlights it, offers a way back, and an optional
// hover card previews it. Old exported links are sent into the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,reload,waitFor,waitText,click,fill,has} from './helpers/app.mjs';
import {listenSafe} from '../lib/ports.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const opening='An opening paragraph that sets the scene on the first page of the reading.';
const quote='Distance is an analytical scale, not an excuse to ignore form.';
function originalPdf(){const content='BT /F1 12 Tf 50 700 Td ('+opening+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

test('a Deep Dive citation opens the cited paragraph in the bilingual reading page, with a way back and an optional hover card',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-cite-jump-'));let calls=0;
 const mock=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const b=JSON.parse(raw),system=b.messages[0].content,input=JSON.parse(b.messages[1].content);calls++;let output='Original course navigation notes';
  if(system.includes('Deep Dive issue plan'))output=JSON.stringify({centralQuestion:'Does scale replace form?',issues:[{question:'Does scale replace form?',searchQueries:['analytical scale form']}]});
  else if(system.includes('Weekly synthesis')){const e=input.readingEvidence.find(v=>v.text.includes(quote));assert(e);output=`## Does scale replace form?\n\n**Reading says**: scale does not abolish form. [${e.cite}]\n\n**Analysis**: this limits the inference.`;}
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:output}}]}));
 });await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);let ui;
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await sleep(30);const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock-only',model:'mock'});const p=await api('/api/projects',{name:'Citation jump'}),route='/api/projects/'+p.id;
  const uploaded=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reading [source].pdf'},body:originalPdf()});assert.equal(uploaded.status,201);const file=(await uploaded.json()).files[0];
  const importing=async last=>{const response=await fetch(base+route+'/parsed?source='+file.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:opening},{type:'text',page_idx:1,text:last}])});assert.equal(response.status,200);};
  await importing(quote);
  await api(route+'/process',{mode:'week'});let state;for(let i=0;i<250;i++){state=await api(route);if(state.status!=='running')break;await sleep(20);}assert.equal(state.status,'done',state.error);
  const markdown=await (await fetch(base+route+'/output?scope=week&name=Weekly_Deep_Dive.md')).text(),link=markdown.match(/\((\/api\/projects\/[^)]+\/reading-reference\?ref=([\w-]+))\)/);assert(link,markdown);const ref=link[2];
  const before=calls;

  // 1. The locate API names the reading, its page and the paragraph of the bilingual reader.
  const located=await api(route+'/reading-reference-locate?ref='+ref);
  assert.equal(located.status,'found');assert.equal(located.sourceId,file.id);assert.equal(located.pageIndex,1);assert.equal(located.excerpt,quote);
  const reader=await api(route+'/reference-reader?source='+file.id),para=reader.paragraphs.find(x=>x.english.includes(quote));assert(para);
  assert.equal(located.paragraph.key,para.key,'the paragraph is the one the reading page shows');assert.equal(located.paragraph.chinese,'');assert.equal(located.paragraph.status,'pending');
  const unknown=await api(route+'/reading-reference-locate?ref=r-aaaaaaaaaaaa');assert.equal(unknown.status,'invalid');

  // 2. Old links (exported Markdown, copied URLs) open the app instead of a separate page.
  const old=await fetch(base+link[1],{redirect:'manual'});assert.equal(old.status,302);
  assert.equal(old.headers.get('location'),'/#/w/'+encodeURIComponent(p.id)+'/read/cite/'+ref);
  assert.notEqual((await fetch(base+'/reading-reference.js')).status,200,'the separate citation page is gone');

  let browser=true;try{await browserExecutable();}catch{browser=false;t.diagnostic('Native browser unavailable; HTTP checks completed.');}
  if(browser){
   ui=await launchRenderer(base,{});await openApp(ui,'/w/'+encodeURIComponent(p.id)+'/deepdive/week');
   const sel='main a[href*="/read/cite/"]';
   const href=await waitFor(ui,`document.querySelector(${JSON.stringify(sel)})?.getAttribute('href')`,{label:'in-app citation link'});
   assert.equal(href,'#/w/'+encodeURIComponent(p.id)+'/read/cite/'+ref);
   assert.equal(await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).target`),'','the citation no longer opens a new tab');

   // 3. Hover card (keyboard focus opens it too): the excerpt, the translation state and a way in.
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).focus();true`);
   await waitFor(ui,`[...document.querySelectorAll('[role=tooltip]')].some(e=>e.innerText.includes(${JSON.stringify(quote)})&&e.innerText.includes('尚未翻译')&&e.innerText.includes('到阅读页查看'))`,{label:'hover card'});
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).blur();true`);
   await waitFor(ui,`![...document.querySelectorAll('[role=tooltip]')].some(e=>e.getClientRects().length)`,{label:'hover card closes'});
   // It can be turned off, and stays off.
   await ui.evaluate(`(()=>{if(![...document.querySelectorAll('label.menu-switch')].some(e=>e.getClientRects().length))document.querySelector('main button[title="更多"][aria-haspopup]').click();return true;})()`);
   await fill(ui,'引文预览',false);
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).focus();true`);await sleep(900);
   assert(!(await ui.evaluate(`[...document.querySelectorAll('[role=tooltip]')].some(e=>e.getClientRects().length)`)),'hover card is off');
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).blur();true`);
   await ui.evaluate(`(()=>{if(![...document.querySelectorAll('label.menu-switch')].some(e=>e.getClientRects().length))document.querySelector('main button[title="更多"][aria-haspopup]').click();return true;})()`);
   await fill(ui,'引文预览',true);

   // 4. Click: the reading page opens at the cited paragraph, highlighted, with a way back.
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).click();true`);
   await waitFor(ui,`location.hash.startsWith(${JSON.stringify('#/w/'+encodeURIComponent(p.id)+'/read/ref/'+encodeURIComponent(file.id)+'/p/2')})`,{label:'reading page of the cited reading, page 2'});
   await waitFor(ui,`[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes(${JSON.stringify(quote)}))`,{label:'cited paragraph highlighted'});
   assert(!(await ui.evaluate(`[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes(${JSON.stringify(opening)}))`)),'only the cited paragraph is highlighted');
   assert(await has(ui,'button,a','← 回到 Deep Dive'));
   await click(ui,'← 回到 Deep Dive');
   await waitFor(ui,`location.hash===${JSON.stringify('#/w/'+encodeURIComponent(p.id)+'/deepdive/week')}`,{label:'back in the Deep Dive'});
   await waitFor(ui,`!!document.querySelector(${JSON.stringify(sel)})`,{label:'Deep Dive shown again'});

   // 5. Browser back from the reading page returns to the Deep Dive too (the cite address is not kept in history).
   await ui.evaluate(`document.querySelector(${JSON.stringify(sel)}).click();true`);
   await waitFor(ui,`location.hash.includes('/read/ref/')`,{label:'reading page again'});
   await ui.evaluate('history.back();true');
   await waitFor(ui,`location.hash===${JSON.stringify('#/w/'+encodeURIComponent(p.id)+'/deepdive/week')}`,{label:'history back to the Deep Dive'});
  }
  assert.equal(calls,before,'following citations never calls AI');

  // 6. After a new parse the old citation cannot be pinned down: the reading opens with a note.
  await importing(quote+' A restored qualification.');
  const stale=await api(route+'/reading-reference-locate?ref='+ref);assert.equal(stale.status,'stale');assert.equal(stale.sourceId,file.id);assert.equal(stale.paragraph,null);
  if(browser){
   // A fresh page load at the citation address (openApp would only change the hash here).
   await ui.evaluate(`history.replaceState(null,'',${JSON.stringify('/#/w/'+encodeURIComponent(p.id)+'/read/cite/'+ref)});true`);await reload(ui);
   await waitFor(ui,`location.hash.includes('/read/ref/'+${JSON.stringify(encodeURIComponent(file.id))})`,{label:'stale citation still opens the reading'});
   await waitText(ui,'重新解析');
  }
 }finally{await ui?.close();child.kill();await new Promise(r=>child.once('exit',r));await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
