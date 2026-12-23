import toolkit from './media-toolkit.cjs';
import {hasMedia} from './local-media.mjs';
const {Input,Output,Conversion,BlobSource,BufferTarget,Mp4OutputFormat,WebMOutputFormat,Quality,ALL_FORMATS,canEncodeVideo}=toolkit;

// Smaller copies of footage for smooth playback. They stay on this device, are never part of a project and are never exported.
export const COPY_EDGE=960;
const KEEP_BYTES=2*1024*1024*1024,PART=256*1024,VERSION=1;
export const canCopy=asset=>asset?.type==='video'&&hasMedia(asset)&&Math.max(asset.width,asset.height)>COPY_EDGE;
export function copySize({width,height}){const f=Math.min(1,COPY_EDGE/Math.max(width,height)),even=v=>Math.max(2,Math.round(v*f/2)*2);return {width:even(width),height:even(height)};}
const original=async asset=>asset.blob??await (await fetch(asset.src)).blob();
/** Recognises footage by its size and both ends, so a relinked file never gets the copy of another. */
export async function footageKey(asset){
  const blob=await original(asset),ends=new Blob([blob.slice(0,PART),blob.slice(Math.max(0,blob.size-PART))]);
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await ends.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join('');
  return `${VERSION}-${COPY_EDGE}-${blob.size}-${hash}`;
}
/** Every frame keeps its time; only the size changes. Frequent key frames make jumping around quick. */
export async function makeCopy(asset,onProgress=()=>{},signal){
  const cancelled=()=>new DOMException('Preview copy cancelled.','AbortError');if(signal?.aborted)throw cancelled();
  const size=copySize(asset),quality=new Quality({bitrate:Math.round(Math.min(4e6,size.width*size.height*6))});let codec=null;
  for(const candidate of ['avc','vp9','vp8'])if(await canEncodeVideo(candidate,{...size,quality})){codec=candidate;break;}
  if(!codec)throw Error('This browser cannot make preview copies. Use a current Chrome or Edge browser.');
  const input=new Input({source:new BlobSource(await original(asset)),formats:ALL_FORMATS}),target=new BufferTarget(),mp4=codec==='avc',output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target});
  let conversion;const abort=()=>conversion?.cancel().catch(()=>{});
  try{
    conversion=await Conversion.init({input,output,video:{...size,fit:'fill',codec,quality,keyFrameInterval:.5,allowTransformationMetadata:false},audio:{discard:true},showWarnings:false});
    if(!conversion.isValid||!conversion.utilizedTracks.some(t=>t.type==='video'))throw Error(`This browser cannot read the pictures of ${asset.name}.`);
    conversion.onProgress=value=>onProgress(value);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)throw cancelled();
    await conversion.execute();if(signal?.aborted)throw cancelled();
    return new Blob([target.buffer],{type:mp4?'video/mp4':'video/webm'});
  }catch(error){if(signal?.aborted)throw cancelled();throw error;}
  finally{signal?.removeEventListener('abort',abort);input.dispose();}
}

// A store of its own: losing it costs nothing but time, so it must never share space rules with projects.
function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('fluxvideo-preview-copies',1);r.onupgradeneeded=()=>r.result.createObjectStore('copies');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Preview copies are in use in another tab.'));});}
async function store(mode,run){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('copies',mode),request=run(tx.objectStore('copies'));tx.oncomplete=()=>resolve(request?.result);tx.onabort=tx.onerror=()=>reject(tx.error??Error('Preview copies could not be stored.'));});}finally{db.close();}}
/** Which stored copies go, oldest use first, to stay inside the limit. */
export function copiesToDrop(entries,limit=KEEP_BYTES){let total=entries.reduce((n,e)=>n+e.size,0);const drop=[];for(const e of [...entries].sort((a,b)=>a.used-b.used)){if(total<=limit)break;total-=e.size;drop.push(e.key);}return drop;}
export async function readCopy(key){try{const entry=await store('readonly',s=>s.get(key));if(!entry)return null;store('readwrite',s=>s.put({...entry,used:Date.now()},key)).catch(()=>{});return entry.blob;}catch{return null;}}
/** Returns false when the copy only lasts until the page closes. */
export async function saveCopy(key,blob){
  try{await store('readwrite',s=>s.put({blob,size:blob.size,used:Date.now()},key));
    const keys=await store('readonly',s=>s.getAllKeys()),all=await store('readonly',s=>s.getAll());
    for(const old of copiesToDrop(all.map((e,i)=>({key:keys[i],size:e.size,used:e.used}))).filter(k=>k!==key))await store('readwrite',s=>s.delete(old));return true;
  }catch{return false;}
}
export async function removeCopy(key){try{await store('readwrite',s=>s.delete(key));}catch{}}
