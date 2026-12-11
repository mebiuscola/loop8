import {AsyncResource} from 'node:async_hooks';

export const PROVIDER_LIMIT=2;
// Most requests each provider may run at once. Antigravity and Claude stay at 2 (Google publishes no
// limit and warns against concurrent requests). ChatGPT goes to 5 at the user's request (2026-12-11):
// OpenAI documents only usage caps, and a used-up quota pauses the provider app-wide (below).
export const PROVIDER_MAX={'antigravity-acp':2,'claude-acp':2,'chatgpt-plan':5};
export function normalizeConcurrency(value,max=PROVIDER_LIMIT){
 if(value===undefined)return PROVIDER_LIMIT;
 if(!Number.isInteger(value)||value<1||value>max)throw Error(max===2?'同时请求数必须为整数 1 或 2。':`同时请求数必须为 1 到 ${max} 的整数。`);
 return value;
}

// When a provider says the account's usage is used up (category quota_exhausted: ChatGPT's
// subscription_sharing_usage_limit_exceeded, Antigravity's quota errors), every task stops sending
// requests to it: waiting and new requests fail at once with the same reason, without a request.
// OpenAI asks apps to pause and not to guess a reset time, so the pause lasts until the user starts
// or continues something again (resume), which then sends one request to find out.
// Antigravity also pauses on rate limits (429 / RESOURCE_EXHAUSTED): Google publishes no request
// limit and its staff warn that repeated or concurrent requests can trigger abuse protection, so the
// app never keeps retrying it. ChatGPT's other 429s stay short, bounded retries (OpenAI's guidance).
const pausesOn={'antigravity-acp':['quota_exhausted','rate_limit'],'claude-acp':['quota_exhausted','rate_limit'],'chatgpt-plan':['quota_exhausted']};
const pausedError=reason=>Object.assign(Error(reason.message),{category:'quota_exhausted',code:reason.code,providerFailure:true,providerPaused:true});
const pausing=(provider,error)=>!!error&&!error.providerPaused&&pausesOn[provider]?.includes(error.category);

export function providerLimiter(limits={}){
 const providers=new Map(['antigravity-acp','claude-acp','chatgpt-plan'].map(provider=>[
  provider,{provider,limit:normalizeConcurrency(limits[provider],PROVIDER_MAX[provider]),active:0,exclusive:false,waiting:[],paused:null}
 ]));
 function pump(state){
  if(state.paused){
   for(const item of state.waiting.splice(0)){item.signal?.removeEventListener('abort',item.abort);item.reject(pausedError(state.paused));}
   return;
  }
  while(!state.exclusive&&state.active<state.limit&&state.waiting.length){
   const item=state.waiting.shift();
   item.signal?.removeEventListener('abort',item.abort);
   state.active++;
   Promise.resolve().then(()=>{
    item.signal?.throwIfAborted();
    if(state.paused)throw pausedError(state.paused);
    return item.fn();
   }).then(item.resolve,error=>{
    if(pausing(state.provider,error)&&!state.paused)state.paused={message:error.message,code:error.code};
    item.reject(error);
   }).finally(()=>{
    state.active--;
    pump(state);
   });
  }
 }
 return {
  run(provider,fn,{signal}={}){
   const state=providers.get(provider);
   if(!state)return Promise.resolve().then(()=>{signal?.throwIfAborted();return fn();});
   return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(signal.reason);
    if(state.paused)return reject(pausedError(state.paused));
    const item={fn:AsyncResource.bind(fn),signal,resolve,reject,abort(){
     const index=state.waiting.indexOf(item);
     if(index<0)return;
     state.waiting.splice(index,1);
     reject(signal.reason);
    }};
    signal?.addEventListener('abort',item.abort,{once:true});
    state.waiting.push(item);
    pump(state);
   });
  },
  /** Why the provider is paused (its usage is used up), or null. */
  paused(provider){return providers.get(provider)?.paused?.message??null;},
  /** Lets requests through again: called when the user starts or continues something. */
  resume(provider){
   for(const [name,state] of providers)if(!provider||name===provider){state.paused=null;pump(state);}
  },
  configure(provider,value){
   const state=providers.get(provider);
   state.limit=normalizeConcurrency(value,PROVIDER_MAX[provider]);
   pump(state);
  },
  async exclusive(provider,fn){
   const state=providers.get(provider);
   if(state.active||state.exclusive)throw Error('请先完成或停止正在运行的 ACP 请求，再操作账号连接。');
   state.exclusive=true;
   try{return await fn();}finally{state.exclusive=false;pump(state);}
  }
 };
}
