import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {browserExecutable, launchRenderer} from '../lib/browser-render.mjs';
import {waitFor, waitText} from './helpers/app.mjs';

test('Yuki desk points at the week in progress, not an empty or unfiled week; class rows use icons', async t => {
 try { await browserExecutable(); } catch { return t.skip('Requires Edge / Chrome'); }
 const dir = await mkdtemp(path.join(os.tmpdir(), 'yuki-desk-'));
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
  await api('projects', {courseId, week:2, name:'Voice'});
  // Created last, so it would come first in the list if the desk simply took the newest week.
  await api('projects', {name:'Loose notes'});
  await api('projects/' + first.id + '/bb', {text:'Compare two poems.'});
  await api('projects/' + first.id + '/sessions', {title:'Close reading', type:'Seminar'});
  await api('projects/' + first.id + '/sessions', {title:'Sonnets'});

  ui = await launchRenderer(base, {});
  await ui.screenshot(1280, 800);
  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/',0);true`);
  await waitText(ui, 'Form', '.feature h2');
  assert.match(await ui.evaluate(`document.querySelector('.feature strong').textContent`), /最近一周.*Poetry/);
  // The course row follows the week that is under way (week 2 has not started yet).
  await waitFor(ui, `[...document.querySelectorAll('.book')].some(b=>b.textContent.includes('Poetry')&&b.textContent.includes('Form')&&b.textContent.includes('第 1 周'))`);

  await ui.evaluate(`setTimeout(()=>location.href='/yuki/#/w/${first.id}/overview',0);true`);
  await waitText(ui, 'Sonnets', '[aria-label="课中"]');
  const tiles = await ui.evaluate(`[...document.querySelectorAll('[aria-label="课中"] .kind-tile')].map(e=>({text:e.textContent.trim(),svg:!!e.querySelector('svg'),title:e.title}))`);
  assert(tiles.length >= 2);
  for (const tile of tiles) { assert.equal(tile.text, ''); assert(tile.svg); }
  assert(tiles.some(tile => tile.title === '研讨') && tiles.some(tile => tile.title === '讲座'));
 } finally {
  await ui?.close();
  server.kill();
  await rm(dir, {recursive:true, force:true});
 }
});
