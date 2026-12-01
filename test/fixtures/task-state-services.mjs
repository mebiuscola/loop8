import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {stat} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {zipFixture} from '../helpers/zip-fixture.mjs';

// Use the real request and parsing code with in-process transports. The MinerU
// upload uses its injectable fetch path, so it never launches system curl.
registerHooks({load(url,context,next){
 const value=next(url,context);
 if(url.endsWith('/lib/mineru-cloud.mjs')){
  const source=value.source.toString().replace('const request=runtime.fetch||fetch','runtime={...runtime,fetch:globalThis.fetch}; const request=runtime.fetch||fetch');
  return {...value,source};
 }
 if(!url.endsWith('/lib/chatgpt-plan.mjs'))return value;
 const source=value.source.toString()
  .replace('const access=()=>write','const access=()=>Promise.resolve("fixture-token"); const realAccess=()=>write')
  .replace('connected:!!record?.accessToken&&(record.expiresAt>Date.now()||!!record.refreshToken)','connected:true');
 return {...value,source};
}});

const localFetch=globalThis.fetch;
const files=new Map();
const archive=zipFixture([['reading_content_list.json',JSON.stringify([{type:'text',text:'Parsed fixture page.',page_idx:0}])]]);
const success=data=>Response.json({code:0,data});

globalThis.fetch=async(url,options={})=>{
 const {origin,hostname,pathname}=new URL(url);
 if(origin==='https://mineru.net'){
  if(pathname==='/api/v4/file-urls/batch'){
   const [{name,data_id:id}]=JSON.parse(options.body).files;
   files.set(id,name);
   return success({batch_id:id,file_urls:['https://fixture.invalid/upload/'+id]});
  }
  assert.match(pathname,/^\/api\/v4\/extract-results\/batch\//);
  const id=pathname.split('/').at(-1),name=files.get(id);
  assert(name?.endsWith('.pdf'));
  const release=path.join(process.env.CLASSROOM_DATA,name+'.release');
  for(;;){
   options.signal.throwIfAborted();
   try{await stat(release);break;}catch(error){if(error.code!=='ENOENT')throw error;}
   await sleep(25,undefined,{signal:options.signal});
  }
  return success({extract_result:[{data_id:id,state:name==='first.pdf'?'done':'failed',full_zip_url:'https://fixture.invalid/result.zip'}]});
 }
 if(origin==='https://fixture.invalid'){
  if(pathname==='/result.zip')return new Response(archive);
  assert.match(pathname,/^\/upload\//);
  assert.equal(options.method,'PUT');
  assert(options.body.length>0);
  return new Response(null);
 }
 if(origin==='https://api.openai.com'){
  assert.equal(pathname,'/v1/responses');
  assert.equal(options.headers.Authorization,'Bearer fixture-token');
  assert.equal(JSON.parse(options.body).model,'fixture-model');
  const event=value=>'data: '+JSON.stringify(value)+'\n\n';
  return new Response(event({type:'response.output_text.delta',delta:'Fixture context notes.'})+
   event({type:'response.completed',response:{status:'completed'}}),{headers:{'content-type':'text/event-stream'}});
 }
 assert.equal(hostname,'127.0.0.1','Only local requests may use the real network');
 return localFetch(url,options);
};
