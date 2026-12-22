import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberRequest,forgetRequest,pendingRequests,awaitRequest,answerIsUnknown} from '../src/requests.mjs';
const memory=()=>{const values=new Map();return{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};};
const id='12345678-1234-4234-8234-123456789012',recipe={version:1,input:{kind:'text',model:'a/b',prompt:'Hello'}};
const replies=list=>{const seen=[];return{seen,ask:async(route,body)=>{seen.push([route,body]);const next=list.length>1?list.shift():list[0];if(next instanceof Error)throw next;return next;}};};
const at=ms=>({now:()=>Date.parse('2026-12-22T12:00:00Z')+ms,pause:async()=>{}});
const createdAt='2026-12-22T12:00:00.000Z';
test('a request is remembered before it is sent and forgotten when resolved',()=>{
 const storage=memory();rememberRequest({id,createdAt,recipe},storage);assert.deepEqual(pendingRequests(storage),[{id,createdAt,recipe}]);forgetRequest(id,storage);assert.deepEqual(pendingRequests(storage),[]);
});
test('unreadable or unavailable browser storage never blocks work',()=>{
 const storage=memory();storage.setItem('fluxlab-requests-v1','{');assert.deepEqual(pendingRequests(storage),[]);storage.setItem('fluxlab-requests-v1',JSON.stringify([{id:'x'},{id,createdAt,recipe}]));assert.equal(pendingRequests(storage).length,1);
 const broken={getItem(){throw Error('blocked');},setItem(){throw Error('full');}};assert.doesNotThrow(()=>rememberRequest({id,createdAt,recipe},broken));assert.deepEqual(pendingRequests(broken),[]);
});
test('a running request is only checked, never sent again, until its result arrives',async()=>{
 const {seen,ask}=replies([Error('offline'),{job:{state:'submitted'}},{job:{state:'completed'},result:{id:'r'}}]);
 assert.deepEqual(await awaitRequest({id,createdAt},{ask,...at(60000)}),{state:'completed',result:{id:'r'}});assert.deepEqual(seen,Array(3).fill(['/jobs/status',{id}]));
});
test('each ending is explained without promising more than is known',async()=>{
 const end=(reply,ms=60000)=>awaitRequest({id,createdAt},{ask:replies([reply]).ask,...at(ms)});
 assert.equal((await end({job:{state:'uncertain'}})).state,'uncertain');assert.match((await end({job:{state:'uncertain',error:'Provider unavailable.'}})).message,/^Provider unavailable\. .*may have been charged/);
 assert.equal((await end(Object.assign(Error('Unknown endpoint.'),{status:404}))).unavailable,true);assert.equal((await end({job:{state:'rejected',error:'Refused.'}})).message,'Refused.');
 assert.equal((await end({job:null,durable:true})).state,'unsent');assert.equal((await end({job:null,durable:false})).state,'uncertain');
 assert.equal((await end({job:{state:'completed'}})).state,'uncertain');
});
test('a request missing from the record is given time to arrive before it counts as unsent',async()=>{
 let time=0;const {seen,ask}=replies([{job:null,durable:true}]);const outcome=await awaitRequest({id,createdAt},{ask,now:()=>Date.parse(createdAt)+time,pause:async()=>{time+=10000;}});assert.equal(outcome.state,'unsent');assert.ok(seen.length>1);
});
test('leaving stops the checking',async()=>{const stop=new AbortController();stop.abort();await assert.rejects(awaitRequest({id,createdAt},{ask:replies([{job:{state:'submitted'}}]).ask,signal:stop.signal}),{name:'AbortError'});});
test('a lost or unclear answer is looked up, a clear refusal is not',()=>{
 assert.equal(answerIsUnknown(TypeError('Failed to fetch')),true);assert.equal(answerIsUnknown(Object.assign(Error(),{status:502,outcome:'uncertain'})),true);assert.equal(answerIsUnknown(Object.assign(Error(),{status:504})),true);
 assert.equal(answerIsUnknown(Object.assign(Error(),{status:402,outcome:'rejected'})),false);assert.equal(answerIsUnknown(Object.assign(Error(),{status:400})),false);
});
