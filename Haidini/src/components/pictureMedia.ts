import type {PictureMedia} from '../engine/picture.ts';
// Photos and clips stay on this computer: IndexedDB keeps the bytes under their SHA-256, and
// the project stores only that reference. Choosing the same file again restores a missing one.
export const MAX_MEDIA_BYTES=500*1024**2;
const MAX_TEXTURE=3840;
let opening:Promise<IDBDatabase>|undefined;
const open=()=>opening??=new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('fluxini-pictures-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();opening=undefined;};resolve(r.result);};r.onerror=()=>reject(r.error);}).catch(e=>{opening=undefined;throw e;});
async function transact<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>){const db=await open();return new Promise<T>((resolve,reject)=>{const tx=db.transaction('files',mode),request=run(tx.objectStore('files'));tx.oncomplete=()=>resolve(request.result);tx.onabort=tx.onerror=()=>reject(tx.error?.name==='QuotaExceededError'?new Error('Browser storage is full. Free some space, then add the file again.'):tx.error);});}
function event(target:EventTarget,name:string,failure:string){return new Promise<void>((resolve,reject)=>{const done=()=>{clear();resolve();},fail=()=>{clear();reject(new Error(failure));},clear=()=>{target.removeEventListener(name,done);target.removeEventListener('error',fail);};target.addEventListener(name,done);target.addEventListener('error',fail);});}
async function openVideo(url:string){const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';const ready=event(video,'loadeddata','This clip could not be decoded. Try an MP4 (H.264) or WebM file.');video.src=url;await ready;
 // Three.js sizes a plain texture from these attributes, which are 0 on a detached video.
 video.width=video.videoWidth;video.height=video.videoHeight;return video;}
const unreadable='This image could not be decoded. Try a PNG, JPEG or WebP file.';

export async function importMedia(file:File):Promise<PictureMedia>{
 const kind=file.type.startsWith('video/')?'video':file.type.startsWith('image/')?'image':undefined;
 if(!kind)throw new Error('Choose an image or a video file.');
 if(file.size>MAX_MEDIA_BYTES)throw new Error('Choose a file under 500 MB.');
 let width=0,height=0,duration:number|undefined;
 if(kind==='image'){const bitmap=await createImageBitmap(file).catch(()=>{throw new Error(unreadable);});({width,height}=bitmap);bitmap.close();}
 else{const url=URL.createObjectURL(file);try{const video=await openVideo(url);width=video.videoWidth;height=video.videoHeight;if(Number.isFinite(video.duration)&&video.duration>0)duration=video.duration;video.removeAttribute('src');video.load();}finally{URL.revokeObjectURL(url);}}
 if(!width||!height||Math.max(width,height)>16384)throw new Error('Choose a picture up to 16,384 pixels on its longest side.');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 // Copy into a plain Blob so storage never depends on the original file path.
 await transact('readwrite',store=>store.put(new Blob([file],{type:file.type}),hash));
 void navigator.storage?.persist?.().catch(()=>false);window.dispatchEvent(new Event(MEDIA_STORED));
 return {hash,kind,name:file.name.slice(0,200)||'Untitled',width,height,...(duration?{duration}:{})};
}
/** Raised on `window` after a file is stored, so open views can pick up a restored one. */
export const MEDIA_STORED='fluxini-media-stored';
export const mediaStored=async(hash:string)=>await transact<IDBValidKey|undefined>('readonly',store=>store.getKey(hash))!==undefined;
export class MissingMedia extends Error{}
export type OpenMedia={hash:string;image:HTMLCanvasElement|HTMLVideoElement;width:number;height:number;
 /** Follow the preview clock. Returns true when the drawn frame may have changed. */
 follow:(time:number,playing:boolean,fps:number)=>boolean;
 /** Land on the exact frame shown at `time`; exports wait for this. */
 seek:(time:number,fps:number)=>Promise<void>;close:()=>void};
/** A cut-out carries its mask as transparency; a matte carries it as brightness. Turns either into brightness. */
export function readCutout(canvas:HTMLCanvasElement,context:CanvasRenderingContext2D){
 const data=context.getImageData(0,0,canvas.width,canvas.height),p=data.data;let cutout=false;for(let i=3;i<p.length;i+=4)if(p[i]<255){cutout=true;break;}
 if(cutout){for(let i=0;i<p.length;i+=4){p[i]=p[i+1]=p[i+2]=p[i+3];p[i+3]=255;}context.putImageData(data,0,0);}
}
export async function openMedia(media:PictureMedia,role:'source'|'mask'|'depth'):Promise<OpenMedia>{
 const file=await transact<Blob|undefined>('readonly',store=>store.get(media.hash));
 if(!file)throw new MissingMedia('“'+media.name+'” is not stored in this browser. Choose the file again in Picture.');
 if(media.kind==='image'){
  const bitmap=await createImageBitmap(file).catch(()=>{throw new Error(unreadable);}),scale=Math.min(1,MAX_TEXTURE/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:role==='mask'})!;context.imageSmoothingQuality='high';context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  if(role==='mask')readCutout(canvas,context);
  return {hash:media.hash,image:canvas,width:canvas.width,height:canvas.height,follow:()=>false,seek:async()=>{},close:()=>{canvas.width=canvas.height=1;}};
 }
 const url=URL.createObjectURL(file);let video:HTMLVideoElement;try{video=await openVideo(url);}catch(e){URL.revokeObjectURL(url);throw e;}
 // Sample mid-frame so rounded container timestamps cannot select the neighbouring frame. The clip holds its last frame.
 const target=(time:number,fps:number)=>Math.max(0,Math.min((Number.isFinite(video.duration)?video.duration:time+1)-.001,time+.5/fps));
 // `gap` is the shortest spacing seen between the clip's frames.
 let shown=-1,settled=false,last=-1,gap=0;
 return {hash:media.hash,image:video,width:video.videoWidth,height:video.videoHeight,
  follow(time,playing,fps){settled=false;const at=target(time,fps),ended=at>=video.duration-.002;
   if(playing&&!ended){if(Math.abs(video.currentTime-at)>.2&&!video.seeking)video.currentTime=at;if(video.paused)void video.play().catch(()=>{});}
   else{if(!video.paused)video.pause();if(!video.seeking&&Math.abs(video.currentTime-at)>.25/fps)video.currentTime=at;}
   const changed=!video.seeking&&video.readyState>=2&&video.currentTime!==shown;if(changed)shown=video.currentTime;return changed;},
  async seek(time,fps){video.pause();const at=target(time,fps);if(Math.abs(video.currentTime-at)<1e-6&&!video.seeking&&settled)return;
   settled=false;let presented=false;const callback=video.requestVideoFrameCallback(()=>{presented=true;}),landed=event(video,'seeked','The clip could not be read at '+time.toFixed(2)+' s.');video.currentTime=at;await landed;
   // `seeked` can arrive before the new picture does. Accept a frame once it is presented, or once
   // it is known to still cover this time; a frame from after `at` is always a leftover.
   for(const started=performance.now();;await new Promise(resolve=>setTimeout(resolve,4))){const frame=new VideoFrame(video),shownAt=frame.timestamp/1e6,waited=performance.now()-started;frame.close();
    if(shownAt<=at+1e-4&&(presented||at-shownAt<gap*.98||waited>300)){if(last>=0&&shownAt>last)gap=Math.min(gap||Infinity,shownAt-last);last=shownAt;break;}
    if(waited>8000){video.cancelVideoFrameCallback(callback);throw new Error('The clip did not deliver its frame at '+time.toFixed(2)+' s. Close other heavy tabs and try again.');}}
   video.cancelVideoFrameCallback(callback);settled=true;shown=-1;},
  close(){video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}};
}
