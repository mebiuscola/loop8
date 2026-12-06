// A stand-in for the Claude Agent ACP adapter (claude-agent-acp.exe): sign-in belongs to Claude Code
// itself, so there is no ACP authenticate; a signed-out account refuses session/new with authRequired,
// and a used-up subscription limit fails the prompt with errorKind rate_limit (as the adapter does).
import * as acp from '@agentclientprotocol/sdk';
import {Readable,Writable} from 'node:stream';
let count=0;const sessions=new Map();
const configOptions=[
 {id:'model',name:'Model',category:'model',type:'select',currentValue:'default',options:[{value:'default',name:'Default (recommended)'},{value:'sonnet',name:'Sonnet'},{value:'haiku',name:'Haiku'}]},
 {id:'effort',name:'Effort',category:'thought_level',type:'select',currentValue:'high',options:[{value:'low',name:'Low'},{value:'medium',name:'Medium'},{value:'high',name:'High'}]},
];
acp.agent()
 .onRequest('initialize',async ctx=>({protocolVersion:ctx.params.protocolVersion,agentCapabilities:{promptCapabilities:{image:true}},agentInfo:{name:'Mock Claude Agent',version:'1'},authMethods:[{id:'claude-ai-login',name:'Claude Subscription'}]}))
 .onRequest('session/new',async ctx=>{
  if(process.env.MOCK_CLAUDE_LOGGED_OUT==='1')throw acp.RequestError.authRequired(undefined,'Not logged in · Please run /login');
  const sessionId='claude-'+(++count),options=structuredClone(configOptions);
  sessions.set(sessionId,{options,meta:ctx.params._meta??null,env:{ANTHROPIC_API_KEY:process.env.ANTHROPIC_API_KEY??null}});
  return {sessionId,configOptions:options};
 })
 .onRequest('session/set_config_option',ctx=>{
  const {sessionId,configId,value}=ctx.params,{options}=sessions.get(sessionId);
  options.find(option=>option.id===configId).currentValue=value;
  return {configOptions:options};
 })
 .onRequest('session/prompt',async ctx=>{
  const {sessionId,prompt}=ctx.params,text=prompt.filter(p=>p.type==='text').map(p=>p.text).join(''),session=sessions.get(sessionId);
  if(text.includes('hit-limit'))throw acp.RequestError.internalError({errorKind:'rate_limit',rateLimit:{status:'rejected'}},"You've hit your limit · resets 3pm");
  if(text.includes('signed-out-now'))throw acp.RequestError.authRequired();
  let permission=null;
  for(const kind of ['read','execute','search'])if(text.includes('ask-'+kind)){
   const decision=await ctx.client.request('session/request_permission',{sessionId,toolCall:{toolCallId:'tool-'+kind,title:'Tool '+kind,kind,status:'pending'},options:[{optionId:'allow',name:'Allow',kind:'allow_once'},{optionId:'always',name:'Always',kind:'allow_always'},{optionId:'reject',name:'Reject',kind:'reject_once'}]});
   permission=decision.outcome.outcome==='selected'?decision.outcome.optionId:'cancelled';
  }
  const model=session.options.find(o=>o.id==='model').currentValue,effort=session.options.find(o=>o.id==='effort').currentValue;
  const reply=JSON.stringify({sessionId,meta:session.meta,env:session.env,model,effort,permission,text});
  await ctx.client.notify('session/update',{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:reply}}});
  return {stopReason:'end_turn'};
 })
 .connect(acp.ndJsonStream(Writable.toWeb(process.stdout),Readable.toWeb(process.stdin)));
