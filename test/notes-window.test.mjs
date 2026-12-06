// 我的笔记 editor as a floating window (docs/tasks/015-my-notes.md, 浮动小窗): no backdrop, so the page
// stays selectable while writing; dragged place kept after a reload; unsaved words kept as a draft;
// picking another passage with unsaved words asks 保存并切换 / 放弃 / 取消; Escape only from inside;
// a bottom sheet on a narrow window.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable,launchRenderer} from '../lib/browser-render.mjs';
import {openApp,reload,waitFor,waitText,click,fill,has} from './helpers/app.mjs';

const quote='Distance is an analytical scale, not an excuse to ignore form.';
function pdf(){const content='BT /F1 12 Tf 50 700 Td ('+quote+') Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];let text='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(text);}

const select=(ui,words)=>waitFor(ui,`(()=>{
 const el=[...document.querySelectorAll('main p[lang=en]')].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(words)}));
 if(!el)return false;
 const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let at=0,node,start=null,end=null;const from=el.textContent.indexOf(${JSON.stringify(words)}),to=from+${words.length};
 while((node=walker.nextNode())){const len=node.textContent.length;if(!start&&from<at+len)start=[node,from-at];if(!end&&to<=at+len){end=[node,to-at];break;}at+=len;}
 const r=document.createRange();r.setStart(...start);r.setEnd(...end);const s=getSelection();s.removeAllRanges();s.addRange(r);
 el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));return true;
})()`,{label:'select '+words});
const WIN="document.querySelector('[role=dialog][aria-modal=false]')";
const box=ui=>ui.evaluate(`(()=>{const r=${WIN}.getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),bottom:Math.round(r.bottom),vw:innerWidth,vh:innerHeight};})()`);
const area=ui=>ui.evaluate(`${WIN}?.querySelector('textarea')?.value??null`);

test('my notes: the editor floats without a backdrop, keeps its place and drafts, and asks before switching away from unsaved words',async t=>{
 try{await browserExecutable();}catch{return t.skip('Requires Edge / Chrome');}
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-notes-window-')),id='Week_Window',folder=path.join(dir,'classes',id);
 const week={id,name:'Window week',created:new Date().toISOString(),schemaVersion:2,sourceLayoutVersion:1,outputStorageVersion:1,status:'done',materialRevision:1,revision:1,bbText:'',sessions:[],files:[],chat:[],tasks:{}};
 await mkdir(folder,{recursive:true});await writeFile(path.join(folder,'project.json'),JSON.stringify(week));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:dir,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
 let log='',ui;child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<200&&!log.includes('http://');i++)await sleep(30);
  const base=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];assert(base,log);
  const route='/api/projects/'+id;
  const up=await fetch(base+route+'/upload',{method:'POST',headers:{'x-file-role':'reading','x-file-name':'Moretti.pdf'},body:pdf()});assert.equal(up.status,201);
  const ref=(await up.json()).files.find(f=>f.role==='reading');
  assert.equal((await fetch(base+route+'/parsed?source='+ref.id,{method:'POST',headers:{'x-parse-format':'json'},body:JSON.stringify([{type:'text',page_idx:0,text:quote}])})).status,200);
  const page='/w/'+id+'/read/ref/'+encodeURIComponent(ref.id)+'/p/1';
  ui=await launchRenderer(base,{});
  await openApp(ui,page);
  await ui.evaluate("localStorage.removeItem('classroom.next.noteWindow');localStorage.removeItem('classroom.next.noteDrafts');true");
  await reload(ui);

  // 1. Open a note on the paragraph: a floating window, no modal dialog and no backdrop.
  await click(ui,'＋笔记');
  await waitFor(ui,WIN,{label:'floating note window'});
  assert.equal(await ui.evaluate("document.querySelectorAll('dialog[open]').length"),0,'no modal dialog');
  // The paragraph behind is not covered: the element at its centre is the paragraph itself.
  assert(await ui.evaluate(`(()=>{const p=[...document.querySelectorAll('main p[lang=en]')].find(e=>e.textContent.includes('analytical'));const r=p.getBoundingClientRect();const at=document.elementFromPoint(r.left+10,r.top+r.height/2);return p.contains(at);})()`),'the text behind stays reachable');
  await fill(ui,'笔记内容','第一段想法');
  await waitText(ui,'未保存',"[role=dialog]");
  // Text behind can still be selected while writing; the selection toolbar appears.
  await select(ui,'ignore form');
  await waitFor(ui,`!!(${WIN})&&[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='划线'&&b.getClientRects().length)`,{label:'selection toolbar while the note is open'});
  await ui.evaluate('getSelection().removeAllRanges();true');

  // 2. Drag by the title bar; the place survives a reload, and the unsaved words come back as a draft.
  const before=await box(ui);
  await ui.evaluate(`(()=>{const h=${WIN}.querySelector('header'),r=h.getBoundingClientRect(),x=r.left+40,y=r.top+10,o={bubbles:true,pointerId:1,button:0,isPrimary:true};
   h.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:x,clientY:y}));
   h.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:x-300,clientY:y+120}));
   h.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:x-300,clientY:y+120}));return true;})()`);
  const moved=await box(ui);
  assert.equal(moved.x,before.x-300,'moved left');assert.equal(moved.y,before.y+120,'moved down');
  await ui.screenshot(1440,960);
  await reload(ui);
  assert(!await ui.evaluate(WIN),'the window does not reopen by itself');
  await click(ui,'＋笔记');
  await waitFor(ui,WIN);
  assert.deepEqual(await box(ui),moved,'same place after a reload');
  assert.equal(await area(ui),'第一段想法','the draft came back');
  await waitText(ui,'已恢复上次没保存的内容',"[role=dialog]");

  // 3. Picking another passage with unsaved words asks first. 取消 keeps the words.
  await select(ui,'analytical scale');
  await click(ui,'批注');
  await waitText(ui,'这条笔记还没保存',"[role=dialog]");
  await click(ui,'取消',"[role=dialog] button");
  assert(!await has(ui,'[role=dialog] p','这条笔记还没保存。要先保存，再去写新选的那处吗？'));
  assert.equal(await area(ui),'第一段想法');
  // 保存并切换 saves the paragraph note and opens the new passage.
  await select(ui,'analytical scale');
  await click(ui,'批注');
  await click(ui,'保存并切换');
  await waitFor(ui,`${WIN}?.querySelector('blockquote')?.textContent==='analytical scale'`,{label:'switched to the new passage'});
  await waitText(ui,'第一段想法','main');
  assert.equal(await area(ui),'');
  // 放弃 drops unsaved words and goes on.
  await fill(ui,'笔记内容','不要了');
  await select(ui,'ignore form');
  await click(ui,'批注');
  await click(ui,'放弃');
  await waitFor(ui,`${WIN}?.querySelector('blockquote')?.textContent==='ignore form'`,{label:'switched after dropping'});
  assert.equal(await ui.evaluate("Object.keys(JSON.parse(localStorage.getItem('classroom.next.noteDrafts')||'{}')).length"),0,'no drafts left');
  // An empty note switches without asking.
  await select(ui,'analytical scale');
  await click(ui,'批注');
  await waitFor(ui,`${WIN}?.querySelector('blockquote')?.textContent==='analytical scale'`,{label:'empty note switches at once'});

  // 4. Escape on the page leaves the window open; Escape inside closes it.
  await ui.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");
  await sleep(100);
  assert(await ui.evaluate(WIN),'Escape outside the window does nothing to it');
  await ui.evaluate(`${WIN}.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  await waitFor(ui,`!(${WIN})`,{label:'Escape inside closes'});

  // 5. Folding to the title bar.
  await click(ui,'＋笔记');
  await waitFor(ui,WIN);
  await ui.evaluate(`${WIN}.querySelector('[aria-label=收起笔记窗口]').click();true`);
  await waitFor(ui,`!${WIN}.querySelector('textarea')`,{label:'folded'});
  assert((await box(ui)).h<60,'only the title bar');
  await ui.evaluate(`${WIN}.querySelector('[aria-label=展开笔记窗口]').click();true`);
  await waitFor(ui,`!!${WIN}.querySelector('textarea')`,{label:'unfolded'});

  // 6. Review fixes. Folded with unsaved words, picking another passage unfolds to ask.
  await fill(ui,'笔记内容','折起来的字');
  await ui.evaluate(`${WIN}.querySelector('[aria-label=收起笔记窗口]').click();true`);
  await waitFor(ui,`!${WIN}.querySelector('textarea')`,{label:'folded again'});
  await select(ui,'ignore form');
  await click(ui,'批注');
  await waitText(ui,'这条笔记还没保存',"[role=dialog]");
  await click(ui,'放弃');
  await waitFor(ui,`${WIN}?.querySelector('blockquote')?.textContent==='ignore form'`,{label:'switched after unfolding'});
  // Closing a new note with words asks first, since its place cannot be picked again exactly.
  await fill(ui,'笔记内容','别丢');
  await ui.evaluate(`${WIN}.querySelector('[aria-label=关闭笔记窗口]').click();true`);
  await waitText(ui,'关掉后就找不回来了',"[role=dialog]");
  await click(ui,'保存',"[role=dialog] button");
  await waitFor(ui,`!(${WIN})`,{label:'saved and closed'});
  await waitText(ui,'别丢','main');
  // A draft older than the saved note is not shown over it.
  const saved=await ui.evaluate(`(async()=>{const r=await fetch('/api/projects/${id}/notes');return (await r.json()).notes.find(n=>n.text==='别丢');})()`);
  await ui.evaluate(`(()=>{const k=${JSON.stringify(id)}+'|note:'+${JSON.stringify(saved.id)};localStorage.setItem('classroom.next.noteDrafts',JSON.stringify({[k]:{text:'旧草稿',color:'yellow',at:Date.now(),base:'2000-01-01T00:00:00.000Z'}}));return true;})()`);
  await ui.evaluate(`[...document.querySelectorAll('main .note-card')].find(c=>c.textContent.includes('别丢')).querySelector('button.edit').click();true`);
  await waitFor(ui,WIN);
  assert.equal(await area(ui),'别丢','the saved text, not the stale draft');
  // Escape while an input method is composing leaves the window open.
  await ui.evaluate(`${WIN}.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true}));true`);
  await sleep(100);
  assert(await ui.evaluate(WIN),'Escape for the input method does not close');

  // 7. Narrow window: a sheet along the bottom.
  await ui.screenshot(600,900);
  await waitFor(ui,`(()=>{const r=${WIN}.getBoundingClientRect();return r.left===0&&Math.abs(r.bottom-innerHeight)<1&&Math.abs(r.width-innerWidth)<1;})()`,{label:'bottom sheet'});
  assert(await ui.evaluate("document.documentElement.scrollWidth<=innerWidth"),'no sideways overflow');
 }finally{
  await ui?.close();child.kill();
 }
});
