import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';

// Keep ACP's real pool and JSON-RPC client. Only the launched program and
// ChatGPT's account token/HTTP destination are replaced.
registerHooks({load(url,context,next){
 const loaded=next(url,context);
 if(url.endsWith('/lib/acp-client.mjs')){
  const fixture=fileURLToPath(new URL('./scheduling-acp.mjs',import.meta.url));
  return {...loaded,source:loaded.source.toString()
   .replace('launch=spawn,validate=validateAcpProfile',
    `launch=(_exe,_args,options)=>spawn(process.execPath,[${JSON.stringify(fixture)}],options),validate=()=>{}`)};
 }
 if(url.endsWith('/lib/chatgpt-plan.mjs')){
  return {...loaded,source:loaded.source.toString()
   .replace('const access=()=>write','const access=()=>Promise.resolve("fixture-token"); const realAccess=()=>write')
   .replace('connected:!!record?.accessToken&&(record.expiresAt>Date.now()||!!record.refreshToken)','connected:true')};
 }
 if(url.endsWith('/lib/browser-render.mjs')){
  return {...loaded,source:loaded.source.toString().replace('export async function launchRenderer(', `export async function launchRenderer(){
   return {
    open:async()=>({pages:2}),close:async()=>{},
    page:async index=>({image:'data:image/png;base64,AA==',nativeText:'Fixture PDF page '+(index+1),warnings:[]})
   };
  }
  async function unusedRenderer(`)};
 }
 return loaded;
}});
const fetchLocal=globalThis.fetch;
globalThis.fetch=(url,options)=>{
 const target=new URL(url);
 if(target.origin==='https://api.openai.com'){
  assert.equal(target.pathname,'/v1/responses');
  assert.equal(options.headers.Authorization,'Bearer fixture-token');
  return fetchLocal(process.env.SCHEDULING_FIXTURE_ORIGIN+'/chatgpt',options);
 }
 assert.equal(target.hostname,'127.0.0.1','A fixture attempted an external request');
 return fetchLocal(url,options);
};
