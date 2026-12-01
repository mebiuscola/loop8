// When ChatGPT (or Antigravity) says the account's usage is used up, the whole app stops sending
// it requests until the user starts something again (OpenAI: pause new requests, do not retry).
import test from 'node:test';
import assert from 'node:assert/strict';
import {providerLimiter} from '../lib/provider-limits.mjs';
import {chatgptError} from '../lib/chatgpt-plan.mjs';
import {failureKind} from '../lib/page-rounds.mjs';
import {acpLimitError} from '../lib/acp-client.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test('ChatGPT\'s usage-limit error is a quota error, not a settings problem or a retryable rate limit',()=>{
 const error=chatgptError(429,'subscription_sharing_usage_limit_exceeded');
 assert.equal(failureKind(error),'quota_exhausted');
 assert.equal(error.code,'subscription_sharing_usage_limit_exceeded');
 assert.match(error.message,/额度已用完/);
 // Other 429s stay a short-lived rate limit, retried with bounded backoff; temporary unavailability stays transport.
 assert.equal(failureKind(chatgptError(429)),'rate_limit');
 assert.equal(failureKind(chatgptError(503,'subscription_sharing_usage_unavailable')),'transport');
});

test('one quota error pauses the provider for every task: nothing more is sent until the user resumes',async()=>{
 const limits=providerLimiter({'chatgpt-plan':2,'antigravity-acp':2});
 let sent=0;
 const used=()=>{sent++;throw chatgptError(429,'subscription_sharing_usage_limit_exceeded');};
 const slow=async()=>{sent++;await sleep(30);return 'done';};
 // Two requests in flight, three more waiting (other tasks, other pages).
 const inFlight=limits.run('chatgpt-plan',slow);
 const failing=limits.run('chatgpt-plan',used);
 const waiting=[1,2,3].map(()=>limits.run('chatgpt-plan',slow));
 await assert.rejects(failing,/额度已用完/);
 for(const request of waiting)await assert.rejects(request,error=>failureKind(error)==='quota_exhausted'&&/额度已用完/.test(error.message));
 assert.equal(await inFlight,'done','a request already sent still finishes and is kept');
 assert.equal(sent,2,'waiting requests were never sent');
 assert.match(limits.paused('chatgpt-plan'),/额度已用完/);
 // New requests fail at once without being sent, from any task.
 await assert.rejects(limits.run('chatgpt-plan',slow),/额度已用完/);
 assert.equal(sent,2);
 // Antigravity is not affected.
 assert.equal(limits.paused('antigravity-acp'),null);
 assert.equal(await limits.run('antigravity-acp',async()=>'acp'),'acp');
 // The user starts or continues something: one request may try again.
 limits.resume();
 assert.equal(limits.paused('chatgpt-plan'),null);
 assert.equal(await limits.run('chatgpt-plan',slow),'done');
 assert.equal(sent,3);
});

test('Antigravity pauses on quota and on rate limits; ChatGPT rate limits and ordinary failures pause nothing',async()=>{
 const limits=providerLimiter();
 await assert.rejects(limits.run('chatgpt-plan',async()=>{throw chatgptError(429);}));
 await assert.rejects(limits.run('chatgpt-plan',async()=>{throw Object.assign(Error('bad json'),{category:'format'});}));
 await assert.rejects(limits.run('antigravity-acp',async()=>{throw Object.assign(Error('bad json'),{category:'format'});}));
 assert.equal(limits.paused('chatgpt-plan'),null);
 assert.equal(limits.paused('antigravity-acp'),null);
 for(const error of [acpLimitError({code:429,message:'RESOURCE_EXHAUSTED'}),acpLimitError({message:'You have exhausted your capacity on this model. Your quota will reset after 2h.'})]){
  limits.resume();
  await assert.rejects(limits.run('antigravity-acp',async()=>{throw error;}),/已暂停发送 Antigravity 请求/);
  let called=false;
  await assert.rejects(limits.run('antigravity-acp',async()=>{called=true;}),/已暂停发送 Antigravity 请求/);
  assert.equal(called,false,'nothing more is sent to Antigravity');
  assert.equal(limits.paused('chatgpt-plan'),null,'ChatGPT keeps working');
 }
 limits.resume('chatgpt-plan');
 assert.notEqual(limits.paused('antigravity-acp'),null,'resuming one provider leaves the other paused');
 limits.resume('antigravity-acp');
 assert.equal(limits.paused('antigravity-acp'),null);
});

test('Antigravity errors are recognised as quota or rate limits',()=>{
 assert.equal(acpLimitError({message:'Quota exceeded for quota metric'}).category,'quota_exhausted');
 assert.equal(acpLimitError({message:'You have exhausted your capacity on this model.'}).category,'quota_exhausted');
 assert.equal(acpLimitError({message:'weekly limit reached'}).category,'quota_exhausted');
 assert.equal(acpLimitError({code:429,message:'Too Many Requests'}).category,'rate_limit');
 assert.equal(acpLimitError({message:'429 RESOURCE_EXHAUSTED'}).category,'rate_limit');
 assert.equal(acpLimitError({message:'connection closed'}),null);
});
