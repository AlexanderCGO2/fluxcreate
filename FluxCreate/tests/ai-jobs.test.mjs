import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createLabService} from '../../FluxLab/server/service.mjs';
import {openJobStore} from '../server/jobs/store.mjs';
import {withJobs} from '../server/jobs/index.mjs';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const catalog={data:[
 {id:'test/text',type:'language',modalities:{output:['text']},pricing:{input:'0.000001',output:'0.0001'}},
 {id:'test/image',type:'image',modalities:{output:['image']},pricing:{image:'0.5'}},
 {id:'openai/gpt-image-2',type:'image',modalities:{output:['image']},pricing:{image:'0.04'}},
 {id:'test/unpriced',type:'image',modalities:{output:['image']},pricing:{}},
 {id:'test/video',type:'video',pricing:{video_duration_pricing:[{cost_per_second:'0.1'}]},video_capabilities:{supported_operations:['text-to-video'],supported_durations_seconds:[4]}}]};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
const image=(change={})=>({kind:'image',model:'test/image',prompt:'A quiet lake.',job:{id:randomUUID(),approvedAt:new Date().toISOString()},...change});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const limits=async(lab,change)=>lab.jobs.setLimits({perRequestUsd:null,dayUsd:null,monthUsd:null,...change});
async function fixture(t,{reply=()=>json({data:[{b64_json:png}]}),file=':memory:',...options}={}){
 const calls=[],store=await openJobStore({file});t?.after(()=>store.close());
 const lab=withJobs(createLabService({credential:async()=>'fixture-secret',fetchImpl:async(url,init)=>{if(url.endsWith('/models'))return json(catalog);calls.push({url,init});return reply(url,init,calls.length);}}),{store:async()=>store,...options});
 return{lab,calls,store};
}

test('closing the browser mid-request keeps the job, and asking again returns it without a second charge',async t=>{
 const gate=deferred(),sent=deferred(),{lab,calls}=await fixture(t,{reply:async()=>{sent.resolve();await gate.promise;return json({data:[{b64_json:png}]});}});
 const browser=new AbortController(),request=image(),first=lab.generate(request,{signal:browser.signal});await sent.promise;
 browser.abort();assert.equal(calls[0].init.signal.aborted,false,'leaving the page must not abandon a paid request');
 assert.equal((await lab.jobs.status({id:request.job.id})).job.state,'submitted');
 const reopened=lab.generate(request);gate.resolve();
 const [a,b]=await Promise.all([first,reopened]);assert.deepEqual(a,b);
 const again=await lab.generate(request);assert.equal(again.id,a.id);
 const found=await lab.jobs.status({id:request.job.id});assert.equal(found.job.state,'completed');assert.equal(found.result.images[0].src,a.images[0].src);
 assert.equal(calls.length,1);
});
test('a finished job survives a server restart',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'flux-jobs-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'jobs.sqlite'),request=image(),before=await fixture(null,{file}),result=await before.lab.generate(request);await before.store.close();
 const after=await fixture(null,{file});assert.deepEqual(await after.lab.generate(request),result);assert.equal(after.calls.length,0);await after.store.close();
});
test('two servers sharing one store send the same request once',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'flux-jobs-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'jobs.sqlite'),one=await fixture(null,{file}),two=await fixture(null,{file}),request=image();
 const outcomes=await Promise.allSettled([one.lab.generate(request),two.lab.generate(request)]);
 assert.equal(one.calls.length+two.calls.length,1);assert.ok(outcomes.some(o=>o.status==='fulfilled'));await one.store.close();await two.store.close();
});
test('a request the server died on becomes uncertain and is never sent again',async t=>{
 let clock=Date.now();const gate=deferred(),sent=deferred(),{store,lab}=await fixture(t,{now:()=>clock,reply:async()=>{sent.resolve();await gate.promise;return json({});}});
 const request=image();lab.generate(request).catch(()=>{});await sent.promise;
 const calls=[],restarted=withJobs(createLabService({credential:async()=>'fixture-secret',fetchImpl:async url=>url.endsWith('/models')?json(catalog):(calls.push(url),json({}))}),{store:async()=>store,now:()=>clock});
 await assert.rejects(restarted.generate(request),e=>e.status===409&&e.outcome==='uncertain');
 clock+=11*60000;assert.equal((await restarted.jobs.status({id:request.job.id})).job.state,'uncertain');
 await assert.rejects(restarted.generate(request),e=>e.outcome==='uncertain');assert.equal(calls.length,0);gate.resolve();
});
test('an unclear failure still counts as spent and is never repeated',async t=>{
 const {lab,calls}=await fixture(t,{reply:()=>json({error:'x'},500)}),request=image();
 await assert.rejects(lab.generate(request),e=>e.outcome==='uncertain');await assert.rejects(lab.generate(request),e=>e.status===409&&e.outcome==='uncertain');
 assert.equal(calls.length,1);assert.equal((await lab.jobs.spending()).used.dayUsd,0.5);
});
test('a definite provider refusal costs nothing',async t=>{
 const {lab}=await fixture(t,{reply:()=>json({error:'x'},402)}),request=image();
 await assert.rejects(lab.generate(request),e=>e.outcome==='rejected');
 assert.equal((await lab.jobs.spending()).used.dayUsd,0);assert.equal((await lab.jobs.status({id:request.job.id})).job.state,'rejected');
});
test('an invalid request leaves no record and spends nothing',async t=>{
 const {lab,calls}=await fixture(t),request=image({model:'test/missing'});await assert.rejects(lab.generate(request),e=>e.outcome==='rejected');
 assert.equal((await lab.jobs.status({id:request.job.id})).job,null);assert.equal(calls.length,0);
});
test('one job ID cannot be reused for different settings',async t=>{
 const {lab,calls}=await fixture(t),request=image();await lab.generate(request);
 await assert.rejects(lab.generate({...request,prompt:'Something else.'}),e=>e.status===409);assert.equal(calls.length,1);
});
test('limits refuse a request before anything is sent',async t=>{
 const {lab,calls}=await fixture(t);
 await limits(lab,{perRequestUsd:0.4});await assert.rejects(lab.generate(image()),e=>e.status===402&&/\$0\.50/.test(e.message)&&/Nothing was sent/.test(e.message)&&e.outcome==='rejected');
 await limits(lab,{dayUsd:1});await lab.generate(image());await lab.generate(image());await assert.rejects(lab.generate(image()),e=>e.status===402&&/24 hours/.test(e.message));
 await limits(lab,{monthUsd:1});await assert.rejects(lab.generate(image()),e=>/30 days/.test(e.message));assert.equal(calls.length,2);
});
test('simultaneous requests cannot together pass a limit',async t=>{
 const {store}=await fixture(t),claim=()=>store.claim({owner:'a',id:randomUUID(),fingerprint:'f',record:{},micros:600000,now:1000000});
 await store.setLimits('a',{perRequest:null,day:1000000,month:null});
 const results=await Promise.all([claim(),claim(),claim()]);assert.equal(results.filter(r=>r.created).length,1);assert.equal(results.filter(r=>r.blocked==='day').length,2);
});
test('spending leaves the 24-hour window but stays in the 30-day window',async t=>{
 let clock=Date.now();const {lab}=await fixture(t,{now:()=>clock});await lab.generate(image());clock+=25*3600000;
 const {used}=await lab.jobs.spending();assert.equal(used.dayUsd,0);assert.equal(used.monthUsd,0.5);
});
test('safe limits apply before anyone sets them, and invalid limits are refused',async t=>{
 const {lab}=await fixture(t);assert.deepEqual((await lab.jobs.spending()).limits,{perRequestUsd:5,dayUsd:10,monthUsd:50});
 for(const bad of [{dayUsd:-1},{dayUsd:'5'},{dayUsd:NaN},{other:1},{dayUsd:1e9}])await assert.rejects(lab.jobs.setLimits(bad),e=>e.status===400);
 assert.equal((await lab.jobs.setLimits({dayUsd:3})).limits.dayUsd,3);assert.equal((await lab.jobs.spending()).limits.monthUsd,50);
});
test('an unpriced model is counted at the assumed amount and marked',async t=>{
 const {lab}=await fixture(t);await lab.generate(image({model:'test/unpriced'}));const {jobs}=await lab.jobs.list();
 assert.deepEqual(jobs[0].cost,{countedUsd:0.25,basis:'assumed'});
});
test('text is settled from the tokens actually used',async t=>{
 const {lab}=await fixture(t,{reply:()=>json({choices:[{message:{content:'Hello'}}],usage:{prompt_tokens:10,completion_tokens:100}})});
 await lab.generate({kind:'text',model:'test/text',prompt:'Hi',maxOutputTokens:4000,job:{id:randomUUID()}});
 const {jobs}=await lab.jobs.list();assert.deepEqual(jobs[0].cost,{countedUsd:0.01001,basis:'usage'});
});
test('each result states its model, date and approval, and marking happens once before storage',async t=>{
 let marks=0;const {lab}=await fixture(t,{markResult:async result=>{marks++;return{...result,credentials:{version:1,status:'labelled'}};}}),request=image(),result=await lab.generate(request);
 assert.deepEqual(result.aiRecord,{version:1,model:'test/image',provider:'test',gateway:'Vercel AI Gateway',operation:'generate',createdAt:result.aiRecord.createdAt,requestId:request.job.id,approval:{kind:'person',at:request.job.approvedAt,scope:'one-request'}});
 assert.ok(!Number.isNaN(Date.parse(result.aiRecord.createdAt)));await lab.generate(request);assert.equal(marks,1);
 const {job,result:stored}=await lab.jobs.status({id:request.job.id});assert.equal(stored.credentials.status,'labelled');assert.match(job.outputs[0].sha256,/^[a-f0-9]{64}$/);
});
test('approval is never guessed, and failed marking neither loses the result nor repeats the request',async t=>{
 const {lab,calls}=await fixture(t,{markResult:async()=>{throw Error('no signer');}}),request=image();delete request.job.approvedAt;
 const result=await lab.generate(request);assert.equal('approval'in result.aiRecord,false);assert.deepEqual(result.credentials,{version:1,status:'unmarked',reason:'failed'});assert.equal(calls.length,1);
 const future=await lab.generate(image({job:{id:randomUUID(),approvedAt:'2999-01-01T00:00:00.000Z'}}));assert.equal('approval'in future.aiRecord,false);
});
test('cancelling on purpose stops waiting, counts the cost and blocks a repeat',async t=>{
 const sent=deferred(),{lab,calls}=await fixture(t,{reply:(url,{signal})=>{sent.resolve();return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));}}),request=image(),pending=lab.generate(request);
 await sent.promise;assert.deepEqual(await lab.jobs.cancel({id:request.job.id}),{cancelled:true});await assert.rejects(pending,e=>e.outcome==='uncertain');
 await assert.rejects(lab.generate(request),e=>e.status===409);assert.equal(calls.length,1);assert.deepEqual(await lab.jobs.cancel({id:request.job.id}),{cancelled:false});
});
test('nothing is sent when the job cannot be recorded',async()=>{
 const calls=[],lab=withJobs(createLabService({credential:async()=>'k',fetchImpl:async url=>url.endsWith('/models')?json(catalog):(calls.push(url),json({}))}),{store:async()=>{throw Error('disk full');}});
 await assert.rejects(lab.generate(image()),e=>e.status===503&&/Nothing was sent/.test(e.message));assert.equal(calls.length,0);
});
test('a result is returned even when saving it fails, and the request stays blocked',async t=>{
 const {store,lab,calls}=await fixture(t),request=image();store.settle=async()=>{throw Error('disk full');};
 const result=await lab.generate(request);assert.ok(result.images.length);assert.match(result.warnings.join(' '),/could not be saved/);await assert.rejects(lab.generate(request),e=>e.status===409);assert.equal(calls.length,1);
});
test('a video start is recorded, recovered with its ticket, and completed by a later check',async t=>{
 let state={status:'pending'};const {lab,calls}=await fixture(t,{reply:url=>json(url.endsWith('/start')?{operation:{gatewayJobId:'job_abc'}}:state)});
 const approvedAt=new Date().toISOString(),request={kind:'video',model:'test/video',prompt:'A boat',requestId:randomUUID(),job:{approvedAt}},started=await lab.startVideo(request);
 assert.deepEqual(await lab.startVideo(request),started);assert.equal(calls.length,1);
 const found=await lab.jobs.status({id:request.requestId});assert.equal(found.job.state,'running');assert.equal(found.result.ticket,started.ticket);assert.equal((await lab.jobs.spending()).used.dayUsd,0.4);
 await lab.videoStatus({ticket:started.ticket});assert.equal((await lab.jobs.status({id:request.requestId})).job.state,'running');
 state={status:'completed',videos:[{type:'base64',mediaType:'video/mp4',data:Buffer.from([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]).toString('base64')}]};
 const done=await lab.videoStatus({ticket:started.ticket});assert.equal((await lab.jobs.status({id:request.requestId})).job.state,'completed');
 assert.equal(done.result.aiRecord.approval.at,approvedAt);
 const media=await lab.videoContent({ticket:done.result.videos[0].contentTicket});assert.equal(media.aiRecord.requestId,request.requestId);assert.equal(media.aiRecord.model,'test/video');assert.equal(media.aiRecord.approval.at,approvedAt);
});
test('a video start with no answer is uncertain and is not started again',async t=>{
 const {lab,calls}=await fixture(t,{reply:()=>{throw Error('connection lost');}}),request={kind:'video',model:'test/video',prompt:'A boat',requestId:randomUUID()};
 await assert.rejects(lab.startVideo(request));await assert.rejects(lab.startVideo(request),e=>e.outcome==='uncertain');assert.equal(calls.length,1);
});
test('history is newest first, paged, without media, and separate for each hosted connection',async t=>{
 let clock=1.7e12;const {lab}=await fixture(t,{hosted:true,now:()=>clock++}),mine={apiKey:'key-one',scopeId:'one',mode:'personal',available:true},theirs={apiKey:'key-two',scopeId:'two',mode:'personal',available:true};
 for(const prompt of ['one','two','three'])await lab.generate(image({prompt}),{connection:mine});
 const page=await lab.jobs.list({limit:2},{connection:mine});assert.deepEqual(page.jobs.map(j=>j.prompt),['three','two']);assert.ok(!JSON.stringify(page).includes(png));
 assert.deepEqual((await lab.jobs.list({limit:2,before:page.next},{connection:mine})).jobs.map(j=>j.prompt),['one']);
 assert.equal((await lab.jobs.list({},{connection:theirs})).jobs.length,0);assert.equal((await lab.jobs.status({id:page.jobs[0].id},{connection:theirs})).job,null);
});
test('stored media expires after seven days but the record stays',async t=>{
 let clock=Date.now();const {lab,calls}=await fixture(t,{now:()=>clock}),request=image();await lab.generate(request);clock+=8*86400000;await lab.generate(image());
 const found=await lab.jobs.status({id:request.job.id});assert.equal(found.job.state,'completed');assert.equal(found.result,undefined);await assert.rejects(lab.generate(request),e=>e.status===410);assert.equal(calls.length,2);
});
test('an edit records the source picture only as a hash',async t=>{
 const {lab}=await fixture(t,{reply:()=>json({error:'x'},400)});const catalogModel=await lab.models();assert.ok(catalogModel.models.length);
 await assert.rejects(lab.editImage({model:'test/image',prompt:'Warmer',referenceImage:'data:image/png;base64,'+png},{jobId:randomUUID()}));assert.ok(!JSON.stringify(await lab.jobs.list()).includes(png));
});

test('an editor proposal is recorded, limited and replayed like any other paid request',async t=>{
 const {lab}=await fixture(t),id=randomUUID();let asked=0;
 const ask=async(input,{beforeSubmit})=>{await beforeSubmit({model:'test/text',prompt:'p'.repeat(3000),maxOutputTokens:1000});asked++;return{summary:'Colder',commands:[],routing:{model:'test/text',provider:'test',gateway:'Vercel AI Gateway'},usage:{inputTokens:1000,outputTokens:100}};};
 const body={intent:'make it colder',job:{approvedAt:new Date().toISOString()}},options={jobId:id,app:'fluxoto',plan:ask},first=await lab.plan(body,options);
 assert.equal(first.aiRecord.model,'test/text');assert.ok(first.aiRecord.approval.at);assert.deepEqual(await lab.plan(body,options),first);assert.equal(asked,1);
 const {job}=await lab.jobs.status({id});assert.equal(job.operation,'plan');assert.equal(job.app,'fluxoto');assert.equal(job.prompt,'make it colder');assert.equal(job.cost.countedUsd,0.011);
 await limits(lab,{perRequestUsd:0.01});await assert.rejects(lab.plan(body,{...options,jobId:randomUUID()}),e=>e.status===402&&e.outcome==='rejected');assert.equal(asked,1);
});
test('a starting photo is noted by its fingerprint, never kept in the history',async t=>{
 const {lab}=await fixture(t),id=randomUUID(),src='data:image/png;base64,'+png;
 await assert.rejects(lab.startVideo({kind:'video',model:'test/video',prompt:'Slow push in.',requestId:id,image:src}));
 const started=withJobs({...lab,startVideo:async(body,{beforeSubmit})=>{const {job,...request}=body;await beforeSubmit({request,model:{}});return{status:'pending',ticket:'t'};}},{store:async()=>store2});
 const store2=await openJobStore({file:':memory:'});t.after(()=>store2.close());await started.startVideo({kind:'video',model:'test/video',prompt:'Slow push in.',requestId:id,image:src});
 const {job}=await started.jobs.status({id});assert.equal(job.sourceSha256.length,64);assert.ok(!JSON.stringify(job).includes(png.slice(0,40)));
});
test('an image edit with an area is recorded, and the picture itself is not kept in the history',async t=>{
 const {lab,calls}=await fixture(t),id=randomUUID(),src='data:image/png;base64,'+png,body={model:'openai/gpt-image-2',prompt:'Remove it.',referenceImage:src,mask:src,job:{id}};
 const first=await lab.editImage(body);assert.equal(first.aiRecord.operation,'edit');assert.deepEqual(await lab.editImage(body),first);assert.equal(calls.length,1);
 const {job}=await lab.jobs.status({id});assert.equal(job.cost.countedUsd,0.04);assert.ok(!JSON.stringify(job).includes(png.slice(0,40)));
});
