// Claude subscription through the Claude Agent ACP adapter (docs/tasks/012-claude-subscription.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createAcpRuntime,createAcpPool,validateAcpProfile,prepareAcpLaunch,acpLimitError,isAcpProvider} from '../lib/acp-client.mjs';
import {resolveModel,modelIdentity,validateModelRouting,setAcpPaths,acpPathsForSettings} from '../lib/model-routing.mjs';
import {providerLimiter} from '../lib/provider-limits.mjs';

const fixture=new URL('./fixtures/mock-claude-acp.mjs',import.meta.url).pathname.replace(/^\/(.:)/,'$1');
async function program(){
 const dir=await mkdtemp(path.join(os.tmpdir(),'classroom-claude-acp-')),exe=path.join(dir,'claude-agent-acp.exe');
 await writeFile(exe,'fixture');await writeFile(path.join(dir,'claude.exe'),'fixture');
 return {dir,exe};
}
const runtimeFor=(extra={},env={})=>createAcpRuntime({validate:()=>{},launch:(exe,args,options)=>spawn(process.execPath,[fixture],{...options,env:{...options.env,...env}}),...extra});
const settingsFor=exe=>({provider:'claude-acp',acpEntry:'claude',acpExecutable:exe,model:'sonnet',acpThinking:'medium',contextChars:50000});

test('Claude connections accept only claude-agent-acp.exe and keep their own model identity',()=>{
 const profile={id:'claude-sonnet',name:'Claude · Sonnet',provider:'claude-acp',model:'sonnet',acpEntry:'claude',acpExecutable:'C:\\Claude\\claude-agent-acp.exe'};
 assert.doesNotThrow(()=>validateAcpProfile(profile));
 assert.throws(()=>validateAcpProfile({...profile,acpExecutable:'C:\\Claude\\claude.exe'}),/claude-agent-acp\.exe/);
 assert.throws(()=>validateAcpProfile({...profile,acpExecutable:'claude-agent-acp.exe'}),/绝对路径/);
 assert.throws(()=>validateAcpProfile({...profile,acpEntry:'cli'}),/Claude/);
 assert.throws(()=>validateAcpProfile({...profile,provider:'antigravity-acp'}),/Claude/);
 assert.throws(()=>validateAcpProfile({provider:'antigravity-acp',acpEntry:'cli',acpExecutable:'C:\\Claude\\claude-agent-acp.exe'}),/agy/);
 assert.equal(isAcpProvider('claude-acp'),true);assert.equal(isAcpProvider('chatgpt-plan'),false);
 const s={apiKey:'secret',baseUrl:'http://default',model:'api',modelRoutingVersion:2,modelProfiles:[profile],modelRoutes:{qa:'claude-sonnet'},modelThinking:{qa:'high'}};
 validateModelRouting(s);
 const actual=resolveModel(s,'qa');
 assert.equal(actual.provider,'claude-acp');assert.equal(actual.apiKey,undefined);assert.equal(actual.acpThinking,'high');assert.equal(actual.reasoningEffort,undefined);
 assert.notEqual(modelIdentity(actual),modelIdentity({...actual,acpThinking:'low'}));
 assert.notEqual(modelIdentity(actual),modelIdentity({...actual,provider:'antigravity-acp'}));
 // The program path is saved once for every Claude model, beside Antigravity's.
 setAcpPaths(s,{claude:'D:\\Tools\\claude-agent-acp.exe'});
 assert.equal(s.modelProfiles[0].acpExecutable,'D:\\Tools\\claude-agent-acp.exe');
 assert.equal(acpPathsForSettings(s).claude,'D:\\Tools\\claude-agent-acp.exe');
 assert.throws(()=>setAcpPaths(s,{claude:'D:\\Tools\\agy.exe'}),/claude-agent-acp/);
});

test('Claude launch needs claude.exe beside the adapter and drops settings that would bill an API key instead of the subscription',async()=>{
 const {dir,exe}=await program();try{
  await rm(path.join(dir,'claude.exe'));
  await assert.rejects(prepareAcpLaunch(settingsFor(exe)),/claude\.exe/);
  await writeFile(path.join(dir,'claude.exe'),'fixture');
  const spec=await prepareAcpLaunch(settingsFor(exe),{KEEP:'yes',PATH:'p',ANTHROPIC_API_KEY:'sk-secret',ANTHROPIC_AUTH_TOKEN:'t',ANTHROPIC_BASE_URL:'http://gateway',CLAUDE_CODE_USE_BEDROCK:'1',CLAUDE_CODE_USE_VERTEX:'1'});
  assert.equal(spec.executable,exe);assert.deepEqual(spec.args,[]);
  assert.equal(spec.env.KEEP,'yes');assert.equal(spec.env.PATH,'p');
  for(const k of ['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX'])assert.equal(spec.env[k],undefined,k);
  await assert.rejects(prepareAcpLaunch(settingsFor(path.join(dir,'missing','claude-agent-acp.exe'))),/找不到 claude-agent-acp\.exe/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('Claude requests skip ACP sign-in, open sessions with web tools only, pick model and effort, and decline other tools',async()=>{
 const {dir,exe}=await program(),runtime=runtimeFor({},{ANTHROPIC_API_KEY:''});try{
  const settings=settingsFor(exe);
  const meta=await runtime.run(settings,{action:'inspect'});
  assert.deepEqual(meta.models.map(m=>m.modelId),['default','sonnet','haiku']);
  assert.deepEqual(meta.models.find(m=>m.modelId==='sonnet').thinkingLevels.map(l=>l.value),['low','medium','high']);
  const reply=JSON.parse(await runtime.run(settings,{system:'skill task',user:'question'}));
  assert.equal(reply.model,'sonnet');assert.equal(reply.effort,'medium');
  assert.deepEqual(reply.meta,{claudeCode:{options:{tools:['WebSearch','WebFetch']}}});
  assert(reply.text.includes('skill task'));
  const asked=[];
  const onPermission=async request=>{asked.push(request.toolCall.kind);return 'allow';};
  assert.equal(JSON.parse(await runtime.run(settings,{user:'ask-read',onPermission})).permission,'reject');
  assert.equal(JSON.parse(await runtime.run(settings,{user:'ask-execute',onPermission})).permission,'reject');
  assert.equal(JSON.parse(await runtime.run(settings,{user:'ask-search',onPermission})).permission,'allow');
  assert.deepEqual(asked,['search'],'only web search reaches the task\'s own permission choice');
 }finally{await runtime.disconnect();await rm(dir,{recursive:true,force:true});}
});

test('a used-up Claude subscription limit pauses Claude only; a signed-out account asks for the Claude sign-in',async()=>{
 const {dir,exe}=await program(),runtime=runtimeFor();try{
  const settings=settingsFor(exe);
  const limited=await runtime.run(settings,{user:'hit-limit'}).then(()=>null,e=>e);
  assert.equal(limited.category,'quota_exhausted');assert.match(limited.message,/Claude 订阅额度暂时用尽/);
  assert.equal(acpLimitError(Object.assign(Error("You've hit your weekly limit"),{}),'Claude').category,'quota_exhausted');
  await assert.rejects(runtime.run(settings,{user:'signed-out-now'}),/需要官方登录.*Claude 订阅/);
  const limits=providerLimiter();
  await assert.rejects(limits.run('claude-acp',async()=>{throw limited;}),/Claude/);
  await assert.rejects(limits.run('claude-acp',async()=>'not sent'),/Claude 订阅额度/);
  assert.equal(await limits.run('antigravity-acp',async()=>'still sent'),'still sent');
 }finally{await runtime.disconnect();await rm(dir,{recursive:true,force:true});}
 const {dir:out,exe:loggedOut}=await program(),signedOut=runtimeFor({},{MOCK_CLAUDE_LOGGED_OUT:'1'});try{
  await assert.rejects(signedOut.run(settingsFor(loggedOut),{user:'question'}),/需要官方登录.*Claude 订阅/);
 }finally{await signedOut.disconnect();await rm(out,{recursive:true,force:true});}
});

test('Claude sign-in runs Claude Code\'s own login command and reports whether it finished',async()=>{
 const {dir,exe}=await program();try{
  const calls=[];
  const ok=runtimeFor({openLogin:async spec=>{calls.push(spec);return 0;}});
  const result=await ok.run(settingsFor(exe),{action:'login'});
  assert.equal(result.authenticated,true);assert.equal(calls.length,1);assert.equal(calls[0].executable,exe);assert.equal(calls[0].env.ANTHROPIC_API_KEY,undefined);
  const failed=runtimeFor({openLogin:async()=>1});
  await assert.rejects(failed.run(settingsFor(exe),{action:'login'}),/需要官方登录：Claude 登录没有完成/);
  assert.equal(failed.busy,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('Antigravity and Claude keep separate pool slots, so a task using both does not restart one program for the other',async()=>{
 const made=[],primary={name:'primary',disconnect:async()=>{}},pool=createAcpPool(2,{primary,create:()=>{const r={name:'r'+made.length,disconnect:async()=>{r.closed=true;}};made.push(r);return r;}});
 assert.equal(await pool.acquire(r=>r),primary);
 const claude=await pool.acquire(r=>r,undefined,'claude');
 assert.notEqual(claude,primary);
 assert.equal(await pool.acquire(r=>r,undefined,'claude'),claude,'the Claude slot keeps its own program');
 assert.equal(await pool.acquire(r=>r),primary,'the Antigravity slot is untouched');
 await pool.close();assert.equal(claude.closed,true);
});
