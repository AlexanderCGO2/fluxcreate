import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
import {imageHeader} from './image-header.mjs';
import {MAX_VIDEO_BYTES,fetchPublicVideo,publicVideoURL,videoSignature} from './video-media.mjs';

const ENDPOINT='https://ai-gateway.vercel.sh/v4/ai/video-model',MODEL=/^[a-z0-9][a-z0-9._-]{0,79}\/[a-z0-9][a-z0-9._:-]{0,160}$/i,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,TTL=7*86400000;
// AI Gateway documents a 300 KiB limit for a start request. The photo has to fit in it together with the prompt.
export const VIDEO_START_BYTES=300*1024,VIDEO_IMAGE_CHARS=240000;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
// Wire format matches Vercel's GatewayVideoModel v4 doStart/doStatus implementation:
// https://github.com/vercel/ai/blob/main/packages/gateway/src/gateway-video-model.ts
export function videoModelOptions(model){
 const raw=model.video_capabilities;if(model.type!=='video'||!Array.isArray(raw?.supported_operations))return null;
 // A starting photo travels inside the request, so models that only fetch web addresses are left out.
 const sources=raw.input_limits?.image?.supported_sources,textToVideo=raw.supported_operations.includes('text-to-video'),imageToVideo=raw.supported_operations.includes('image-to-video')&&(!Array.isArray(sources)||sources.includes('base64'));if(!textToVideo&&!imageToVideo)return null;
 const durations=[...new Set((Array.isArray(raw.supported_durations_seconds)?raw.supported_durations_seconds:[]).filter(n=>Number.isFinite(n)&&n>=1&&n<=60))].slice(0,60).sort((a,b)=>a-b),aspectRatios=[...new Set((Array.isArray(raw.supported_aspect_ratios)?raw.supported_aspect_ratios:[]).filter(s=>typeof s==='string'&&/^\d{1,2}:\d{1,2}$/.test(s)&&s.split(':').every(n=>Number(n)>0)))].slice(0,30),limit=raw.input_limits?.text?.max_chars;
 return {textToVideo,imageToVideo,durations,aspectRatios,maxPromptChars:Number.isInteger(limit)&&limit>0?Math.min(limit,12000):12000};
}
export function createVideoService({fetchImpl,credential,snapshotConnection,models,controlled,boundedJSON,providerFailure,refused,fail,now,fetchMedia=fetchPublicVideo}){
 const requests=new Map();
 function validate(body){
  if(!plain(body)||Object.keys(body).some(k=>!['kind','model','prompt','requestId','duration','aspectRatio','image'].includes(k)))fail('Include only the video model, prompt, request ID, duration, aspect ratio and starting photo.');
  if(body.kind!=='video'||typeof body.model!=='string'||!MODEL.test(body.model))fail('Choose a text-to-video model from the live catalog.');
  if(typeof body.prompt!=='string'||!body.prompt.trim()||body.prompt.length>12000)fail('Describe your video in 1–12,000 characters.');
  if(typeof body.requestId!=='string'||!UUID.test(body.requestId))fail('A unique request ID is required to prevent duplicate video generations.');
  if(body.duration!==undefined&&(!Number.isFinite(body.duration)||body.duration<1||body.duration>60))fail('Choose a video duration between 1 and 60 seconds.');
  if(body.aspectRatio!==undefined&&(typeof body.aspectRatio!=='string'||!/^\d{1,2}:\d{1,2}$/.test(body.aspectRatio)||!body.aspectRatio.split(':').every(n=>Number(n)>0)))fail('Choose a supported video aspect ratio.');
  if(body.image!==undefined){
   if(typeof body.image!=='string'||body.image.length>VIDEO_IMAGE_CHARS||!/^data:image\/(?:jpeg|png);base64,[a-z0-9+/]+={0,2}$/i.test(body.image))fail('Use one JPEG or PNG starting photo of at most 240,000 encoded characters.');
   const encoded=body.image.slice(body.image.indexOf(',')+1);let header;try{header=imageHeader(Buffer.from(encoded,'base64'));}catch{fail('The starting photo is invalid.');}if(!body.image.toLowerCase().startsWith('data:'+header.mimeType+';'))fail('The starting photo does not match its file type.');
  }
  return {kind:'video',model:body.model,prompt:body.prompt.trim(),requestId:body.requestId.toLowerCase(),...(body.duration===undefined?{}:{duration:body.duration}),...(body.aspectRatio===undefined?{}:{aspectRatio:body.aspectRatio}),...(body.image===undefined?{}:{image:body.image})};
 }
 async function keyFor(connection){let key;try{key=await credential(connection);}catch{fail('The existing Flux connection is unavailable. Check its settings in FluxEffects.',503);}if(!key)fail('Connect FluxEffects to AI Gateway before generating.',503);return key;}
 const signature=(key,value)=>createHmac('sha256',createHmac('sha256',key).update('fluxlab-video-ticket-v1').digest()).update(value).digest();
 function sign(key,value){const body=Buffer.from(JSON.stringify(value)).toString('base64url');return body+'.'+signature(key,body).toString('base64url');}
 function verify(key,ticket,kind){
  if(typeof ticket!=='string'||ticket.length>70000||!/^[-_a-z0-9]+\.[-_a-z0-9]{43}$/i.test(ticket))fail('This video ticket is invalid.',400);
  const [encoded,mac]=ticket.split('.'),expected=signature(key,encoded),actual=Buffer.from(mac,'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))fail('This video ticket is invalid or belongs to another connection.',403);
  let data;try{data=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));}catch{fail('This video ticket is invalid.');}
  if(data.v!==1||data.kind!==kind||!Number.isFinite(data.expires)||data.expires<now())fail('This video ticket has expired. Download finished videos within seven days.',410);
  if(!MODEL.test(data.model)||typeof data.job!=='string'||!/^job_[a-z0-9_-]{1,180}$/i.test(data.job)||!UUID.test(data.requestId))fail('This video ticket is invalid.');return data;
 }
 function ticketBody(body){if(!plain(body)||Object.keys(body).some(k=>k!=='ticket'))fail('Include only the video ticket.');return body.ticket;}
 const safeWarnings=raw=>Array.isArray(raw)&&raw.length?['The provider adjusted or ignored one or more optional video settings.']:[];
 async function call(route,body,key,model,signal,requestId){
  const response=await fetchImpl(`${ENDPOINT}/${route}`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${key}`,'ai-gateway-protocol-version':'0.0.1','ai-gateway-auth-method':'api-key','ai-video-model-specification-version':'4','ai-model-id':model,...(requestId?{'idempotency-key':`fluxlab-video-${requestId}`}:{})},body:JSON.stringify(body),signal,redirect:'error'});
  if(!response.ok){await refused(response);if(response.status===404||response.status===410)fail('This video job or its retained media is no longer available.',410);if(response.status===409)fail('This request ID was already used with different video settings. Start a new request.',409);providerFailure(response.status);}
  return boundedJSON(response,route==='start'?1024*1024:Math.ceil(MAX_VIDEO_BYTES*4/3)+1024*1024);
 }
 function firstVideo(raw){
  if(!Array.isArray(raw.videos)||!raw.videos.length)fail('The provider completed the job without a video.',502);const video=raw.videos[0];if(!plain(video)||!['video/mp4','video/webm'].includes(video.mediaType))fail('The provider returned an unsupported video format.',502);
  if(video.type==='url'){try{publicVideoURL(video.url);}catch{fail('The provider returned an unsupported video address.',502);}return {mimeType:video.mediaType,url:video.url};}
  if(video.type==='base64'&&typeof video.data==='string'&&video.data.length>0&&video.data.length<=Math.ceil(MAX_VIDEO_BYTES/3)*4&&video.data.length%4===0&&/^[a-z0-9+/]*={0,2}$/i.test(video.data)){
   const bytes=Buffer.from(video.data,'base64');if(bytes.length>MAX_VIDEO_BYTES)fail('The video exceeds the 64 MiB download limit.',502);if(!videoSignature(bytes,video.mediaType))fail('The provider returned invalid video content.',502);return {mimeType:video.mediaType,bytes};
  }fail('The provider video is missing, invalid or larger than 64 MiB.',502);
 }
 return {
  async startVideo(body,{signal,connection,beforeSubmit,approvedAt}={}){connection=snapshotConnection(connection);const request=validate(body);return controlled(async signal=>{
   const key=await keyFor(connection),catalog=await models({signal}),model=catalog.models.find(m=>m.id===request.model);if(request.image?!model?.video?.imageToVideo:!model?.video?.textToVideo)fail(request.image?'Choose a catalog model that can start from a photo.':'Choose a catalog model that supports text-to-video.');
   if(request.prompt.length>model.video.maxPromptChars)fail(`This model accepts video prompts up to ${model.video.maxPromptChars.toLocaleString('en-US')} characters.`);
   if(request.duration!==undefined&&model.video.durations.length&&!model.video.durations.includes(request.duration))fail('Choose a duration supported by this video model.');
   if(request.aspectRatio!==undefined&&model.video.aspectRatios.length&&!model.video.aspectRatios.includes(request.aspectRatio))fail('Choose an aspect ratio supported by this video model.');
   const hash=createHash('sha256').update(JSON.stringify(request)).digest('hex'),requestKey=createHash('sha256').update(key).digest('hex')+request.requestId,known=requests.get(requestKey);if(known&&known.hash!==hash)fail('This request ID was already used with different video settings. Start a new request.',409);if(known?.result)return known.result;
   const image=request.image,start={prompt:request.prompt,n:1,...(request.duration===undefined?{}:{duration:request.duration}),...(request.aspectRatio===undefined?{}:{aspectRatio:request.aspectRatio}),...(image?{frameImages:[{image:{type:'file',mediaType:image.slice(5,image.indexOf(';')).toLowerCase(),data:image.slice(image.indexOf(',')+1)},frameType:'first_frame'}]}:{})};
   if(image&&Buffer.byteLength(JSON.stringify(start))>VIDEO_START_BYTES)fail('The starting photo and description are too large together. Use a shorter description.');
   await beforeSubmit?.({request,model});
   requests.set(requestKey,{hash});if(requests.size>256)requests.delete(requests.keys().next().value);
   const raw=await call('start',start,key,request.model,signal,request.requestId),job=raw.operation?.gatewayJobId;
   if(typeof job!=='string'||!/^job_[a-z0-9_-]{1,180}$/i.test(job))fail('AI Gateway returned an unreadable video job. Retry with the same request ID.',502);
   const createdAt=new Date(now()).toISOString(),ticket=sign(key,{v:1,kind:'job',job,model:request.model,prompt:request.prompt,requestId:request.requestId,createdAt,...(approvedAt?{approvedAt}:{}),expires:now()+TTL});
   const result={status:'pending',ticket,requestId:request.requestId,createdAt,warnings:[...(catalog.stale?[catalog.warning]:[]),...safeWarnings(raw.warnings)]};requests.set(requestKey,{hash,result});return result;
  },{signal,timeout:45000});},
  /** Check a job or content ticket and return what it was signed with. Contacts no provider. */
  async readVideoTicket(body,{connection}={}){const ticket=ticketBody(body),key=await keyFor(snapshotConnection(connection));let data;try{data=verify(key,ticket,'job');}catch(error){if(error.status!==410)throw error;data=verify(key,ticket,'content');}return {requestId:data.requestId,model:data.model,createdAt:data.createdAt,...(data.approvedAt?{approvedAt:data.approvedAt}:{})};},
  async videoStatus(body,{signal,connection}={}){connection=snapshotConnection(connection);const ticket=ticketBody(body);return controlled(async signal=>{
   const key=await keyFor(connection),job=verify(key,ticket,'job'),raw=await call('status',{operation:{gatewayJobId:job.job}},key,job.model,signal);
   if(raw.status==='pending')return {status:'pending',ticket,warnings:safeWarnings(raw.warnings)};
   if(raw.status==='error'||raw.status==='cancelled')return {status:'error',error:raw.status==='cancelled'?'The provider cancelled this video job.':'The provider could not finish this video. Try another prompt or model.'};
   if(raw.status!=='completed')fail('The provider returned an unreadable video status.',502);const video=firstVideo(raw),warnings=safeWarnings(raw.warnings);
   if(raw.videos.length>1)warnings.push('Only the first returned video is included.');warnings.push('Download this video to keep it. Provider media links can expire.');
   const contentTicket=sign(key,{v:1,kind:'content',job:job.job,model:job.model,requestId:job.requestId,createdAt:job.createdAt,...(job.approvedAt?{approvedAt:job.approvedAt}:{}),expires:job.expires});
   return {status:'completed',result:{id:job.requestId,kind:'video',model:job.model,prompt:job.prompt,createdAt:job.createdAt,text:'',images:[],videos:[{id:job.requestId+'-video',mimeType:video.mimeType,...(video.url?{url:video.url}:{}),contentTicket}],warnings}};
  },{signal,timeout:60000});},
  async videoContent(body,{signal:requestSignal,connection}={}){connection=snapshotConnection(connection);const ticket=ticketBody(body);return controlled(async signal=>{
   const key=await keyFor(connection),job=verify(key,ticket,'content'),raw=await call('status',{operation:{gatewayJobId:job.job}},key,job.model,signal);if(raw.status!=='completed')fail('This video is not ready or is no longer available.',409);const video=firstVideo(raw);
   if(video.bytes)return {body:video.bytes,mimeType:video.mimeType,length:video.bytes.length};
   try{return await fetchMedia(video.url,{signal:requestSignal?AbortSignal.any([signal,requestSignal]):signal,mimeType:video.mimeType,maxBytes:MAX_VIDEO_BYTES});}catch(error){if(signal.aborted)throw error;fail('The video could not be downloaded, has expired, or exceeds 64 MiB. Try checking the job again.',502);}
  },{signal:requestSignal,timeout:60000});}
 };
}
