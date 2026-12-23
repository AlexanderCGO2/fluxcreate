import {connectEditorMcp} from '../../FluxLab/src/mcp-client.mjs';
import {apiURL} from '../../FluxCreate/shared/hosting.mjs';
import {estimateCost,formatUsd} from '../../FluxCreate/shared/ai-cost.mjs';

async function withClient(signal,work){const client=await connectEditorMcp(apiURL('fluxoto','/mcp'),{signal});try{return await work(client);}finally{await client.close().catch(()=>{});}}
export const readCatalog=signal=>withClient(signal,async client=>({tools:client.tools.map(t=>t.name),...(await client.call('fluxlab_catalog',{})).structuredContent}));
/** One request the person approved. Asking again with the same ID returns the stored answer and never sends it twice. */
export const newRequest=(tool,args)=>{const id=crypto.randomUUID();return{id,tool,args:tool==='fluxlab_video_start'?{...args,requestId:id}:args,approvedAt:new Date().toISOString()};};
export const send=(request,signal)=>withClient(signal,client=>client.call(request.tool,request.args,{requestId:request.id,approvedAt:request.approvedAt}));
export const checkVideo=(ticket,signal)=>withClient(signal,async client=>(await client.call('fluxlab_video_status',{ticket},{requestId:crypto.randomUUID()})).structuredContent);

export const MODES=[['change','Change'],['repair','Repair'],['picture','New picture'],['motion','Motion'],['ask','Ask']];
// The order in which editing models are offered, from a trial on three photos, one try each, on 2026-12-23. Grok and GPT Image
// repaired all three believably. FLUX and Gemini each managed two; Gemini cannot take a mask and drew a clock too big for its area.
const EDITORS=['spacexai/grok-imagine-image','openai/gpt-image-2','bfl/flux-kontext-pro','google/gemini-3.1-flash-image'],rank=m=>(EDITORS.indexOf(m.id)+EDITORS.length+1)%(EDITORS.length+1);
/** Whether a video model can keep the photo's shape: true, false, or null when the model does not say. */
export function keepsShape(model,photo){const list=model?.video?.aspectRatios||[];if(!list.length||!(photo?.width>0&&photo?.height>0))return null;return list.some(s=>{const [w,h]=s.split(':').map(Number);return Math.abs(Math.log(photo.width/photo.height/(w/h)))<.05;});}
export function modelsFor(mode,catalog,fromPhoto,photo){
  const all=catalog?.models||[];
  if(mode==='repair'||mode==='picture'&&fromPhoto)return all.filter(m=>m.imageEdit?.supported).sort((a,b)=>rank(a)-rank(b));
  if(mode==='picture')return all.filter(m=>m.capabilities?.includes('image'));
  if(mode==='motion'){const last=m=>keepsShape(m,photo)===false?2:m.id==='spacexai/grok-imagine-video'?0:1;return all.filter(m=>m.capabilities?.includes('motion')).sort((a,b)=>last(a)-last(b));}
  return[];
}
/** What a request may cost, in words. An unknown price is called unknown. */
export function costWords(mode,model,{duration,planner,promptLength=0}={}){
  const kind=mode==='motion'?'video':mode==='change'||mode==='ask'?'text':'image',{usd,basis}=estimateCost({kind,duration,prompt:'x'.repeat(promptLength),maxOutputTokens:6500},planner||model);
  return basis==='published'?{short:usd<.01?formatUsd(usd):'up to about '+formatUsd(usd),long:`Expected cost: ${usd<.01?formatUsd(usd):'up to about '+formatUsd(usd)}, from the published price.`}:{short:'price unknown',long:`This model has no usable published price. ${formatUsd(usd)} is counted against your spending limit.`};
}

const KEY='fluxoto-motion-jobs',WEEK=7*86400000;
export function readMotions(storage=localStorage,now=Date.now()){try{const list=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(list)?list.filter(j=>j&&typeof j.ticket==='string'&&typeof j.name==='string'&&now-Date.parse(j.startedAt)<WEEK).slice(0,12):[];}catch{return[];}}
export function writeMotions(list,storage=localStorage){try{storage.setItem(KEY,JSON.stringify(list.slice(0,12)));return true;}catch{return false;}}
