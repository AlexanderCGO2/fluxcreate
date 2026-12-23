import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import fs,{mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {createLabService} from '../../FluxLab/server/service.mjs';
import {createAIService as createMotionAI} from '../../Fluxiffects/server/ai-service.mjs';
import {modelStatus} from '../../Haidini/server/planner.mjs';
import {serve as serveLab} from '../../FluxLab/server/index.mjs';
import {openJobStore} from '../server/jobs/store.mjs';
import {withJobs} from '../server/jobs/index.mjs';
import {createHostedHandler} from '../server/hosted.mjs';
import {serveApp} from '../server/index.mjs';
import {connectionStatus} from '../server/ai.mjs';
import {readAISwitch,setAISwitch} from '../server/ai-switch.mjs';

const model='anthropic/claude-sonnet-5',catalog={data:[{id:model,type:'language',modalities:{output:['text']},pricing:{input:'0.000001',output:'0.00001'}}]};
const connection={apiKey:'fixture-secret',available:true,mode:'personal',scopeId:'a',model};
const folder=mkdtempSync(path.join(os.tmpdir(),'flux-switch-'));test.after(()=>rmSync(folder,{recursive:true,force:true}));
let files=0;
/** Every test gets its own switch, never the one on this computer. */
function ownSwitch(t){const file=path.join(folder,'off-'+ ++files);process.env.FLUXCREATE_AI_SWITCH_FILE=file;t.after(()=>{delete process.env.FLUXCREATE_AI_SWITCH_FILE;delete process.env.FLUXCREATE_AI;});return file;}
async function fixture(t,options={}){
 ownSwitch(t);let paid=0;const store=await openJobStore({file:':memory:'});t.after(()=>store.close());
 const fetchImpl=async(url,init)=>{if(init?.method!=='POST')return Response.json(catalog);paid++;return Response.json({content:[{type:'text',text:'Hello'}],choices:[{message:{content:'Hello'}}],usage:{prompt_tokens:5,completion_tokens:5}});};
 return{store,paid:()=>paid,lab:withJobs(createLabService({credential:async()=>'fixture-secret',fetchImpl}),{store:async()=>store,...options})};
}
const text=()=>({kind:'text',model,prompt:'Say hello',maxOutputTokens:200});
const off=e=>e.status===403&&e.code==='AI_OFF'&&e.outcome==='rejected'&&/turned off/.test(e.message);
const listen=async(t,handler)=>{const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});return'http://127.0.0.1:'+server.address().port;};
const post=(url,body,headers={})=>fetch(url,{method:'POST',headers:{origin:new URL(url).origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});

test('AI is on until someone turns it off, and a switch that cannot be read counts as off',async t=>{
 ownSwitch(t);assert.deepEqual(readAISwitch(),{on:true,scope:'computer',locked:false});
 await setAISwitch(false);assert.equal(readAISwitch().on,false);await setAISwitch(false);await setAISwitch(true);await setAISwitch(true);assert.equal(readAISwitch().on,true);
 // Windows and Linux report unreadable paths differently, so the refusal itself is supplied here.
 const real=fs.statSync,refuse=code=>{fs.statSync=()=>{throw Object.assign(Error(code),{code});};syncBuiltinESMExports();};
 try{refuse('EPERM');assert.equal(readAISwitch().on,false);refuse('ENOENT');assert.equal(readAISwitch().on,true);}finally{fs.statSync=real;syncBuiltinESMExports();}
});
test('nothing is sent or recorded while AI is off, for every kind of request',async t=>{
 const {lab,paid}=await fixture(t);await setAISwitch(false);
 const requests=[()=>lab.generate(text(),{connection}),()=>lab.editImage({},{connection}),()=>lab.generateAudio({},{connection}),()=>lab.generateMusic({},{connection}),()=>lab.startVideo({},{connection}),()=>lab.plan({intent:'x'},{connection,plan:async()=>assert.fail('The planner must not run.')})];
 for(const request of requests)await assert.rejects(request(),off);
 assert.equal(paid(),0);assert.deepEqual((await lab.jobs.list()).jobs,[]);
 await setAISwitch(true);assert.equal((await lab.generate(text(),{connection})).text,'Hello');assert.equal(paid(),1);
});
test('a finished result can still be collected while AI is off, without a second request',async t=>{
 const {lab,paid}=await fixture(t),id=randomUUID();await lab.generate(text(),{connection,jobId:id});await setAISwitch(false);
 assert.equal((await lab.generate(text(),{connection,jobId:id})).text,'Hello');assert.equal(paid(),1);assert.equal((await lab.jobs.status({id})).job.state,'completed');
});
test('turning AI off during a longer job stops its next step and keeps the finished ones counted',async t=>{
 const {lab}=await fixture(t),id=randomUUID();let sent=0;
 const ask=async(input,{beforeSubmit})=>{for(let round=0;round<3;round++){await beforeSubmit({model,prompt:'p',maxOutputTokens:100,usage:{inputTokens:0,outputTokens:round*100}});sent++;if(round===0)await setAISwitch(false);}return{model};};
 await assert.rejects(lab.plan({intent:'x'},{jobId:id,plan:ask}),e=>e.code==='AI_OFF'&&e.outcome==='uncertain'&&/next step was not sent/.test(e.message));
 assert.equal(sent,1);const {job}=await lab.jobs.status({id});assert.equal(job.state,'failed');assert.equal(job.cost.countedUsd,0.001);
});
test('every studio reports why AI is unavailable, even with a working key',async t=>{
 const {lab}=await fixture(t);await setAISwitch(false);
 for(const status of [await lab.status(connection),await lab.musicStatus(connection),await connectionStatus(connection),await createMotionAI().status(connection),modelStatus(connection)]){assert.equal(status.available,false);assert.match(status.reason,/turned off/);}
 await setAISwitch(true);assert.equal((await lab.status(connection)).available,true);assert.equal((await connectionStatus(connection)).available,true);assert.equal(modelStatus(connection).available,true);
});
test('one local switch reaches every local studio and is only changed from the studio itself',async t=>{
 const {lab,paid}=await fixture(t),root=path.join(folder,'app');mkdirSync(path.join(root,'dist'),{recursive:true});
 const studio=await serveApp({appId:'fluxoto',root,port:0,service:lab}),flux=await serveLab(0,{service:lab});t.after(()=>{for(const s of [studio,flux]){s.closeAllConnections();s.close();}});
 const a='http://127.0.0.1:'+studio.address().port,b='http://127.0.0.1:'+flux.address().port;
 assert.deepEqual(await (await fetch(a+'/api/settings/ai')).json(),{on:true,scope:'computer',locked:false});
 assert.equal((await post(a+'/api/settings/ai',{on:false},{origin:'https://elsewhere.invalid'})).status,403);assert.equal((await post(a+'/api/settings/ai',{on:'no'})).status,400);assert.equal(readAISwitch().on,true);
 const answer=await post(a+'/api/settings/ai',{on:false});assert.equal(answer.status,200);assert.equal((await answer.json()).on,false);
 assert.equal((await (await fetch(b+'/api/settings/ai')).json()).on,false);
 const {token}=await (await fetch(b+'/api/session')).json(),refused=await post(b+'/api/generate',text(),{'x-flux-token':token});assert.equal(refused.status,403);assert.match((await refused.json()).error,/turned off/);assert.equal(paid(),0);
});
test('the hosted switch belongs to one browser, also covers connected tools there, and survives a new key',async t=>{
 const {lab,paid}=await fixture(t,{hosted:true}),url=await listen(t,createHostedHandler({lab})),headers={origin:url.replace('http:','https:')};
 const answer=await post(url+'/api/fluxoto/settings/ai',{on:false},headers),cookie=answer.headers.get('set-cookie');assert.deepEqual(await answer.json(),{on:false,scope:'browser',locked:false});
 assert.match(cookie,/^__Host-fluxcreate_ai=off; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=\d+$/);const mine={cookie:cookie.split(';')[0],origin:url};
 const refused=await post(url+'/api/fluxlab/generate',text(),mine);assert.equal(refused.status,403);assert.match((await refused.json()).error,/turned off/);
 assert.equal((await (await fetch(url+'/api/fluxlab/status',{headers:mine})).json()).available,false);assert.equal((await (await fetch(url+'/api/fluxini/status',{headers:mine})).json()).model.available,false);
 const tool=await (await post(url+'/api/fluxlab/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fluxlab_generate',arguments:text()}},{...mine,accept:'application/json, text/event-stream'})).text();assert.ok(!/Hello/.test(tool));assert.equal(paid(),0);
 assert.equal(readAISwitch().on,true,'this server and other browsers are not changed');
 assert.equal((await post(url+'/api/fluxlab/generate',text(),{origin:url})).status,200);assert.equal(paid(),1);
 const again=await post(url+'/api/fluxoto/settings/ai',{on:true},{...mine,...headers});assert.match(again.headers.get('set-cookie'),/Max-Age=0/);
});
test('the owner of a server can turn AI off for everyone, and nobody can turn it back on in the browser',async t=>{
 const {lab,paid}=await fixture(t,{hosted:true}),url=await listen(t,createHostedHandler({lab}));process.env.FLUXCREATE_AI='off';
 assert.deepEqual(await (await fetch(url+'/api/fluxoto/settings/ai')).json(),{on:false,scope:'server',locked:true});
 assert.equal((await post(url+'/api/fluxoto/settings/ai',{on:true},{origin:url.replace('http:','https:')})).status,409);
 assert.equal((await post(url+'/api/fluxlab/generate',text())).status,403);assert.equal(paid(),0);
});
