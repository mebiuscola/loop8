import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor,go,waitText} from './helpers/app.mjs';
import {listenSafe} from '../lib/ports.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),quote='Distance is an analytical scale, not an excuse to ignore form.';
function originalPdf(){const content='BT /F1 12 Tf 50 700 Td ('+quote+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}
test('weekly Deep Dive citations resolve to the original Reading text, open the reading page in the actual browser and reject stale references',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-reading-ui-'));let calls=0;
 const mock=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const b=JSON.parse(raw),system=b.messages[0].content,input=JSON.parse(b.messages[1].content);calls++;let output='Original course navigation notes';
  if(system.includes('Deep Dive issue plan'))output=JSON.stringify({centralQuestion:'Does scale replace form?',issues:[{question:'Does scale replace form?',searchQueries:['analytical scale form']}]});
  else if(system.includes('Weekly synthesis')){const e=input.readingEvidence.find(v=>v.text.includes(quote));assert(e);output=`## Does scale replace form?\n\n**Reading says**: scale does not abolish form. [${e.cite}]\n\n> ${quote} [${e.cite}]\n\n**Analysis**: this limits the inference.`;}
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:output}}]}));
 });await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);let ui;
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await sleep(30);const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock-only',model:'mock'});const p=await api('/api/projects',{name:'Reading sources'}),route='/api/projects/'+p.id,bytes=originalPdf();
  const uploaded=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reading [source].pdf'},body:bytes});assert.equal(uploaded.status,201);const file=(await uploaded.json()).files[0];
  const importing=async text=>{const response=await fetch(base+route+'/parsed?source='+file.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text},{type:'page_number',page_idx:0,text:'17'}])});assert.equal(response.status,200);};await importing(quote);
  await api(route+'/process',{mode:'week'});let state;for(let i=0;i<250;i++){state=await api(route);if(state.status!=='running')break;await sleep(20);}assert.equal(state.status,'done',state.error);assert.equal(state.weekly.analysis.schema,'classroom.deep-dive.v2');
  const markdown=await (await fetch(base+route+'/output?scope=week&name=Weekly_Deep_Dive.md')).text(),link=markdown.match(/\((\/api\/projects\/[^)]+\/reading-reference\?ref=[\w-]+)\)/)?.[1];assert(link,markdown);assert(!markdown.includes('eyJ2Ijox'));assert(link.length<150,'exported Markdown contains a short reference URL');const encoded=new URL(base+link).searchParams.get('ref'),reference=route+'/reading-reference-data?ref='+encoded,data=await api(reference);assert.equal(data.source,'Reading [source].pdf');assert.equal(data.excerpt,quote);assert.equal(data.pageIndex,0);assert.equal(data.printedPage,'17');assert.equal(data.file,undefined);
  // The separate citation page and its PDF address are gone (card 024): the old address opens the app's reading page.
  const old=await fetch(base+link,{redirect:'manual'});assert.equal(old.status,302);assert.equal(old.headers.get('location'),'/#/w/'+encodeURIComponent(p.id)+'/read/cite/'+encoded);
  assert.equal((await fetch(base+route+'/reading-pdf?ref='+encoded)).status,404);
  let browser=true;try{await browserExecutable();}catch{browser=false;t.diagnostic('Native browser unavailable; HTTP reference tests completed.');}
  if(browser){ui=await launchRenderer(base,{});await openApp(ui,'/w/'+encodeURIComponent(p.id)+'/deepdive/week');const href=await waitFor(ui,"document.querySelector('main a[href*=\"/read/cite/\"]')?.getAttribute('href')",{label:'citation link in the weekly Deep Dive'});assert.equal(href,'#/w/'+encodeURIComponent(p.id)+'/read/cite/'+encoded,'Markdown citation is a safe in-app link');const before=calls;
   await ui.evaluate("document.querySelector('main a[href*=\"/read/cite/\"]').click();true");await waitFor(ui,"[...document.querySelectorAll('.para.cited')].some(e=>e.innerText.includes("+JSON.stringify(quote)+"))",{label:'cited paragraph in the reading page'});assert.equal(calls,before,'opening source references never calls AI');
   if(process.env.CLASSROOM_READING_EVIDENCE){await mkdir(process.env.CLASSROOM_READING_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.CLASSROOM_READING_EVIDENCE,'Reading-original.png'),await ui.screenshot(1500,1000));}
  }
  await importing(quote+' A restored qualification.');assert.equal((await fetch(base+reference)).status,400,'old quote cannot silently bind to a changed parse');
  if(browser){
   // The highlight is for that visit only: leaving and coming back keeps the reader's own place.
   await go(ui,'#/w/'+encodeURIComponent(p.id)+'/overview');await waitFor(ui,"!location.hash.includes('/read/')");
   await go(ui,'#/w/'+encodeURIComponent(p.id)+'/read/ref/'+encodeURIComponent(file.id)+'/p/1');await waitFor(ui,"!!document.querySelector('.para')",{label:'reading page again'});
   assert(!(await ui.evaluate("!!document.querySelector('.para.cited')")),'an old citation is not highlighted again');
   // Opening the citation again in the same session sees the new parse at once (no cached location).
   await go(ui,'#/w/'+encodeURIComponent(p.id)+'/read/cite/'+encoded);await waitText(ui,'重新解析');
   assert(!(await ui.evaluate("location.hash.includes('/cite/')")),'the citation address is replaced by the reading page');
  }
 }finally{await ui?.close();child.kill();await new Promise(r=>child.once('exit',r));await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
