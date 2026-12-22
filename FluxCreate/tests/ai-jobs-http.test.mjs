import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {createLabService} from '../../FluxLab/server/service.mjs';
import {serve} from '../../FluxLab/server/index.mjs';
import {createHostedHandler} from '../server/hosted.mjs';
import {openJobStore} from '../server/jobs/store.mjs';
import {withJobs} from '../server/jobs/index.mjs';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const catalog={data:[{id:'test/image',type:'image',modalities:{output:['image']},pricing:{image:'0.5'}}]};
const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const image=id=>({kind:'image',model:'test/image',prompt:'A quiet lake.',job:{id,approvedAt:new Date().toISOString()}});
async function start(t,mode,{gate}={}){
 const calls=[],sent=deferred(),store=await openJobStore({file:':memory:'}),lab=withJobs(createLabService({credential:async()=>'fixture-secret',fetchImpl:async(url,init)=>{if(url.endsWith('/models'))return json(catalog);calls.push(init);sent.resolve();await gate?.promise;return json({data:[{b64_json:png}]});}}),{store:async()=>store});
 let server,base,headers={'content-type':'application/json'};
 if(mode==='local'){server=await serve(0,{service:lab});base=`http://127.0.0.1:${server.address().port}/api`;headers['x-flux-token']=(await (await fetch(base+'/session')).json()).token;}
 else{server=http.createServer(createHostedHandler({lab}));await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}/api/fluxlab`;}
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await store.close();});
 return{calls,sent,base,headers,get:route=>fetch(base+route),post:(route,body,options={})=>fetch(base+route,{method:'POST',headers,body:JSON.stringify(body),...options})};
}
for(const mode of['local','hosted']){
 test(mode+' server: a dropped connection keeps the paid result and a repeat is not charged',async t=>{
  const gate=deferred(),app=await start(t,mode,{gate}),id=randomUUID(),page=new AbortController(),body=image(id),leaving=app.post('/generate',body,{signal:page.signal});
  await app.sent.promise;page.abort();await assert.rejects(leaving);await new Promise(r=>setTimeout(r,50));
  assert.equal((await (await app.post('/jobs/status',{id})).json()).job.state,'submitted');gate.resolve();
  let found;for(let i=0;i<50&&found?.job?.state!=='completed';i++){await new Promise(r=>setTimeout(r,20));found=await (await app.post('/jobs/status',{id})).json();}
  assert.equal(found.job.state,'completed');assert.equal(found.result.images.length,1);
  const repeat=await app.post('/generate',body);assert.equal(repeat.status,200);assert.equal((await repeat.json()).id,found.result.id);assert.equal(app.calls.length,1);
 });
 test(mode+' server: limits and history are readable, changeable and enforced',async t=>{
  const app=await start(t,mode);assert.equal((await (await app.get('/spending')).json()).limits.dayUsd,10);
  const changed=await app.post('/spending',{dayUsd:0.4});assert.equal(changed.status,200);assert.equal((await changed.json()).limits.dayUsd,0.4);
  const refused=await app.post('/generate',image(randomUUID()));assert.equal(refused.status,402);const reason=await refused.json();assert.equal(reason.outcome,'rejected');assert.match(reason.error,/Nothing was sent/);assert.equal(app.calls.length,0);
  await app.post('/spending',{dayUsd:null});await app.post('/generate',image(randomUUID()));await app.post('/generate',image(randomUUID()));
  const first=await (await app.get('/jobs?limit=1')).json();assert.equal(first.jobs.length,1);const second=await (await app.get('/jobs?limit=1&before='+first.next)).json();assert.notEqual(second.jobs[0].id,first.jobs[0].id);assert.equal(second.next,undefined);
  assert.equal((await app.get('/jobs?limit=zero')).status,400);assert.equal((await app.post('/spending',{dayUsd:-1})).status,400);
  assert.deepEqual(await (await app.post('/jobs/cancel',{id:randomUUID()})).json(),{cancelled:false});
 });
 test(mode+' server: another site cannot read history or change limits',async t=>{
  const app=await start(t,mode);for(const [route,init]of[['/jobs',{}],['/spending',{}],['/spending',{method:'POST',headers:app.headers,body:'{"dayUsd":null}'}]]){const response=await fetch(app.base+route,{...init,headers:{...init.headers,origin:'https://attacker.invalid'}});assert.equal(response.status,403);}
  assert.equal((await (await app.get('/spending')).json()).limits.dayUsd,10);
 });
}
test('changing limits on the local server needs the page session token',async t=>{const app=await start(t,'local');assert.equal((await fetch(app.base+'/spending',{method:'POST',headers:{'content-type':'application/json'},body:'{"dayUsd":null}'})).status,403);});
test('the AI helper is recorded under its app and request ID',async t=>{
 const app=await start(t,'hosted'),id=randomUUID();
 const call=()=>fetch(app.base.replace('/fluxlab','/fluxoto')+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream','x-fluxcreate-mcp':'1','mcp-protocol-version':'2025-06-18'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fluxlab_generate',arguments:{kind:'image',model:'test/image',prompt:'A quiet lake.'},_meta:{'fluxcreate/requestId':id}}})});
 const response=await call();assert.equal(response.status,200);assert.doesNotMatch(await response.text(),/"isError":true/);
 const {job}=await (await app.post('/jobs/status',{id})).json();assert.equal(job.app,'fluxoto');assert.equal(job.approval,undefined);assert.equal(app.calls.length,1);
});
test('hosted: a result close to the service limit still arrives and can be recovered with its job details',async t=>{
 const prompt='A quiet lake. '.repeat(800).trim(),text='x'.repeat(4*1024*1024-prompt.length-1000),lab={jobs:{status:async()=>({job:{state:'completed',prompt},result:{kind:'text',text,prompt}})},generate:async()=>({kind:'text',text,prompt,aiRecord:{model:'test/text'},warnings:['w'.repeat(1000)]})};
 const server=http.createServer(createHostedHandler({lab}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
 for(const route of['/generate','/jobs/status']){const response=await fetch(`http://127.0.0.1:${server.address().port}/api/fluxlab${route}`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(response.status,200,route);const value=await response.json();assert.equal((value.result||value).text.length,text.length);}
});
