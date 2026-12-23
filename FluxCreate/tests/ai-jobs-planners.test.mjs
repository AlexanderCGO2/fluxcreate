import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createLabService} from '../../FluxLab/server/service.mjs';
import {createMusicVideoDirectorService} from '../../FluxLab/server/music-video/service.mjs';
import {createAutoeditService} from '../../FluxLab/server/autoedit/service.mjs';
import {createAutoeditPlan,buildAutoedit} from '../../Fluximiere/src/autoedit/model.mjs';
import {createAIService as createMotionAI} from '../../Fluxiffects/server/ai-service.mjs';
import {createBlankProject} from '../../Fluxiffects/src/core.mjs';
import {planWithGateway} from '../../Fluxiffects/server/ai-provider.mjs';
import {planChange} from '../../Haidini/server/planner.mjs';
import {createProject} from '../../Haidini/src/engine/project.ts';
import {openJobStore} from '../server/jobs/store.mjs';
import {withJobs} from '../server/jobs/index.mjs';
import {createHostedHandler} from '../server/hosted.mjs';
import {serveApp} from '../server/index.mjs';
import {createAIService} from '../server/ai.mjs';

const gemini='google/gemini-4-argon',claude='anthropic/claude-sonnet-5';
const catalog={data:[
 {id:gemini,type:'language',modalities:{input:['text','image','audio'],output:['text']},pricing:{input:'0.000001',output:'0.00001'}},
 {id:claude,type:'language',modalities:{output:['text']},pricing:{input:'0.000001',output:'0.00001'}}]};
const connection={apiKey:'fixture-secret',available:true,mode:'personal',scopeId:'a',model:claude};
const limits=(lab,change)=>lab.jobs.setLimits({perRequestUsd:null,dayUsd:null,monthUsd:null,...change});
const until=async check=>{for(let i=0;i<300;i++){const value=await check();if(value)return value;await new Promise(r=>setTimeout(r,5));}throw Error('Timed out waiting.');};
async function fixture(t,options={}){
 const store=await openJobStore({file:':memory:'});t.after(()=>store.close());
 return{store,lab:withJobs(createLabService({credential:async()=>'fixture-secret',fetchImpl:async()=>Response.json(catalog)}),{store:async()=>store,...options})};
}
const announce=(change={})=>({model:gemini,prompt:'p'.repeat(300),maxOutputTokens:1000,...change});

test('every step of a longer job is checked against the limits before it is sent',async t=>{
 const {lab}=await fixture(t),id=randomUUID();let sent=0;
 // One step reserves (300/3+50) input and 1000 output tokens: $0.01015. Finished steps count what they used: $0.001.
 const ask=async(input,{beforeSubmit})=>{for(let round=0;round<input.rounds;round++){await beforeSubmit(announce({usage:{inputTokens:0,outputTokens:round*100}}));sent++;}return{model:gemini,usage:{inputTokens:0,outputTokens:input.rounds*100}};};
 await limits(lab,{dayUsd:0.0125});
 await lab.plan({brief:'A road at night',rounds:3},{jobId:id,app:'fluximiere',plan:ask});assert.equal(sent,3);
 const {job}=await lab.jobs.status({id});assert.equal(job.prompt,'A road at night');assert.equal(job.cost.countedUsd,0.003);
 await limits(lab,{dayUsd:0.0145});const second=randomUUID();
 await assert.rejects(lab.plan({brief:'Again',rounds:9},{jobId:second,plan:ask}),e=>e.status===402&&/already sent/i.test(e.message)&&!/Nothing was sent/.test(e.message)&&e.outcome!=='rejected');
 assert.equal(sent,5,'the third step would pass the limit, so it is not sent');
 const stopped=(await lab.jobs.status({id:second})).job;assert.equal(stopped.state,'failed');assert.equal(stopped.cost.countedUsd,0.002);
});
test('a failed answer with known usage counts what it used, and a refused one counts nothing',async t=>{
 const {lab}=await fixture(t),used=randomUUID(),refused=randomUUID();
 const failing=change=>async(input,{beforeSubmit})=>{await beforeSubmit(announce());throw Object.assign(Error('No.'),{status:502,...change});};
 await assert.rejects(lab.plan({intent:'x'},{jobId:used,plan:failing({usage:{inputTokens:0,outputTokens:100}})}));
 await assert.rejects(lab.plan({intent:'x'},{jobId:refused,plan:failing({outcome:'rejected'})}));
 assert.deepEqual((({state,cost})=>[state,cost.countedUsd])((await lab.jobs.status({id:used})).job),['failed',0.001]);
 assert.deepEqual((({state,cost})=>[state,cost.countedUsd])((await lab.jobs.status({id:refused})).job),['rejected',0]);
});
test('a caller that owns the wait can stop a request that was already sent',async t=>{
 const {lab}=await fixture(t),id=randomUUID(),controller=new AbortController();
 const ask=async(input,{beforeSubmit,signal})=>{await beforeSubmit(announce());return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('Stopped.')),{once:true}));};
 const waiting=lab.plan({intent:'x'},{jobId:id,plan:ask,signal:controller.signal,stopWithSignal:true});await until(async()=>(await lab.jobs.status({id})).job);
 controller.abort();await assert.rejects(waiting,/Stopped/);assert.equal((await lab.jobs.status({id})).job.state,'uncertain');
});

function wav(){const b=Buffer.alloc(44+16000);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(16000,40);return 'data:audio/wav;base64,'+b.toString('base64');}
const direction=()=>({planId:'plan1',revision:1,brief:'A runner at sunrise.',song:{assetId:'song1',sourceHash:'a'.repeat(64),duration:1,sampleRate:48000,sampleCount:48000,audioDataUrl:wav()},analysis:{id:'analysis1',revision:1,sourceHash:'a'.repeat(64),confidence:.7,beats:[]},references:[],sections:[{id:'s',startFrame:0,endFrame:24}],shots:['shot0','shot1'].map((id,i)=>({id,sectionId:'s',startFrame:i,endFrame:i+1,narrative:'',camera:'',look:'',prompt:'',referenceIds:[],performance:false})),locks:{},pacing:{}});
const shotPage=(id,done)=>Response.json({model:gemini,choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({treatment:'Hope.',shots:[{id,narrative:'n',camera:'c',look:'l',prompt:'p',referenceIds:[],performance:false,visualPlan:{mode:'references',reason:'r',sceneStrategy:'independent-shot',continuityNotes:'',startPrompt:'',endPrompt:''}}],done})}}],usage:{prompt_tokens:1000,completion_tokens:100}});
const director=reply=>{let calls=0;const service=createMusicVideoDirectorService({fetchImpl:async url=>url.endsWith('/models')?Response.json(catalog):reply(++calls)});return{service,calls:()=>calls};};
test('the music-video director records one job for all of its steps',async t=>{
 const {lab}=await fixture(t),id=randomUUID(),{service,calls}=director(n=>shotPage('shot'+(n-1),n===2));
 const ask=()=>lab.plan(direction(),{jobId:id,app:'fluximiere',connection,plan:service.direct}),result=await ask();
 assert.equal(result.shots.length,2);assert.equal(calls(),2);assert.deepEqual((await ask()).shots,result.shots);assert.equal(calls(),2,'the same request is answered from the record');
 const {job}=await lab.jobs.status({id});assert.equal(job.state,'completed');assert.equal(job.prompt,'A runner at sunrise.');assert.equal(job.model.used,gemini);assert.equal(job.cost.countedUsd,0.004);assert.ok(!JSON.stringify(await lab.jobs.list()).includes('base64'));
});
test('the director stops at a limit, reports a refusal and counts a broken answer',async t=>{
 const {lab}=await fixture(t);let id=randomUUID();await limits(lab,{perRequestUsd:0.01});
 let fake=director(()=>shotPage('shot0',true));await assert.rejects(lab.plan(direction(),{jobId:id,connection,plan:fake.service.direct}),e=>e.status===402&&/Nothing was sent/.test(e.message));assert.equal(fake.calls(),0);
 await limits(lab,{perRequestUsd:0.5});// The attached song is counted as sound, not as thousands of characters of text.
 fake=director(()=>new Response('no',{status:402}));await assert.rejects(lab.plan(direction(),{jobId:id=randomUUID(),connection,plan:fake.service.direct}),e=>e.outcome==='rejected');assert.equal((await lab.jobs.status({id})).job.cost.countedUsd,0);
 fake=director(()=>shotPage('unknown',true));await assert.rejects(lab.plan(direction(),{jobId:id=randomUUID(),connection,plan:fake.service.direct}));assert.equal((await lab.jobs.status({id})).job.cost.countedUsd,0.002);
});
function cutRequest(){const p=createAutoeditPlan();p.music.concept='Fast cuts';p.music.song={assetId:'song',role:'song',hash:'a'.repeat(64),mime:'audio/wav',bytes:100,name:'Track',duration:10,sampleRate:8000,sampleCount:80000};p.music.analysis={sourceHash:'a'.repeat(64),revision:0,sampleRate:8000,sampleCount:80000,duration:10,proxySampleRate:8000,tempoCandidates:[],beats:Array.from({length:20},(_,i)=>({id:'b'+i,sample:i*4000,confidence:.8,manual:false})),changePoints:[],anchors:[],confidence:.8,status:'measured',warnings:[]};p.footage=[{assetId:'video',hash:'b'.repeat(64),mime:'video/webm',bytes:100,name:'Clip',duration:20,width:640,height:360,enabled:true,inPoint:0,outPoint:20,frames:[]}];const plan=buildAutoedit(p);plan.footage[0].frames=[{time:1,...JSON.parse(readFileSync(new URL('../../FluxLab/tests/fixtures/autoedit-frame.json',import.meta.url))),brightness:.5,motion:.2}];return{plan,startIndex:0};}
test('an AutoEdit page is recorded and settled from its usage',async t=>{
 const {lab}=await fixture(t),body=cutRequest(),id=randomUUID();let calls=0;
 const service=createAutoeditService({fetchImpl:async(url,init)=>{if(url.endsWith('/models'))return Response.json(catalog);calls++;const page=JSON.parse(JSON.parse(init.body).messages[1].content[0].text).page;return Response.json({usage:{prompt_tokens:1000,completion_tokens:200},choices:[{finish_reason:'stop',message:{content:JSON.stringify({cuts:page.map(c=>({id:c.id,assetId:'video',sourceIn:0,reason:'Fits'}))})}}]});}});
 const ask=()=>lab.plan(body,{jobId:id,app:'fluximiere',connection,plan:service.edit}),first=await ask();await ask();assert.equal(calls,1);assert.ok(first.cuts.length);
 const {job}=await lab.jobs.status({id});assert.equal(job.prompt,'Fast cuts');assert.equal(job.cost.countedUsd,0.003);
});
test('the FluxMotion and FluxEffects planners announce a request before sending it',async()=>{
 const order=[],generate=async()=>{order.push('sent');return{object:order.length===2?{summary:'Fine',commandsJson:'[]',explanation:'Fine'}:{summary:'Fine',commands:[]},usage:{inputTokens:5,outputTokens:6}};},beforeSubmit=async details=>{order.push(details);};
 const motion=await planWithGateway({intent:'x',context:{},model:claude,apiKey:'k',generate,beforeSubmit});assert.deepEqual(motion.usage,{inputTokens:5,outputTokens:6});
 const scene=await planChange(createProject(randomUUID(),'blank'),'Explain',{assemble:()=>({tokenEstimate:0})},generate,[],undefined,{connection,mode:'explain',beforeSubmit});assert.deepEqual(scene.usage,{inputTokens:5,outputTokens:6});
 assert.deepEqual(order.filter((_,i)=>i%2),['sent','sent']);for(const details of [order[0],order[2]]){assert.equal(details.model,claude);assert.ok(details.prompt.length>1000&&details.maxOutputTokens>=4000);}
 assert.equal(createMotionAI().recorded,true);assert.equal(createMotionAI({planner:async()=>{}}).recorded,false);
 const refused=async()=>{throw Object.assign(Error('no credit'),{statusCode:402});};
 await assert.rejects(planChange(createProject(randomUUID(),'blank'),'Explain',{assemble:()=>({tokenEstimate:0})},refused,[],undefined,{connection,mode:'explain'}),e=>e.outcome==='rejected');
 await assert.rejects(createAIService('fluxoto',{send:refused}).plan({project:(await import('../../Fluxoto/src/model.mjs')).createDemoProject(),intent:'x',mode:'explain',baseFingerprint:'f'},{connection}),e=>e.outcome==='rejected');
});

/** A service that announces itself like the real ones, so a route that forgets the records is noticed. */
const paid=()=>{const made={calls:0,recorded:true,run:async(body,{beforeSubmit}={})=>{assert.equal(body.job,undefined);await beforeSubmit(announce());made.calls++;return{model:gemini,answer:made.calls};}};made.plan=made.direct=made.edit=made.run;made.status=async()=>({available:true});return made;};
async function open(t,server){await new Promise(r=>server.listening?r():server.once('listening',r));t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});return'http://127.0.0.1:'+server.address().port;}
const post=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('every planning route on both servers is recorded, limited and never sent twice',async t=>{
 const {lab}=await fixture(t),{lab:local}=await fixture(t),root=new URL('../../Fluximiere/',import.meta.url),ai=paid(),motion=paid(),direct=paid(),edit=paid(),scene=paid(),localAI=paid();
 const hosted=http.createServer(createHostedHandler({lab,services:{fluxoto:ai,fluxiffects:motion},musicVideo:direct,autoedit:edit,scenePlanner:Object.assign((p,i,m,g,s,signal,options)=>scene.run({},options),{recorded:true})}));hosted.listen(0,'127.0.0.1');
 const base=await open(t,hosted),app=await open(t,await serveApp({appId:'fluximiere',root,port:0,service:local,aiService:localAI,musicVideo:direct,autoedit:edit}));
 const project=createProject(randomUUID(),'blank');
 for(const [url,body,service,records,name] of [[base+'/api/fluxoto/ai/plan',{intent:'a'},ai,lab,'fluxoto'],[base+'/api/fluxiffects/ai/plan',{intent:'a'},motion,lab,'fluxiffects'],[base+'/api/fluximiere/lab/music-video/direct',{brief:'a'},direct,lab,'fluximiere'],[base+'/api/fluxlab/music-video/direct',{brief:'b'},direct,lab,'fluxlab'],[base+'/api/fluximiere/lab/autoedit/edit',{startIndex:0},edit,lab,'fluximiere'],[base+'/api/fluxini/plan',{project,intent:'a'},scene,lab,'fluxini'],
  [app+'/api/ai/plan',{intent:'a'},localAI,local,'fluximiere'],[app+'/api/lab/music-video/direct',{brief:'c'},direct,local,'fluximiere'],[app+'/api/lab/autoedit/edit',{startIndex:16},edit,local,'fluximiere']]){
  const id=randomUUID(),sent={...body,job:{id,approvedAt:new Date().toISOString()}},before=service.calls,first=await post(url,sent),again=await post(url,sent);
  assert.equal(first.status,200,url);assert.equal((await first.json()).answer,(await again.json()).answer);assert.equal(service.calls,before+1,url);
  const {job}=await records.jobs.status({id});assert.equal(job?.app,name,url);assert.ok(job.approval.at);
  await limits(records,{perRequestUsd:0});const refused=await post(url,body),answer=await refused.json();assert.equal(refused.status,402,url);assert.match(answer.error,/limit/);assert.equal(answer.outcome,'rejected');assert.equal(service.calls,before+1);await limits(records,{});
 }
 for(const url of [base+'/api/fluxoto/jobs/cancel',app+'/api/jobs/cancel'])assert.deepEqual(await (await post(url,{id:randomUUID()})).json(),{cancelled:false});
 assert.equal((await post(base+'/api/fluxoto/spending',{dayUsd:1})).status,404,'limits change only in FluxLab');
});
test('a repeat while the first request is still running says so',async t=>{
 const {lab,store}=await fixture(t),{lab:other}={lab:withJobs(createLabService({credential:async()=>'k',fetchImpl:async()=>Response.json(catalog)}),{store:async()=>store})};
 const slow={...paid(),plan:async(body,{beforeSubmit})=>{await beforeSubmit(announce());return new Promise(()=>{});}},id=randomUUID(),server=http.createServer(createHostedHandler({lab:other,services:{fluxoto:slow}}));server.listen(0,'127.0.0.1');const base=await open(t,server);
 lab.plan({intent:'a'},{jobId:id,plan:slow.plan}).catch(()=>{});await until(async()=>(await lab.jobs.status({id})).job);
 // The hosted owner is the shared connection, so give that owner the same unfinished record.
 const response=await post(base+'/api/fluxoto/ai/plan',{intent:'a',job:{id}}),answer=await response.json();assert.equal(response.status,409);assert.equal(answer.pending,true);
});
