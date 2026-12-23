import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openJobStore} from '../server/jobs/store.mjs';
// Set FLUXCREATE_TEST_DATABASE_URL to an empty Postgres database to run these.
const url=process.env.FLUXCREATE_TEST_DATABASE_URL,options={skip:url?false:'no test database configured'};
async function open(t){const store=await openJobStore({url});t.after(()=>store.close());return store;}
const claim=(store,owner,change={})=>store.claim({owner,id:randomUUID(),fingerprint:'f',record:{prompt:'x'},micros:600000,now:Date.now(),...change});
test('Postgres claims one ID once across separate connections',options,async t=>{
 const [one,two]=await Promise.all([open(t),open(t)]),owner=randomUUID(),id=randomUUID();
 const claims=await Promise.all(Array.from({length:8},(_,i)=>claim(i%2?one:two,owner,{id,micros:1})));assert.equal(claims.filter(c=>c.created).length,1);assert.equal(claims.filter(c=>c.existing).length,7);
});
test('Postgres never lets simultaneous claims pass a limit',options,async t=>{
 const [one,two]=await Promise.all([open(t),open(t)]),owner=randomUUID();await one.setLimits(owner,{perRequest:null,day:1000000,month:null});
 const claims=await Promise.all(Array.from({length:6},(_,i)=>claim(i%2?one:two,owner)));assert.equal(claims.filter(c=>c.created).length,1);assert.equal(claims.filter(c=>c.blocked==='day').length,5);
 assert.deepEqual(await two.spending(owner,Date.now()),{limits:{perRequest:null,day:1000000,month:null},spent:{day:600000,month:600000}});
});
test('Postgres stores results, keeps completed jobs unchanged and pages history',options,async t=>{
 const store=await open(t),owner=randomUUID(),now=Date.now(),ids=[];for(let i=0;i<3;i++){const id=randomUUID();ids.push(id);await claim(store,owner,{id,now:now+i,micros:1});}
 assert.equal(await store.settle({owner,id:ids[0],state:'completed',record:{done:true},result:{text:'ü'},expires:now+1000}),true);assert.equal(await store.settle({owner,id:ids[0],state:'uncertain',record:{}}),false);
 const found=await store.get(owner,ids[0],now);assert.deepEqual([found.state,found.record,found.result,found.micros],['completed',{prompt:'x',done:true},{text:'ü'},1]);assert.equal((await store.get(owner,ids[0],now+2000)).result,undefined);
 const first=await store.list(owner,{limit:2});assert.deepEqual(first.map(j=>j.id),[ids[2],ids[1]]);assert.deepEqual((await store.list(owner,{limit:2,before:first[1]})).map(j=>j.id),[ids[0]]);
});
test('Postgres reserves the next step of a job within its limits, without counting the job twice',options,async t=>{
 const store=await open(t),owner=randomUUID(),id=randomUUID();await store.setLimits(owner,{perRequest:null,day:1000000,month:null});await claim(store,owner,{id});
 assert.deepEqual(await store.reserve({owner,id,micros:900000,now:Date.now()}),{});assert.equal((await store.reserve({owner,id,micros:1100000,now:Date.now()})).blocked,'day');
 assert.equal((await store.get(owner,id,Date.now())).micros,900000);await store.settle({owner,id,state:'completed',record:{}});await assert.rejects(store.reserve({owner,id,micros:1,now:Date.now()}));
});
