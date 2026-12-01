import {AsyncResource} from 'node:async_hooks';

export const PROVIDER_LIMIT=2;
export function normalizeConcurrency(value){
 if(value===undefined)return PROVIDER_LIMIT;
 if(value!==1&&value!==2)throw Error('同时请求数必须为整数 1 或 2。');
 return value;
}

export function providerLimiter(limits={}){
 const providers=new Map(['antigravity-acp','chatgpt-plan'].map(provider=>[
  provider,{limit:normalizeConcurrency(limits[provider]),active:0,exclusive:false,waiting:[]}
 ]));
 function pump(state){
  while(!state.exclusive&&state.active<state.limit&&state.waiting.length){
   const item=state.waiting.shift();
   item.signal?.removeEventListener('abort',item.abort);
   state.active++;
   Promise.resolve().then(()=>{
    item.signal?.throwIfAborted();
    return item.fn();
   }).then(item.resolve,item.reject).finally(()=>{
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
  configure(provider,value){
   const state=providers.get(provider);
   state.limit=normalizeConcurrency(value);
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
