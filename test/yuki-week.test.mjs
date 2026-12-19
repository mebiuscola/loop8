import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable, launchRenderer} from '../lib/browser-render.mjs';
import {waitFor, waitText, text, click, fill} from './helpers/app.mjs';

test('Yuki course index and week: switch weeks, save the brief, upload a source and add a class', async t => {
 try { await browserExecutable(); } catch { return t.skip('Requires Edge / Chrome'); }
 const dir = await mkdtemp(path.join(os.tmpdir(), 'yuki-week-'));
 const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url), windowsHide: true, stdio: ['ignore','pipe','pipe'],
  env: {...process.env, CLASSROOM_DATA:dir, PORT:'0'}
 });
 let log = '', ui;
 server.stdout.on('data', b => log += b);
 try {
  for (let i = 0; i < 300 && !log.includes('http://'); i++) await sleep(40);
  const base = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert(base);
  const api = async (url, body) => {
   const response = await fetch(base + '/api/' + url, body && {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)
   });
   assert(response.ok, url);
   return response.json();
  };
  const {id:courseId} = await api('courses', {name:'Poetry'});
  const first = await api('projects', {courseId, week:1, name:'Form'});
  const second = await api('projects', {courseId, week:2, name:'Voice'});
  ui = await launchRenderer(base, {});
  await ui.screenshot(1280, 800);
  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/w/${first.id}/overview',0);true`);
  const week = '.frame [role=region][aria-label="本周"]';
  await waitText(ui, 'Form', week + ' h1');
  await click(ui, 'Poetry', week + ' header a');
  const course = '[role=region][aria-label="课程 Poetry"]';
  await waitText(ui, 'Voice', course);
  const names = await text(ui, course);
  assert(names.indexOf('Voice') < names.indexOf('Form'));
  await click(ui, '已完成', course + ' button');
  await waitText(ui, '还没有已完成的周', course);
  await click(ui, '全部周', course + ' button');
  await click(ui, /Voice/, course + ' a');
  await waitText(ui, 'Voice', week + ' h1');
  await waitText(ui, '添加课件或参考文献', week + ' [aria-label="下一步"]');
  await click(ui, '填写', week + ' button');
  await fill(ui, 'textarea[aria-label="课程说明"]', 'Compare two poems.');
  await click(ui, '保存', week + ' button');
  await waitText(ui, '已保存。', week);
  await ui.evaluate(`(()=>{
   const dataTransfer = new DataTransfer();
   dataTransfer.items.add(new File(['Source text'], 'Poems.md', {type:'text/markdown'}));
   document.querySelector('${week}').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true}));
   return true;
  })()`);
  await click(ui, '上传');
  await waitText(ui, 'Poems.md', week);
  await click(ui, '⋯', week + ' button[aria-label="更多 · Poems.md"]');
  await waitText(ui, '原件', week + ' [role=menu]');
  await click(ui, '添加一节课', week + ' section[aria-label="课中"] button');
  await fill(ui, 'input[aria-label="名称（可留空）"]', 'Discussion');
  await click(ui, '添加', week + ' form button');
  await waitText(ui, 'Discussion', week + ' section[aria-label="课中"]');
  await waitFor(ui, `!!document.querySelector('${week} a[href$="/deepdive/week"]')`);
  const saved = await api('projects/' + second.id);
  assert.equal(saved.bbText, 'Compare two poems.');
  assert.equal(saved.files[0].name, 'Poems.md');
  assert.equal(saved.sessions[0].title, 'Discussion');
  assert.equal((await api('projects/' + first.id)).files.length, 0);
  await ui.screenshot(390,844);
  assert(await ui.evaluate(`(()=>{const w=document.querySelector('${week}');return w.scrollWidth<=w.clientWidth+1})()`));
 } finally {
  await ui?.close();
  server.kill();
  await rm(dir, {recursive:true, force:true});
 }
});
