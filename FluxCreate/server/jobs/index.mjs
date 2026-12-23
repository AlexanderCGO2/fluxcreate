import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createLabService,LabError} from '../../../FluxLab/server/service.mjs';
import {estimateCost,usageCost,formatUsd} from '../../shared/ai-cost.mjs';
import {cloudflareFor} from '../cloudflare-connection.mjs';
import {AI_OFF,offStatus,readAISwitch} from '../ai-switch.mjs';
import {openJobStore} from './store.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RESULT_TTL=7*86400000,LOST_AFTER=10*60000,MAX_LIMIT_USD=10000;
const LIMIT_FIELDS={perRequestUsd:'perRequest',dayUsd:'day',monthUsd:'month'};
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const sha=value=>createHash('sha256').update(value).digest('hex');
const canonical=value=>Array.isArray(value)?value.map(canonical):plain(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const usd=micros=>micros===null?null:micros/1e6;
const refuse=(message,status,outcome)=>Object.assign(new LabError(message,status),{outcome});
const refuseOff=started=>Object.assign(refuse(started?'AI was turned off, so the next step was not sent. The steps already sent stay counted.':AI_OFF+' This request was not sent.',403,started?'uncertain':'rejected'),{code:'AI_OFF'});
const operationOf=method=>({editImage:'edit',plan:'plan'})[method]||'generate';
const gatewayName=result=>result.routing?.gateway||(result.gateway==='cloudflare'?'Cloudflare AI Gateway':'Vercel AI Gateway');

/** A person's approval is recorded only when the browser reported a believable moment. */
function approvalTime(value,now){const at=typeof value==='string'&&value.length<=40?Date.parse(value):NaN;return Number.isFinite(at)&&at<=now+5*60000&&at>=now-RESULT_TTL?new Date(at).toISOString():undefined;}
function recordOf({model,provider,gateway,operation,createdAt,requestId,approvedAt}){return{version:1,model,provider:provider||model.split('/')[0],gateway,operation,createdAt,requestId,...(approvedAt?{approval:{kind:'person',at:approvedAt,scope:'one-request'}}:{})};}
function outputsOf(result){
 const media=[...(result.images||[]),...(result.audios||[])].filter(item=>typeof item.src==='string').map(item=>{const bytes=Buffer.from(item.src.slice(item.src.indexOf(',')+1),'base64');return{id:item.id,mimeType:item.mimeType,bytes:bytes.length,sha256:sha(bytes)};});
 return result.text?[...media,{id:'text',mimeType:'text/plain',bytes:Buffer.byteLength(result.text),sha256:sha(result.text)}]:media;
}

/**
 * Wrap the generation service so every paid request is recorded before it is sent.
 * A job ID is sent to a provider at most once. Leaving the page does not stop a
 * request that was already sent; its result is kept for seven days.
 */
export function withJobs(lab,{store,now=()=>Date.now(),hosted=false,durable=true,markResult,keepAlive=()=>{}}={}){
 const active=new Map();
 const opened=async()=>{try{return await store();}catch{throw refuse('The AI job history could not be opened. Nothing was sent.',503,'rejected');}};
 const guarded=async work=>{const db=await opened();try{return await work(db);}catch(error){if(error instanceof LabError)throw error;throw refuse('The AI job history is unavailable. Try again shortly.',503,'rejected');}};
 function ownerOf(connection,kind){
  if(!hosted)return'local';
  const cloudflare=kind==='music'?cloudflareFor(connection):undefined;if(cloudflare?.mode==='personal')return'cloudflare:'+cloudflare.scopeId;
  return connection?.mode==='personal'?'gateway:'+connection.scopeId:'suite';
 }
 const publicJob=job=>({id:job.id,state:job.state,...job.record,cost:{countedUsd:usd(job.micros),basis:job.record.cost?.basis||'assumed'}});
 /** A request nobody is waiting for any more may or may not have been billed. */
 async function current(db,owner,id){
  const job=await db.get(owner,id,now());if(!job||job.state!=='submitted'||active.has(owner+':'+id)||now()-job.created<LOST_AFTER)return job;
  await db.settle({owner,id,state:'uncertain',record:{error:'The server stopped before the provider answered.'}});return db.get(owner,id,now());
 }
 function replay(job,fingerprint){
  if(job.fingerprint!==fingerprint)throw refuse('This request ID already belongs to a different request. Start a new one.',409,job.state==='rejected'?'rejected':'uncertain');
  if(job.result)return job.result;
  if(job.state==='completed')throw refuse('This request finished, but its stored result has expired. It was not sent again.',410,'uncertain');
  if(job.state==='rejected')throw refuse('The provider refused this request, so it was not charged. Start a new request to try again.',409,'rejected');
  if(job.state==='submitted')throw Object.assign(refuse('This request was already sent and is still being processed. It was not sent again.',409,'uncertain'),{pending:true});
  throw refuse('This request was already sent and may have been charged. It will not be sent again.',409,'uncertain');
 }
 function refuseLimit({blocked,limits,spent},estimate,started){
  const cost=(estimate.basis==='assumed'?'This model has no published price, so it is counted as ':'This request could cost up to ')+formatUsd(estimate.usd);
  const reason=blocked==='perRequest'?`above your ${formatUsd(usd(limits.perRequest))} limit for one request`:blocked==='day'?`and ${formatUsd(usd(spent.day))} of your ${formatUsd(usd(limits.day))} limit for 24 hours is already used`:`and ${formatUsd(usd(spent.month))} of your ${formatUsd(usd(limits.month))} limit for 30 days is already used`;
  return refuse(`${cost}, ${reason}. ${started?'The next step was not sent. The steps already sent stay counted.':'Nothing was sent.'} You can change limits in FluxLab under Spending.`,402,started?'uncertain':'rejected');
 }
 async function saved(db,change){for(const wait of [0,150,600]){if(wait)await new Promise(resolve=>setTimeout(resolve,wait));try{await db.settle(change);return true;}catch{}}return false;}

 function run(method,kind,body,options={}){
  if(!plain(body))return lab[method](body,options);
  const {job:envelope,...input}=body;
  if(envelope!==undefined&&(!plain(envelope)||Object.keys(envelope).some(key=>!['id','approvedAt'].includes(key))||envelope.id!==undefined&&!UUID.test(envelope.id)))return Promise.reject(refuse('Include a valid AI job ID.',400,'rejected'));
  const {signal,connection,app='fluxlab',jobId,stopWithSignal=false}=options,given=[input.requestId,envelope?.id,jobId].find(value=>typeof value==='string'&&UUID.test(value));
  const id=(given||randomUUID()).toLowerCase(),owner=ownerOf(connection,kind||input.kind),key=owner+':'+id,fingerprint=sha(JSON.stringify([method,canonical(input)]));
  const running=active.get(key);
  if(running)return running.fingerprint===fingerprint?running.promise.then(structuredClone):Promise.reject(refuse('This request ID already belongs to a different request. Start a new one.',409,'uncertain'));
  const controller=new AbortController(),task={fingerprint,controller,submitted:false};
  // Before sending, leaving the page still cancels. Afterwards the money may be spent, so the job continues,
  // unless the caller is a program that owns the wait and asked to stop with its own signal.
  const leave=()=>{if(!task.submitted||stopWithSignal)controller.abort();};if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',leave,{once:true});
  task.promise=perform().finally(()=>{active.delete(key);signal?.removeEventListener('abort',leave);});active.set(key,task);keepAlive(task.promise.catch(()=>{}));return task.promise.then(structuredClone);

  async function perform(){
   const db=await opened(),known=await guarded(()=>current(db,owner,id));if(known)return replay(known,fingerprint);if(!readAISwitch().on)throw refuseOff();
   const approvedAt=approvalTime(envelope?.approvedAt,now());let claiming,refusal,existing,model,held=0;
   const beforeSubmit=details=>claiming=(async()=>{
    model=details.model;const request=details.request,estimate=estimateCost({...request,kind:kind||request.kind,...(details.sent?{prompt:details.sent}:{})},model);
    if(task.submitted)return nextStep(details,estimate);if(!readAISwitch().on)throw refusal=refuseOff();
    const {prompt,model:requested,kind:_kind,image:_image,requestId:_id,expectedConnectionScope:_scope,...settings}=request;
    const record={app,kind:kind||request.kind,operation:operationOf(method),model:{requested},prompt,settings,createdAt:new Date(now()).toISOString(),cost:{basis:estimate.basis},...(approvedAt?{approval:{kind:'person',at:approvedAt,scope:'one-request'}}:{}),...(input.referenceImage||input.image?{sourceSha256:sha(input.referenceImage||input.image)}:{})};
    let claim;try{claim=await db.claim({owner,id,fingerprint,record,micros:Math.ceil(estimate.usd*1e6),now:now()});}catch{throw refusal=refuse('This request could not be recorded. Nothing was sent.',503,'rejected');}
    if(claim.existing){existing=claim.existing;throw refusal=refuse('This request was already sent.',409,'uncertain');}
    if(claim.blocked)throw refusal=refuseLimit(claim,estimate);
    task.submitted=true;held=Math.ceil(estimate.usd*1e6);
   })();
   /** A job may need several provider requests. Finished steps count what they used; the next one is reserved on top. */
   async function nextStep({usage},estimate){
    const used=usageCost(usage,model),spent=used===undefined?held:Math.round(used*1e6),micros=spent+Math.ceil(estimate.usd*1e6);
    if(!readAISwitch().on){held=spent;throw refusal=refuseOff(true);}
    let check;try{check=await db.reserve({owner,id,micros,now:now()});}catch{throw refusal=refuse('The next step could not be recorded, so it was not sent. The steps already sent stay counted.',503,'uncertain');}
    if(check.blocked){held=spent;throw refusal=refuseLimit(check,{...estimate,usd:usd(micros)},true);}held=micros;
   }
   let result;
   try{result=await (options.call?options.call(input,{connection,signal:controller.signal,beforeSubmit,approvedAt}):lab[method](input,{connection,signal:controller.signal,beforeSubmit,approvedAt}));}
   catch(error){
    await claiming?.catch(()=>{});if(existing)return replay(existing,fingerprint);
    if(refusal){if(task.submitted)await saved(db,{owner,id,state:'failed',micros:held,record:{error:refusal.message.slice(0,500),completedAt:new Date(now()).toISOString()}});throw refusal;}
    const failure=error instanceof Error?error:new LabError('The AI request failed.',502);
    if(!task.submitted){failure.outcome='rejected';throw failure;}
    failure.outcome=failure.outcome==='rejected'?'rejected':'uncertain';
    // A provider that answered was paid for what it used, even when the answer could not be accepted.
    const paid=failure.outcome==='rejected'?undefined:usageCost(failure.usage,model);
    await saved(db,{owner,id,state:paid===undefined?failure.outcome:'failed',record:{error:String(failure.message).slice(0,500),completedAt:new Date(now()).toISOString(),...(paid===undefined?{}:{cost:{basis:'usage'}})},...(failure.outcome==='rejected'?{micros:0}:paid===undefined?{}:{micros:Math.round(paid*1e6)})});throw failure;
   }
   const time=now(),completedAt=new Date(time).toISOString(),expires=time+RESULT_TTL;
   if(method==='startVideo'){if(!await saved(db,{owner,id,state:'running',record:{resultUntil:new Date(expires).toISOString()},result,expires}))result={...result,warnings:[...(result.warnings||[]),'This video job could not be saved in your history. Keep this page open until it finishes.']};return result;}
   const gateway=gatewayName(result),provider=result.routing?.provider||result.provider||result.model.split('/')[0],used=result.kind==='text'&&!result.routing?.attempts?.some(item=>item.outcome!=='completed')?usageCost(result.usage,model):undefined;
   result={...result,aiRecord:recordOf({model:result.model,provider,gateway,operation:operationOf(method),createdAt:completedAt,requestId:id,approvedAt})};
   if(markResult)try{result=await markResult(result);}catch{result={...result,credentials:{version:1,status:'unmarked',reason:'failed'}};}
   const record={model:{requested:input.model||result.model,used:result.model},provider,gateway,completedAt,resultUntil:new Date(expires).toISOString(),outputs:outputsOf(result),...(result.credentials?{credentials:result.credentials}:{}),...(used===undefined?{}:{cost:{basis:'usage'}})};
   if(!await saved(db,{owner,id,state:'completed',record,result,expires,...(used===undefined?{}:{micros:Math.round(used*1e6)})}))result={...result,warnings:[...(result.warnings||[]),'This result could not be saved in your job history. Download it before leaving.']};
   return result;
  }
 }
 async function settleVideo(ticket,update,connection){
  const {requestId}=await lab.readVideoTicket({ticket},{connection}),db=await store(),failed=update.status==='error',record=failed?{error:update.error,completedAt:new Date(now()).toISOString()}:{model:{requested:update.result.model,used:update.result.model},provider:update.result.model.split('/')[0],gateway:'Vercel AI Gateway',completedAt:new Date(now()).toISOString()};
  await db.settle({owner:ownerOf(connection,'video'),id:requestId,state:failed?'failed':'completed',record});
 }
 async function videoRecord(token,connection){
  const ticket=await lab.readVideoTicket({ticket:token},{connection}),job=await store().then(db=>db.get(ownerOf(connection,'video'),ticket.requestId,now())).catch(()=>undefined);
  return recordOf({model:ticket.model,gateway:'Vercel AI Gateway',operation:'generate',createdAt:job?.record.completedAt||ticket.createdAt,requestId:ticket.requestId,approvedAt:job?.record.approval?.at||ticket.approvedAt});
 }
 const jobs={
  async status(body,{connection}={}){
   if(!plain(body)||typeof body.id!=='string'||!UUID.test(body.id))throw refuse('Include a valid AI job ID.',400);
   const id=body.id.toLowerCase();return guarded(async db=>{for(const owner of ownersOf(connection)){const job=await current(db,owner,id);if(job)return{job:publicJob(job),...(job.result?{result:job.result}:{}),...info};}return{job:null,...info};});
  },
  async list({limit=50,before}={},{connection}={}){
   if(!Number.isInteger(limit)||limit<1||limit>100||before!==undefined&&!/^\d{1,16}\.[0-9a-f-]{36}$/i.test(before))throw refuse('Ask for a valid page of the job history.',400);
   const cursor=before?{created:Number(before.split('.')[0]),id:before.split('.')[1]}:undefined;
   return guarded(async db=>{const pages=[];for(const owner of ownersOf(connection))pages.push(...await db.list(owner,{limit:limit+1,before:cursor}));pages.sort((a,b)=>b.created-a.created||(a.id<b.id?1:-1));const page=pages.slice(0,limit),last=page.at(-1);return{jobs:page.map(publicJob),...(pages.length>limit?{next:last.created+'.'+last.id}:{}),...info};});
  },
  /** Stops waiting only in the server process that holds the request. The provider may still charge. */
  async cancel(body,{connection}={}){
   if(!plain(body)||typeof body.id!=='string'||!UUID.test(body.id))throw refuse('Include a valid AI job ID.',400);
   const task=ownersOf(connection).map(owner=>active.get(owner+':'+body.id.toLowerCase())).find(Boolean);task?.controller.abort();return{cancelled:!!task};
  },
  async spending({connection}={}){return guarded(async db=>{
   const {limits,spent}=await db.spending(ownerOf(connection),now());return{limits:Object.fromEntries(Object.entries(LIMIT_FIELDS).map(([field,name])=>[field,usd(limits[name])])),used:{dayUsd:usd(spent.day),monthUsd:usd(spent.month)},...info};
  });},
  async setLimits(body,{connection}={}){
   if(!plain(body)||!Object.keys(body).length||Object.entries(body).some(([field,value])=>!LIMIT_FIELDS[field]||value!==null&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>MAX_LIMIT_USD)))throw refuse('Set each limit between $0 and $10,000, or leave it empty for no limit.',400);
   await guarded(async db=>{for(const owner of ownersOf(connection)){const {limits}=await db.spending(owner,now());for(const [field,value]of Object.entries(body))limits[LIMIT_FIELDS[field]]=value===null?null:Math.round(value*1e6);await db.setLimits(owner,limits);}});return jobs.spending({connection});
  },
 };
 const info={durable,storage:!durable?'temporary':hosted?'database':'computer'};
 function ownersOf(connection){return[...new Set([ownerOf(connection),ownerOf(connection,'music')])];}
 /** Record and limit a planner that talks to the provider itself. It must announce every request through
  * beforeSubmit: the model, the text sent, the allowed output, tokens for attached media, and usage so far. */
 const plan=(body,{plan:ask,...options}={})=>run('plan','text',body,{...options,call:async(input,given)=>{
  let sent;const title=String(input.intent||input.brief||input.plan?.music?.concept||'Planning request').slice(0,2000);
  const answer=await ask(input,{...given,beforeSubmit:async({model:id,prompt,maxOutputTokens,mediaTokens,usage})=>{
   // Without a catalog there is no price, so the request is counted at the assumed amount.
   const {models}=await lab.models({signal:given.signal}).catch(()=>({models:[]}));sent=id;
   await given.beforeSubmit({request:{kind:'text',model:id,prompt:title,maxOutputTokens,...(mediaTokens?{mediaTokens}:{})},sent:prompt,model:models.find(item=>item.id===id),usage});
  }});
  return{...answer,kind:'text',model:answer.routing?.model||sent};
 }});
 return{...lab,jobs,plan,
  status:async connection=>({...await lab.status(connection),...offStatus()}),
  musicStatus:async connection=>{const all=await lab.musicStatus(connection),{duplicateProtectionHours:_hours,...status}=all;return{...(durable?{...status,duplicateProtection:'durable'}:all),...offStatus()};},
  generate:(body,options)=>run('generate',undefined,body,options),editImage:(body,options)=>run('editImage','image',body,options),
  generateAudio:(body,options)=>run('generateAudio','audio',body,options),generateMusic:(body,options)=>run('generateMusic','music',body,options),startVideo:(body,options)=>run('startVideo','video',body,options),
  async videoStatus(body,options={}){const update=await lab.videoStatus(body,options);if(update.status==='pending')return update;await settleVideo(body.ticket,update,options.connection).catch(()=>{});return update.status==='completed'?{...update,result:{...update.result,aiRecord:await videoRecord(body.ticket,options.connection)}}:update;},
  async videoContent(body,options={}){
   const media=await lab.videoContent(body,options);return{...media,aiRecord:await videoRecord(body.ticket,options.connection)};
  }};
}

const stores=new Map();
/** Open on first paid use, once per process. A failed opening is tried again next time. */
function sharedStore(target){const key=target.url||target.file;let opening=stores.get(key);if(!opening){opening=openJobStore(target);stores.set(key,opening);opening.catch(()=>stores.delete(key));}return opening;}
export function createJobLab({hosted=false,lab=createLabService(),env=process.env,...options}={}){
 const url=env.FLUXCREATE_DATABASE_URL,file=env.FLUXCREATE_JOBS_FILE||fileURLToPath(new URL('../../.data/ai-jobs.sqlite',import.meta.url));
 // A cloud function has no lasting disk. Without a database its records live only as long as the instance.
 const target=url?{url}:hosted?{file:':memory:'}:{file};
 return withJobs(lab,{store:()=>sharedStore(target),hosted,durable:!!url||!hosted,...options});
}

/** Ask a planning service through the job records. An injected test service that pays nobody is called directly. */
export function askRecorded(lab,{recorded,ask,app},body,options={}){
 if(recorded&&lab.plan)return lab.plan(body,{...options,app,plan:ask});
 const {job:_job,...input}=body;return ask(input,options);
}
