// Exercise Yuki against an isolated local week. No generation, credentials or network providers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import pdfLib from '../vendor/pdf-lib.cjs';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {waitFor,waitText,click,reload,fill} from './helpers/app.mjs';

test('Yuki reading room keeps page, notes and type size while switching views',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(join(tmpdir(),'yuki-reader-'));
 const child=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('..',import.meta.url),windowsHide:true,stdio:['ignore','pipe','ignore'],
  env:{...process.env,CLASSROOM_DATA:dir,CLASSROOM_TEST_COPY:'1',PORT:'0'}
 });
 let ui,base;
 child.stdout.on('data',chunk=>{base??=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];});
 try{
  for(let i=0;i<200&&!base;i++)await sleep(30);
  assert.ok(base);
  async function post(url,value,headers={'content-type':'application/json'}){
   const res=await fetch(base+url,{method:'POST',headers,body:Buffer.isBuffer(value)?value:JSON.stringify(value)});
   assert.ok(res.ok,url+' '+res.status);
   return res.json();
  }
  const {id}=await post('/api/projects',{name:'Practice week'});
  const route='/api/projects/'+id;
  const pdf=await pdfLib.PDFDocument.create();
  const lines=['The library opens at sunrise.','The river runs behind the library.'];
  for(const line of lines)pdf.addPage([450,580]).drawText(line,{x:32,y:510,size:15});
  const {files:[file]}=await post(route+'/upload',Buffer.from(await pdf.save()),{'x-file-role':'reading','x-file-name':'Library.pdf'});
  await post(route+'/parsed?source='+file.id,lines.map((text,page_idx)=>({type:'text',page_idx,text})),{'x-parse-format':'json'});
  const {paragraphs}=await (await fetch(base+route+'/reference-reader?source='+file.id)).json();
  await post(route+'/notes',{anchor:{type:'reading',sourceId:file.id,key:paragraphs[1].key,pageIndex:1,side:'original'},text:'对照第一页。'});
  // 在临时测试目录放两段合成译文，验证并排阅读与原版句子对照共存。
  const saved=join(dir,'classes',id,'Parsed',file.id);
  await mkdir(saved,{recursive:true});
  const entries=Object.fromEntries(paragraphs.map((p,i)=>[p.key,{status:'complete',chinese:['图书馆在日出时开放。','图书馆后面有一条河。'][i]}]));
  await writeFile(join(saved,'reference-translation.json'),JSON.stringify({entries}));
  ui=await launchRenderer(base,{});
  await ui.screenshot(1290,760);
  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/w/${id}/read/ref/${file.id}/p/2',0);true`);
  await waitFor(ui,"document.querySelector('.frame [aria-label=阅读室]')!==null",{label:'Yuki reader'});
  await waitText(ui,lines[1],'main');
  await waitText(ui,'对照第一页。','main');
  const size="parseFloat(getComputedStyle(document.querySelector('main [lang=en][data-note-anchor]')).fontSize)";
  const start=await ui.evaluate(size);
  await click(ui,'Aa','main button');
  await waitFor(ui,"document.querySelector('main [aria-label=增大字号]').getClientRects().length>0");
  await ui.evaluate("document.querySelector('main [aria-label=增大字号]').click();true");
  await ui.evaluate("document.querySelector('main [aria-label=关闭阅读偏好]').click();true");
  await waitFor(ui,size+'>'+start);
  const press=label=>waitFor(ui,`(()=>{const b=document.querySelector('main button[aria-label="'+${JSON.stringify(label)}+'"]');if(!b||b.disabled)return false;b.click();return true})()`,{label});
  await press('阅读偏好');
  await click(ui,'米纸');
  await click(ui,'舒展');
  await click(ui,'无衬线');
  await click(ui,'并排');
  await press('关闭阅读偏好');
  await ui.evaluate(`(()=>{
   const el=document.querySelector('.para .zh'),w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
   let node=w.nextNode();while(node&&!node.data.trim())node=w.nextNode();
   getSelection().collapse(node,1);
   el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}));
   return true;
  })()`);
  await waitFor(ui,"CSS.highlights.get('sentence-pair')?.size===2",{label:'原文与译文同步标记'});
  const paper="getComputedStyle(document.querySelector('main .paper')).backgroundColor";
  const warm=await ui.evaluate(paper);
  assert.notEqual(warm,'rgb(255, 255, 255)');
  await press('在材料内查找');
  await fill(ui,'查找材料文字','library');
  await waitFor(ui,"document.querySelector('main [aria-label=匹配位置]').textContent.trim()==='1 / 2'");
  await press('下一个匹配');
  await waitFor(ui,"document.querySelector('main [aria-label=匹配位置]').textContent.trim()==='2 / 2' && CSS.highlights.has('yuki-found')");
  await press('关闭材料查找');
  await waitFor(ui,"!CSS.highlights.has('yuki-found')");
  await click(ui,'原页');
  await waitFor(ui,"!!document.querySelector('main canvas[aria-label]')");
  await click(ui,'译文');
  await waitFor(ui,"!document.querySelector('main [data-note-anchor]')");
  await click(ui,'专注阅读');
  await waitFor(ui,"!!document.querySelector('main [data-note-anchor]')&&!document.querySelector('main canvas')");
  await waitText(ui,'对照第一页。','main');
  await click(ui,'退出专注');
  await waitFor(ui,"!!document.querySelector('main canvas[aria-label]')");
  await click(ui,'译文');
  await reload(ui);
  await waitFor(ui,size+'>'+start);
  await waitFor(ui,"document.querySelector('main [aria-label=页码]').value==='2'");
  assert.equal(await ui.evaluate(paper),warm);
  await press('阅读偏好');
  for(const option of ['舒展','无衬线','米纸','并排']){
   assert.ok(await ui.evaluate(`[...document.querySelectorAll('main button[aria-pressed=true]')].some(b=>b.textContent.trim()==='${option}')`));
  }
  await press('关闭阅读偏好');
  await click(ui,'我的笔记','.topbar button');
  await fill(ui,'检索本周笔记','不存在的笔记');
  await waitText(ui,'没有匹配的笔记','.ask-slot');
  await fill(ui,'检索本周笔记','对照');
  await click(ui,/对照第一页/,'.ask-slot .open');
  await waitFor(ui,"!!document.querySelector('main .para.cited')");
  await click(ui,'我的笔记','.topbar button');
  await ui.screenshot(390,790);
  await waitFor(ui,"[...document.querySelectorAll('main [aria-label=阅读室],main .scroller')].every(e=>e.scrollWidth<=e.clientWidth+1)");
 }finally{
  await ui?.close();
  if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  await rm(dir,{recursive:true,force:true});
 }
});
