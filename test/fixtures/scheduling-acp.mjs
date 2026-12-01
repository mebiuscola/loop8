import * as acp from '@agentclientprotocol/sdk';
import {Readable,Writable} from 'node:stream';

const pending=new Map();
let sequence=0;
acp.agent()
 .onRequest('initialize',({params})=>({protocolVersion:params.protocolVersion,agentCapabilities:{},authMethods:[{id:'oauth-personal',name:'Fixture'}]}))
 .onRequest('authenticate',()=>({}))
 .onRequest('session/new',()=>({sessionId:'s'+ ++sequence,configOptions:[
  {id:'model',name:'Model',category:'model',type:'select',currentValue:'mock-gemini',options:[{value:'mock-gemini',name:'Mock'}]}
 ]}))
 .onRequest('session/prompt',async ctx=>{
  const {sessionId,prompt}=ctx.params,controller=new AbortController();
  pending.set(sessionId,controller);
  try{
   const text=prompt.find(part=>part.type==='text').text;
   const response=await fetch(process.env.SCHEDULING_FIXTURE_ORIGIN+'/acp',{
    method:'POST',body:JSON.stringify({text}),signal:controller.signal
   });
   const reply=await response.text();
   await ctx.client.notify('session/update',{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:reply}}});
   return {stopReason:'end_turn'};
  }finally{pending.delete(sessionId);}
 })
 .onNotification('session/cancel',({params})=>pending.get(params.sessionId)?.abort())
 .connect(acp.ndJsonStream(Writable.toWeb(process.stdout),Readable.toWeb(process.stdin)));
