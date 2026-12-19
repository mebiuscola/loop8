// Card 037: in the reading page of a reference, clicking or selecting a sentence of the original
// marks its translation (and the other way round). Worked out in the browser; no model is asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,waitFor} from './helpers/app.mjs';
import {listenSafe} from '../lib/ports.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const english='Benjamin wrote the essay in 1936. He argued that reproduction changes the aura of the work of art. The aura withers.';
const chinese='本雅明于1936年写下这篇文章。他认为复制改变了艺术作品的灵晕。灵晕会消逝。';

test('clicking or selecting a sentence in a reference marks the matching sentence on the other side',async t=>{
 let browser=true;try{await browserExecutable();}catch{browser=false;}
 if(!browser){t.skip('Native browser unavailable.');return;}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-sentences-'));let afterTranslation=0,calls=0;
 const mock=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const b=JSON.parse(raw),system=b.messages[0].content,input=JSON.parse(b.messages[1].content);calls++;
  let output;
  if(Array.isArray(input.items)&&system.includes('"translations"'))output=JSON.stringify({translations:input.items.map(i=>({id:i.id,chinese}))});
  else if(typeof input.english==='string')output=JSON.stringify({chinese});
  else output=JSON.stringify({terms:[]});
  res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:output}}]}));
 });await listenSafe(mock);
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);let ui;
 try{
  for(let i=0;i<100&&!log.includes('http://');i++)await sleep(30);const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const api=async(url,value)=>{const r=await fetch(base+url,value===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
  await api('/api/settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock-only',model:'mock'});
  const p=await api('/api/projects',{name:'Sentence pairs'}),route='/api/projects/'+p.id;
  const uploaded=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Reading.pdf'},body:Buffer.from('%PDF-1.4\n%%EOF')});assert.equal(uploaded.status,201);const file=(await uploaded.json()).files[0];
  const parsed=await fetch(base+route+'/parsed?source='+file.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:english}])});assert.equal(parsed.status,200);
  await api(route+'/process',{mode:'reference',sourceId:file.id});
  let reader;for(let i=0;i<300;i++){reader=await api(route+'/reference-reader?source='+file.id);if(reader.paragraphs?.[0]?.chinese)break;await sleep(30);}
  assert.equal(reader.paragraphs[0].chinese,chinese,'translated by the mock');
  afterTranslation=calls;

  ui=await launchRenderer(base,{});
  await openApp(ui,'/w/'+encodeURIComponent(p.id)+'/read/ref/'+encodeURIComponent(file.id)+'/p/1');
  await waitFor(ui,`[...document.querySelectorAll('.para .zh')].some(e=>e.textContent===${JSON.stringify(chinese)})`,{label:'translated paragraph shown'});
  // Puts the caret (or a selection) in the given words and lets go of the mouse there, as a click does.
  const press=(side,from,to=from)=>ui.evaluate(`(()=>{
   const el=document.querySelector('.para .${side}'),w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node=w.nextNode();while(node&&!node.data.trim())node=w.nextNode();
   const r=document.createRange();r.setStart(node,${JSON.stringify(from)});r.setEnd(node,${JSON.stringify(to)});
   const s=getSelection();s.removeAllRanges();s.addRange(r);
   el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));return true;})()`);
  const marked=`[...(CSS.highlights.get('sentence-pair')||[])].map(r=>r.toString()).sort().join('|')`;

  // 1. A click in the second Chinese sentence marks it and the second English sentence.
  await press('zh',chinese.indexOf('他认为')+2);
  assert.equal(await waitFor(ui,marked,{label:'pair marked'}),['He argued that reproduction changes the aura of the work of art.','他认为复制改变了艺术作品的灵晕。'].sort().join('|'));
  if(process.env.CLASSROOM_SENTENCE_EVIDENCE){await mkdir(process.env.CLASSROOM_SENTENCE_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.CLASSROOM_SENTENCE_EVIDENCE,'sentence-pair.png'),await ui.screenshot(1440,700));}
  // 2. Clicking the same sentence again takes the marks away.
  await press('zh',chinese.indexOf('他认为')+2);
  await waitFor(ui,`!CSS.highlights.has('sentence-pair')`,{label:'marks cleared'});
  // 3. Selecting words across two English sentences marks both translations.
  await press('en',english.indexOf('1936'),english.indexOf('argued'));
  assert.equal(await waitFor(ui,marked,{label:'selection marked'}),['Benjamin wrote the essay in 1936.','He argued that reproduction changes the aura of the work of art.','本雅明于1936年写下这篇文章。','他认为复制改变了艺术作品的灵晕。'].sort().join('|'));
  // The reader's own selection is left as it is (for copying or a note).
  assert.equal(await ui.evaluate(`getSelection().toString()`),english.slice(english.indexOf('1936'),english.indexOf('argued')));
  // 4. Escape clears the marks.
  await ui.evaluate(`document.querySelector('.para .en').dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',bubbles:true}));true`);
  await waitFor(ui,`!CSS.highlights.has('sentence-pair')`,{label:'escape clears'});
  assert.equal(calls,afterTranslation,'pairing sentences never calls a model');
 }finally{await ui?.close();child.kill();await new Promise(r=>child.once('exit',r));await new Promise(r=>mock.close(r));await rm(dir,{recursive:true,force:true});}
});
