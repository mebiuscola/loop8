import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {classifyRequest,normalizeRemote,remoteRefusal,validateRemote,REMOTE_OFF} from '../lib/remote-access.mjs';

const NAME='desk.tail1234.ts.net',ME='me@example.com';
const ON={enabled:true,hosts:[NAME],logins:[ME]};

test('with remote access off, only this computer is answered, exactly as before',()=>{
 assert.deepEqual(classifyRequest({host:'127.0.0.1:4317'},REMOTE_OFF),{ok:true,remote:false});
 assert.equal(classifyRequest({host:'localhost:4317',origin:'http://localhost:4317'},REMOTE_OFF).ok,true);
 assert.equal(classifyRequest({host:'localhost:4317',origin:'http://example.com'},REMOTE_OFF).ok,false);
 assert.equal(classifyRequest({host:NAME,'tailscale-user-login':ME},REMOTE_OFF).ok,false,'a ts.net name is refused while the switch is off');
 assert.equal(classifyRequest({host:'example.com:4317'},ON).ok,false);
});

test('a phone through Tailscale Serve is accepted only under an allowed name and account',()=>{
 assert.deepEqual(classifyRequest({host:NAME,'tailscale-user-login':ME},ON),{ok:true,remote:true,login:ME,host:NAME});
 assert.equal(classifyRequest({host:NAME+':443','tailscale-user-login':'ME@Example.com',origin:'https://'+NAME},ON).remote,true,'case and :443 do not matter');
 assert.equal(classifyRequest({host:'other.tail1234.ts.net','tailscale-user-login':ME},ON).ok,false,'another machine name');
 const missing=classifyRequest({host:NAME},ON);assert.equal(missing.ok,false);assert.match(missing.error,/Tailscale/,'no account header: not through tailscale serve (e.g. funnel)');
 const stranger=classifyRequest({host:NAME,'tailscale-user-login':'someone@else.com'},ON);
 assert.equal(stranger.ok,false);assert.deepEqual(stranger.rejected,{host:NAME,login:'someone@else.com'},'remembered so the computer can allow it');
 assert.equal(classifyRequest({host:NAME,'tailscale-user-login':ME,origin:'http://'+NAME},ON).ok,false,'a remote page is https');
 assert.equal(classifyRequest({host:NAME,'tailscale-user-login':ME,origin:'https://evil.example'},ON).ok,false);
});

test('a forwarded request cannot pass as this computer by sending a local Host',()=>{
 for(const h of ['tailscale-user-login','tailscale-user-name']){
  const r=classifyRequest({host:'127.0.0.1:4317',[h]:'x'},ON);
  assert.equal(r.ok,false,h);
 }
});

test('remote requests cannot change settings, sign accounts in or out, read request logs, delete or clear',()=>{
 for(const [m,p] of [['POST','/api/settings/editor'],['POST','/api/settings'],['POST','/api/settings/model-test'],['POST','/api/settings/acp-logout'],['POST','/api/remote-access'],
  ['POST','/api/chatgpt/login'],['POST','/api/chatgpt/disconnect'],['GET','/api/acp/traces'],['GET','/api/acp/traces/abc'],['POST','/api/acp/traces-clear'],['POST','/api/acp/connect'],
  ['POST','/api/projects/Week_1/week-delete'],['GET','/api/projects/Week_1/week-delete-plan'],['POST','/api/projects/Week_1/material-delete'],['POST','/api/projects/Week_1/session-delete'],
  ['POST','/api/courses/c1/delete'],['POST','/api/concepts/x/delete'],['POST','/api/projects/Week_1/page-cache-clear'],['DELETE','/api/projects/Week_1'],
  ['POST','/api/concepts/abc/%64elete'],['POST','/api/concepts/abc/relations/r1/%64elete'],['POST','/api/concepts/abc/merge'],['GET','/api/projects/%E0%A4%A']])
  assert.notEqual(remoteRefusal(m,p),'',m+' '+p);
 for(const [m,p] of [['GET','/api/projects'],['GET','/api/settings/editor'],['GET','/api/remote-access'],['GET','/api/acp/jobs/j1'],['POST','/api/acp/jobs/j1/cancel'],['GET','/api/events'],['GET','/'],['GET','/next/app.js'],
  ['GET','/api/projects/Week_Nuclear_Criticism'],['GET','/api/projects/Week_cleared-deleted/reader'],['POST','/api/projects/Week_1/prep-answer']])
  assert.equal(remoteRefusal(m,p),'',m+' '+p);
});

test('saved values are tidied and checked; older settings without the key read as off',()=>{
 assert.deepEqual(normalizeRemote(undefined),{enabled:false,hosts:[],logins:[]});
 assert.deepEqual(normalizeRemote({enabled:true,hosts:[' https://Desk.Tail1234.ts.net/ ','desk.tail1234.ts.net:443'],logins:['Me@Example.com','me@example.com']}),ON);
 assert.throws(()=>validateRemote(normalizeRemote({enabled:true,hosts:['example.com'],logins:[ME]})),/Tailscale 地址/);
 assert.throws(()=>validateRemote(normalizeRemote({enabled:true,hosts:[],logins:[]})),/至少/);
 assert.doesNotThrow(()=>validateRemote(normalizeRemote({enabled:true,hosts:[NAME],logins:[]})),'no account yet: everyone is refused and the refused account is shown');
 assert.doesNotThrow(()=>validateRemote(normalizeRemote({enabled:false})));
});

function call(port,{method='GET',path:p='/api/projects',headers={},body}={}){
 return new Promise((resolve,reject)=>{
  const data=body===undefined?undefined:JSON.stringify(body);
  const req=http.request({host:'127.0.0.1',port,method,path:p,headers:{host:'127.0.0.1:'+port,...(data?{'content-type':'application/json'}:{}),...headers}},res=>{let t='';res.on('data',c=>t+=c);res.on('end',()=>{let j=null;try{j=JSON.parse(t);}catch{}resolve({status:res.statusCode,body:j});});});
  req.on('error',reject);if(data)req.write(data);req.end();
 });
}

test('the running app: switch on from this computer, then a phone can read but not change settings or delete',async()=>{
 const data=await mkdtemp(path.join(os.tmpdir(),'classroom-remote-'));
 await writeFile(path.join(data,'settings.json'),JSON.stringify({chunkChars:6500}));
 const start=()=>{const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,CLASSROOM_DATA:data,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);return {child,log:()=>log};};
 const ready=async app=>{for(let i=0;i<200&&!app.log().includes('http://');i++)await sleep(30);const port=Number(app.log().match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[1]);assert(port,app.log());return port;};
 let app=start();
 try{
  let port=await ready(app);
  const phone={host:NAME,'tailscale-user-login':ME};
  assert.equal((await call(port,{headers:phone})).status,403,'off by default');
  const off=await call(port,{path:'/api/remote-access'});
  assert.equal(off.status,200);assert.equal(off.body.enabled,false);assert.equal(off.body.remote,false);assert.equal(off.body.port,port);
  assert.equal((await call(port,{method:'POST',path:'/api/remote-access',body:{enabled:true,hosts:['example.com'],logins:[ME]}})).status,400);
  const on=await call(port,{method:'POST',path:'/api/remote-access',body:ON});
  assert.equal(on.status,200);assert.deepEqual([on.body.enabled,on.body.hosts,on.body.logins],[true,[NAME],[ME]]);
  const saved=JSON.parse(await readFile(path.join(data,'settings.json'),'utf8'));
  assert.equal(saved.chunkChars,6500,'other settings are kept');assert.deepEqual(saved.remoteAccess,ON);

  assert.equal((await call(port,{headers:phone})).status,200,'the phone can read');
  const status=await call(port,{path:'/api/remote-access',headers:phone});
  assert.equal(status.body.remote,true);assert.equal(status.body.login,ME);
  assert.equal((await call(port,{path:'/api/settings/editor',headers:phone})).status,200);
  const refused=await call(port,{method:'POST',path:'/api/settings/editor',headers:phone,body:{section:'advanced',chunkChars:3000}});
  assert.equal(refused.status,403);assert.equal(refused.body.remote,true);
  assert.equal((await call(port,{method:'POST',path:'/api/remote-access',headers:phone,body:{enabled:false,hosts:[],logins:[]}})).status,403);
  assert.equal((await call(port,{method:'POST',path:'/api/courses/x/delete',headers:phone,body:{confirm:true}})).status,403);

  assert.equal((await call(port,{headers:{host:'127.0.0.1:'+port,'x-forwarded-for':'10.0.0.1'}})).status,200,'an extension adding X-Forwarded-For does not lock this computer out');
  const stranger=await call(port,{headers:{host:NAME,'tailscale-user-login':'friend@example.com'}});
  assert.equal(stranger.status,403);
  const seen=await call(port,{path:'/api/remote-access'});
  assert.equal(seen.body.lastRejected.login,'friend@example.com','the computer shows who was refused');

  app.child.kill();await new Promise(r=>app.child.once('exit',r));
  app=start();port=await ready(app);
  assert.equal((await call(port,{headers:phone})).status,200,'still on after a restart');
  assert.equal((await call(port,{method:'POST',path:'/api/remote-access',body:{enabled:false,hosts:[NAME],logins:[ME]}})).status,200);
  assert.equal((await call(port,{headers:phone})).status,403,'off again at once');
 }finally{app.child.kill();await new Promise(r=>app.child.exitCode!==null?r():app.child.once('exit',r));await rm(data,{recursive:true,force:true});}
});
