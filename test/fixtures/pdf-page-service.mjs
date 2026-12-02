import {registerHooks} from 'node:module';
import {appendFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {readTextLayer} from '../../lib/pdf-text.mjs';

// Exercise mineruCloud's real protocol and archive decoder, including its upload body.
// All four remote requests use an in-process transport.
registerHooks({load(url,context,next){
 const result=next(url,context);
 if(!url.endsWith('/lib/mineru-cloud.mjs'))return result;
 return {...result,source:result.source.toString().replace('const request=runtime.fetch||fetch','runtime={...runtime,fetch:globalThis.pdfTestTransport}; const request=runtime.fetch')};
}});
const folder=process.env.CLASSROOM_DATA;
globalThis.pdfTestTransport=async(url,options)=>{
 const {pathname}=new URL(url);
 const success=data=>Response.json({code:0,data});
 if(pathname.endsWith('/file-urls/batch'))return success({batch_id:'test',file_urls:['https://test.invalid/upload']});
 if(pathname==='/upload'){
  const pages=await readTextLayer(options.body);
  await appendFile(path.join(folder,'uploads'),JSON.stringify(pages.map(p=>p.blocks[0]?.text))+'\n');
  return new Response(null);
 }
 if(pathname.endsWith('/extract-results/batch/test')){
  while(await readFile(path.join(folder,'hold')).then(()=>true,()=>false))await sleep(10,undefined,{signal:options.signal});
  return success({extract_result:[{state:'done',full_zip_url:'https://test.invalid/result'}]});
 }
 if(pathname==='/result')return new Response(await readFile(path.join(folder,'result')));
 throw Error('Unexpected test request');
};
