import test from 'node:test';
import assert from 'node:assert/strict';
import {sendAI} from '../shared/ai-request.mjs';
const storage=()=>{const map=new Map();return{getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)};};
const ok=()=>Response.json({done:true});
function fixture(replies){const sent=[],store=storage();return{sent,store,ask:(body={intent:'a'},options={})=>sendAI('fluxoto','/ai/plan',body,{storage:store,fetchImpl:async(url,init)=>{sent.push({url,...JSON.parse(init.body)});return replies.shift()();},...options})};}
test('a request carries its ID and the moment the person asked',async()=>{const f=fixture([ok,ok]);const {response,result}=await f.ask();assert.equal(response.ok,true);assert.deepEqual(result,{done:true});assert.match(f.sent[0].job.id,/^[0-9a-f-]{36}$/);assert.ok(Date.parse(f.sent[0].job.approvedAt));await f.ask();assert.notEqual(f.sent[1].job.id,f.sent[0].job.id,'a finished request is not reused');});
test('asking again after a lost connection reuses the ID, also from a reopened page',async()=>{
 const f=fixture([()=>{throw TypeError('network');},()=>new Response('<html>gateway timeout',{status:504}),()=>Response.json({error:'Still running.',pending:true},{status:409}),ok,ok]);
 await assert.rejects(f.ask(),/connection/i);await assert.rejects(f.ask(),/connection|answer/i);assert.equal((await f.ask()).response.status,409);await f.ask();assert.equal(new Set(f.sent.map(r=>r.job.id)).size,1);
 await f.ask();assert.notEqual(f.sent[4].job.id,f.sent[0].job.id);
});
test('a changed request, a clear refusal and an old request get a new ID',async()=>{
 const lost=()=>{throw TypeError('network');},f=fixture([lost,ok,lost,ok,()=>Response.json({error:'Over your limit.',outcome:'rejected'},{status:402}),ok]);let now=0;const at={now:()=>now};
 await assert.rejects(f.ask({intent:'a'},at));await f.ask({intent:'b'},at);assert.notEqual(f.sent[1].job.id,f.sent[0].job.id);
 await assert.rejects(f.ask({intent:'c'},at));now+=25*3600000;await f.ask({intent:'c'},at);assert.notEqual(f.sent[3].job.id,f.sent[2].job.id);
 await f.ask({intent:'d'},at);await f.ask({intent:'d'},at);assert.notEqual(f.sent[5].job.id,f.sent[4].job.id);
});
test('pressing Cancel stops the job on the server; nothing about the project is stored',async()=>{
 const controller=new AbortController(),f=fixture([()=>new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true})),ok,ok]);
 const waiting=f.ask({intent:'secret words'},{signal:controller.signal});while(!f.sent.length)await new Promise(r=>setTimeout(r,1));assert.ok(!JSON.stringify(f.store.getItem('fluxcreate-ai-open')).includes('secret'));
 controller.abort();await assert.rejects(waiting,e=>e.name==='AbortError');assert.match(f.sent[1].url,/jobs\/cancel$/);assert.equal(f.sent[1].id,f.sent[0].job.id);
 await f.ask({intent:'secret words'});assert.notEqual(f.sent[2].job.id,f.sent[0].job.id);
});
