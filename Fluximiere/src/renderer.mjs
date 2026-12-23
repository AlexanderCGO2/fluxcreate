import {hasMedia,mediaSource,openMediaURL} from './local-media.mjs';
import {AudioStore,renderAudioMix} from './audio.mjs';
import {heldTime,clipShows,clipSourceTime,sourceReadTime,followClock} from './frame-time.mjs';
import {showsEffects,canHaveDepth} from './effects.mjs';
import {depthPicture} from './depths.mjs';
import {outlineIndex} from './areas.mjs';
import {SceneStage,sceneSize} from './scene-stage.mjs';
import {seesThrough} from './simulations.mjs';
import {EffectStage,changesNothing,LONGEST} from './effect-renderer.mjs';
// The last paused position requested from each element. Browsers may report a rounded currentTime, so comparing against it alone could seek forever.
const requested=new WeakMap();
// While playing, the next pictures are opened this many seconds early and started just before their cut.
const PREPARE=1.5,LEAD=.3,MAX_PREPARED=6;
const COPY='~copy';
const setRate=(media,rate)=>{if(Math.abs(media.playbackRate-rate)>.001)media.playbackRate=rate;};
export class MediaPool {
  constructor(onChange=()=>{}){this.items=new Map();this.onChange=onChange;this.effects=new EffectStage();this.scenes=new SceneStage(()=>this.onChange());this.copies=new Map();this.effectProblem='';}
  get(asset,clipId){
    if(!hasMedia(asset))return null;const key=asset.type==='image'?asset.id:clipId;
    let item=this.items.get(key);if(item?.source===mediaSource(asset))return item.element;
    if(item){item.element.pause?.();item.element.removeAttribute?.('src');item.element.load?.();item.release();}
    const el=asset.type==='image'?new Image():document.createElement(asset.type==='audio'?'audio':'video');
    if(asset.type==='image'){el.onload=this.onChange;}else{el.preload='auto';el.playsInline=true;el.onloadeddata=this.onChange;el.onseeked=()=>{this.onChange();if(el.paused)this.redrawWhenShown(el);};}
    const opened=openMediaURL(asset);el.onerror=this.onChange;el.src=opened.url;this.items.set(key,{element:el,source:mediaSource(asset),release:opened.release});return el;
  }
  /** The new picture can arrive after a seek reports done. Ask before seeking, and draw again when it is really there. */
  redrawWhenShown(el){el.requestVideoFrameCallback?.(()=>{if(![...this.items.values()].some(item=>item.element===el))return;this.onChange();if(el.seeking)this.redrawWhenShown(el);});}
  pause(){for(const {element}of this.items.values())element.pause?.();}
  /** The smaller copy of a clip's footage, when there is one. Only monitors are given copies; exports always read the original. */
  getCopy(asset,clipId){const blob=asset?.type==='video'?this.copies.get(asset.id):null;return blob?this.get({type:'video',blob},clipId+COPY):null;}
  pruneActive(project,time,upcoming=[]){const showing=project.clips.filter(c=>c.type!=='audio'&&clipShows(c,time,project.fps)),active=new Set([...showing,...upcoming].flatMap(c=>c.type==='image'?[c.assetId]:this.copies.has(c.assetId)?[c.id,c.id+COPY]:[c.id]));this.effects.keep(new Set(showing.filter(c=>c.fx).map(c=>c.id)));this.scenes.keep(new Set([...showing,...upcoming].filter(c=>c.type==='scene').map(c=>c.id)));for(const [key,{element,release}]of this.items)if(!active.has(key)){element.pause?.();element.onload=null;element.onloadeddata=null;element.onseeked=null;element.onerror=null;element.removeAttribute('src');element.load?.();release();this.items.delete(key);}}
  dispose(){for(const {element,release}of this.items.values()){element.pause?.();element.onload=null;element.onloadeddata=null;element.onseeked=null;element.removeAttribute('src');element.load?.();release();}this.items.clear();this.effects.dispose();this.scenes.dispose();}
}
export function activeOpacity(clip,time){let amount=clip.opacity,elapsed=time-clip.start,remaining=clip.duration-elapsed;if(clip.fadeIn)amount*=Math.min(1,elapsed/clip.fadeIn);if(clip.fadeOut)amount*=Math.min(1,remaining/clip.fadeOut);return Math.max(0,amount);}
// These elements are never on the page, so Chrome may refresh their picture only a few times a second.
// An outstanding frame callback keeps every frame coming while they play.
const awake=new WeakSet();
function keepAwake(media){
  if(awake.has(media)||!media.requestVideoFrameCallback)return;awake.add(media);
  media.requestVideoFrameCallback(()=>{awake.delete(media);if(!media.paused)keepAwake(media);});
}
function keepUp(media,clip,clock,rate,fps){
  keepAwake(media);
  if(!Number.isFinite(media.duration)||media.seeking)return;
  // Aim for the middle of the frame, where neither neighbour can show by accident.
  const target=Math.min(media.duration-.001,clip.sourceIn+(clock-clip.start)*clip.playbackRate+.5*clip.playbackRate/fps),next=followClock(target-media.currentTime,rate,fps);
  if(next.seek)try{media.currentTime=Math.max(0,target);}catch{}
  setRate(media,next.rate);
}
/** Hold an upcoming picture at its first frame, then run it into the cut so it is already moving in step. */
function prepare(media,clip,clock,speed,fps){
  media.muted=true;if(!Number.isFinite(media.duration))return;
  const lead=Math.min(LEAD,clip.sourceIn/(clip.playbackRate*speed)),wait=(clip.start-clock)/speed,rate=clip.playbackRate*speed;
  if(wait<=lead){if(media.paused)media.play().catch(()=>{});keepUp(media,clip,clock,rate,fps);return;}
  const first=sourceReadTime(Math.max(0,clip.sourceIn-lead*rate),media.duration);media.pause();setRate(media,rate);
  if(requested.get(media)!==first){requested.set(media,first);if(Math.abs(media.currentTime-first)>1e-4)try{media.currentTime=first;}catch{}}
}
// A new source always means a new element, so the element stands for the picture.
const elementNumbers=new WeakMap();let elements=0;
const elementNumber=media=>{if(!elementNumbers.has(media))elementNumbers.set(media,++elements);return elementNumbers.get(media);};
/** Put a paused picture on its frame. */
function hold(media,clip,time,pool){
  const wanted=sourceReadTime(clipSourceTime(clip,time),media.duration),known=Number.isFinite(media.duration);
  if(known&&Math.abs(media.currentTime-wanted)>1e-4&&requested.get(media)!==wanted)try{pool.redrawWhenShown(media);media.currentTime=Math.min(wanted,Math.max(0,media.duration-0.001));}catch{}
  setRate(media,clip.playbackRate);if(known)requested.set(media,wanted);media.muted=true;media.volume=0;media.pause();
}
function run(media,clip,clock,speed,fps){keepUp(media,clip,clock,clip.playbackRate*speed,fps);requested.delete(media);media.muted=true;media.volume=0;if(!media.ended)media.play().catch(()=>{});}
/** Titles, cards and shapes, centred on the origin. */
function drawGraphic(ctx,clip){
  const x=-clip.width/2,y=-clip.height/2;
  if(clip.type==='title'){
    ctx.fillStyle=clip.color;ctx.font=`600 ${clip.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;ctx.textAlign=clip.align;ctx.textBaseline='middle';const lines=clip.text.split('\n'),lineHeight=clip.fontSize*1.12;
    ctx.shadowColor='rgba(30,20,50,.12)';ctx.shadowBlur=24;lines.forEach((line,i)=>ctx.fillText(line,clip.align==='left'?x:clip.align==='right'?-x:0,(i-(lines.length-1)/2)*lineHeight,clip.width));
  }else if(clip.type==='card'){
    const gradient=ctx.createLinearGradient(x,y,-x,-y);gradient.addColorStop(0,clip.color);gradient.addColorStop(1,clip.secondary);ctx.fillStyle=gradient;ctx.fillRect(x,y,clip.width,clip.height);
    // A gentle atmosphere is a built-in color-card treatment; all card controls stay editable.
    ctx.save();ctx.globalAlpha*=0.22;const glow=ctx.createRadialGradient(clip.width*.23, -clip.height*.16,0,clip.width*.23,-clip.height*.16,clip.width*.55);glow.addColorStop(0,'#ffffff');glow.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=glow;ctx.fillRect(x,y,clip.width,clip.height);ctx.restore();
  }else{ctx.fillStyle=clip.color;ctx.fillRect(x,y,clip.width,clip.height);}
}
/** The area a graphic really covers. Text may reach outside its own box. */
export function graphicSize(clip){
  if(clip.type!=='title')return [clip.width,clip.height];
  return [clip.width+48,Math.max(clip.height,clip.text.split('\n').length*clip.fontSize*1.12+clip.fontSize*.5)+48];
}
/** detail below 1 draws effects at a smaller size, for playback. strict makes a problem with effects an error instead of showing the plain picture; exports need that. */
export function drawFrame(ctx,project,time,pool,options){
  for(const wait of frameSteps(ctx,project,time,pool,options))throw Error(`${wait.clip.name} was not ready to be drawn. Export again.`);
}
/** The same, with a stop at every simulation when strict: the caller answers with its exact picture. Only then is everything below it drawn, which water needs. */
export function* frameSteps(ctx,project,time,pool,{playing=false,speed=1,silent=false,videoFrames,detail=1,copies=false,strict=false}={}){
  const clock=time,fps=project.fps;time=heldTime(time,fps);
  const upcoming=playing&&pool?project.clips.filter(c=>['video','image','scene'].includes(c.type)&&!clipShows(c,time,fps)&&c.start>time&&c.start-time<PREPARE*speed).sort((a,b)=>a.start-b.start).slice(0,MAX_PREPARED):[];
  pool?.pruneActive(project,time,upcoming);
  const {width:w,height:h}=project,sx=ctx.canvas.width/w,sy=ctx.canvas.height/h;ctx.save();ctx.setTransform(sx,0,0,sy,0,0);ctx.globalAlpha=1;ctx.fillStyle=project.background;ctx.fillRect(0,0,w,h);
  let problem='';const stage=pool?.effects,depths=new Map((project.depths??[]).map(d=>[d.assetId,d]));
  const withEffects=(clip,options)=>{
    const measured=canHaveDepth(clip)?depths.get(clip.assetId):null;if(!stage||!showsEffects(clip,!!measured))return false;
    // There is no use in more pixels than the frame or the footage has.
    const most=Math.max(ctx.canvas.width,ctx.canvas.height,options.long??0),wide=options.w*sx,tall=options.h*sy,size=Math.min(1,most/Math.max(wide,tall))*detail;
    const sourceTime=clipSourceTime(clip,time);
    try{stage.draw(ctx,clip,{time,fps,outlines:project.outlines,depth:measured?depthPicture(measured,clip.type==='image'?0:outlineIndex(measured,sourceTime)):null,sourceTime,exact:!playing||strict,...options,width:Math.max(1,Math.round(wide*size)),height:Math.max(1,Math.round(tall*size))});return true;}
    catch(error){if(strict)throw error;problem=error.message;return false;}
  };
  let drawn=false;const active=new Set(),assets=new Map(project.assets.map(a=>[a.id,a]));const ordered=[...project.clips].sort((a,b)=>Number(a.track.slice(1))-Number(b.track.slice(1)));
  for(const clip of ordered){if(clip.type==='audio'||!clipShows(clip,time,fps))continue;const asset=assets.get(clip.assetId),decoded=videoFrames?.get(clip.id),opacity=activeOpacity(clip,time);
    if(clip.type==='adjustment'){
      // The finished picture so far goes through the effects and is laid over itself. Strength and fades mix the two.
      if(opacity>0&&showsEffects(clip)&&!changesNothing(clip,time,fps)){ctx.save();ctx.globalAlpha=opacity;const canvas=ctx.canvas;withEffects(clip,{picture:()=>({image:canvas,width:canvas.width,height:canvas.height}),opaque:true,exact:false,x:0,y:0,w,h});ctx.restore();}
      continue;
    }
    if(clip.type==='scene'){
      if(!stage||strict&&!opacity)continue;
      // While playing, the next frame asks again anyway. A paused picture is only drawn again when something below really changed.
      const size=sceneSize(clip,sx,sy,ctx.canvas,detail),below=drawn&&seesThrough(clip.scene)?pool.scenes.below(clip,ctx.canvas,project,size,strict||playing?`at ${time}`:undefined):null;
      let picture=strict?yield {clip,size,below}:pool.scenes.get(clip,time,size,below);
      if(picture.problem)problem=picture.problem;if(!picture.canvas||!opacity)continue;drawn=true;
      if(clip.scene.behind)picture=pool.scenes.behind(clip,time,project,picture);
      const {canvas,serial}=picture,box={x:-clip.width/2,y:-clip.height/2,w:clip.width,h:clip.height};
      ctx.save();ctx.globalAlpha=opacity;ctx.translate(clip.x,clip.y);ctx.rotate(clip.rotation*Math.PI/180);
      if(!withEffects(clip,{picture:()=>({image:canvas,width:canvas.width,height:canvas.height}),version:{serial},...box}))ctx.drawImage(canvas,box.x,box.y,box.w,box.h);
      ctx.restore();continue;
    }
    if(opacity)drawn=true;
    let media=decoded?null:pool?.get(asset,clip.id),copy=null;
    if(media&&asset.type!=='image'){
      copy=copies?pool.getCopy(asset,clip.id):null;
      if(playing&&copy){active.add(copy);run(copy,clip,clock,speed,fps);if(copy.readyState>=2)media=copy;else{active.add(media);run(media,clip,clock,speed,fps);}}
      else if(playing){active.add(media);run(media,clip,clock,speed,fps);}
      else{
        active.add(media);hold(media,clip,time,pool);
        // Until the original has reached its frame, the small copy stands in. The original always has the last word.
        if(copy){active.add(copy);hold(copy,clip,time,pool);if((media.seeking||media.readyState<2)&&copy.readyState>=2&&!copy.seeking)media=copy;}
      }
    }
    ctx.save();ctx.globalAlpha=opacity;ctx.translate(clip.x,clip.y);ctx.rotate(clip.rotation*Math.PI/180);
    const place=(image,iw,ih,options)=>{
      // A preview copy is laid out by the size of its original, whose shape it may miss by a pixel.
      const [lw,lh]=image===copy&&asset.width&&asset.height?[asset.width,asset.height]:[iw,ih],scale=Math.min(clip.width/lw,clip.height/lh),dw=lw*scale,dh=lh*scale;
      if(!withEffects(clip,{picture:()=>({image,width:iw,height:ih}),long:Math.max(lw,lh),pixelScale:Math.min(LONGEST,Math.max(iw,ih))/Math.max(lw,lh),x:-dw/2,y:-dh/2,w:dw,h:dh,...options}))ctx.drawImage(image,-dw/2,-dh/2,dw,dh);
    };
    if(['title','card','shape'].includes(clip.type)){
      const [gw,gh]=showsEffects(clip)?graphicSize(clip):[0,0],long=Math.max(ctx.canvas.width,ctx.canvas.height),size=Math.min(1,long/Math.max(gw*sx,gh*sy));
      const {type,color,secondary,text,fontSize,align,width,height}=clip,pw=Math.max(1,Math.round(gw*sx*size)),ph=Math.max(1,Math.round(gh*sy*size));
      const picture=()=>{const canvas=document.createElement('canvas');canvas.width=pw;canvas.height=ph;const c=canvas.getContext('2d');c.setTransform(pw/gw,0,0,ph/gh,pw/2,ph/2);drawGraphic(c,clip);return {image:canvas,width:pw,height:ph};};
      if(!withEffects(clip,{picture,version:{type,color,secondary,text,fontSize,align,width,height,pw,ph},x:-gw/2,y:-gh/2,w:gw,h:gh}))drawGraphic(ctx,clip);
    }
    else if(decoded)place(decoded,decoded.width,decoded.height,{opaque:true});
    else if(media&&((asset.type==='image'&&media.complete&&media.naturalWidth)||(asset.type==='video'&&media.readyState>=2))){
      const mw=media.videoWidth||media.naturalWidth,mh=media.videoHeight||media.naturalHeight;
      try{place(media,mw,mh,asset.type==='image'?{version:elementNumber(media),exact:true}:{opaque:true});}catch(error){if(strict)throw error;}
    }else{const x=-clip.width/2,y=-clip.height/2;ctx.fillStyle='#22212d';ctx.fillRect(x,y,clip.width,clip.height);ctx.fillStyle='#a4a0b4';ctx.font='32px sans-serif';ctx.textAlign='center';ctx.fillText(hasMedia(asset)?'Loading media…':'Media offline — relink source',0,0);}
    ctx.restore();
  }
  for(const clip of upcoming){if(clip.type==='scene'){pool.scenes.prepare(clip,sceneSize(clip,sx,sy,ctx.canvas,detail));continue;}const asset=assets.get(clip.assetId),media=copies&&pool.getCopy(asset,clip.id)||pool.get(asset,clip.id);if(!media||asset.type==='image')continue;active.add(media);prepare(media,clip,clock,speed,fps);}
  if(pool){for(const {element}of pool.items.values())if(element.pause&&!active.has(element))element.pause();pool.effectProblem=problem;}ctx.restore();
}

export async function exportWebM(project,onProgress=()=>{},signal,options={}){
  if(options.mode==='realtime')return exportRecordedWebM(project,onProgress,signal);
  const {exportPrecise}=await import('./video-export.mjs');return exportPrecise(project,onProgress,signal,{container:options.container==='mp4'?'mp4':'webm'});
}
export async function exportRecordedWebM(project,onProgress=()=>{},signal){
  if(project.clips.some(c=>c.type==='scene'&&c.start<project.duration))throw Error('Simulations cannot be exported in real time. Choose Export MP4 or Export video, which wait for every picture.');
  const missing=project.clips.find(c=>['video','image'].includes(c.type)&&c.opacity>0&&c.start<project.duration&&!hasMedia(project.assets.find(a=>a.id===c.assetId)));
  if(missing)throw new Error(`Relink “${missing.name}” before exporting video. Offline media cannot be rendered.`);
  if(!globalThis.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw new Error('WebM export is unavailable in this browser. Try Chrome or Edge.');
  const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus'].find(type=>MediaRecorder.isTypeSupported(type));if(!mime)throw new Error('This browser cannot record WebM with Opus sound. Use a current Chrome or Edge browser.');
  const canvas=document.createElement('canvas');canvas.width=project.width;canvas.height=project.height;const ctx=canvas.getContext('2d');const pool=new MediaPool();
  const video=project.clips.filter(c=>c.type==='video').map(c=>pool.get(project.assets.find(a=>a.id===c.assetId),c.id)).filter(Boolean);
  const images=project.clips.filter(c=>c.type==='image').map(c=>pool.get(project.assets.find(a=>a.id===c.assetId),c.id)).filter(Boolean);
  try{if(signal?.aborted)throw new Error('Export cancelled.');await Promise.all([...video,...images].map(el=>new Promise((resolve,reject)=>{if(el.readyState>=2||el.complete&&el.naturalWidth)return resolve();const event=el instanceof HTMLImageElement?'load':'loadeddata';let timer;const finish=error=>{clearTimeout(timer);el.removeEventListener(event,ready);el.removeEventListener('error',failed);signal?.removeEventListener('abort',cancel);error?reject(error):resolve();},ready=()=>finish(),failed=()=>finish(new Error('A media source could not be decoded.')),cancel=()=>finish(new Error('Export cancelled.'));timer=setTimeout(()=>finish(new Error('A media source did not load. Relink it before exporting.')),12000);el.addEventListener(event,ready,{once:true});el.addEventListener('error',failed,{once:true});signal?.addEventListener('abort',cancel,{once:true});})));if(signal?.aborted)throw new Error('Export cancelled.');}catch(error){pool.dispose();throw error;}
  const store=new AudioStore();let stream,destination,source;
  try{
    const {buffer,peak}=await renderAudioMix(project,store,signal,value=>onProgress(value*.15));
    if(peak>1.001)throw Error('The sound mix clips above full scale. Lower overlapping clip volumes before exporting.');
    const audio=store.getContext();await audio.resume();if(audio.state!=='running')throw Error('Audio is suspended. Click Export again to enable sound.');
    for(const clip of project.clips.filter(c=>c.type==='video'&&c.start<=0)){const el=pool.get(project.assets.find(a=>a.id===clip.assetId),clip.id);if(el)await seekMedia(el,clip.sourceIn,signal);}
    drawFrame(ctx,project,0,pool,{silent:true,strict:true});stream=canvas.captureStream(project.fps);destination=audio.createMediaStreamDestination();destination.stream.getAudioTracks().forEach(track=>stream.addTrack(track));
    source=audio.createBufferSource();source.buffer=buffer;source.connect(destination);
    const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:Math.min(20000000,project.width*project.height*6),audioBitsPerSecond:192000}),chunks=[];
    return await new Promise((resolve,reject)=>{let frame=0,settled=false,started=0,timer;
      const cleanup=()=>{cancelAnimationFrame(frame);clearTimeout(timer);signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',visibility);};
      const fail=error=>{if(settled)return;settled=true;cleanup();try{source.stop();}catch{}if(recorder.state!=='inactive')recorder.stop();reject(error);};
      const abort=()=>fail(new Error('Export cancelled.'));
      const visibility=()=>{if(document.hidden)fail(Error('Export stopped because this tab was hidden. Keep the editor visible and export again.'));};
      signal?.addEventListener('abort',abort,{once:true});document.addEventListener('visibilitychange',visibility);if(signal?.aborted)return abort();if(document.hidden)return visibility();
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=()=>fail(Error('Video and audio recording failed.'));
      recorder.onstop=()=>{if(settled)return;settled=true;cleanup();const blob=new Blob(chunks,{type:'video/webm'});blob.size?resolve(blob):reject(Error('The recorder returned an empty file.'));};
      const tick=()=>{if(settled)return;const t=Math.min(project.duration,audio.currentTime-started);try{drawFrame(ctx,project,Math.min(t,project.duration-.001),pool,{playing:true,silent:true,strict:true});}catch(error){return fail(error);}onProgress(.15+.85*t/project.duration);if(t>=project.duration)recorder.stop();else frame=requestAnimationFrame(tick);};
      timer=setTimeout(()=>fail(Error('Export stalled. Check your audio output device and try again.')),(project.duration+20)*1000);recorder.start(200);started=audio.currentTime;source.start(started);tick();stream.getVideoTracks()[0]?.requestFrame?.();
    });
  }finally{try{source?.stop();}catch{}source?.disconnect();destination?.disconnect();pool.dispose();stream?.getTracks().forEach(t=>t.stop());await store.dispose();}
}

export async function seekMedia(element,time,signal){
  if(Math.abs(element.currentTime-time)<.00001&&element.readyState>=2)return;
  await new Promise((resolve,reject)=>{let timer;const finish=error=>{clearTimeout(timer);element.removeEventListener('seeked',ready);element.removeEventListener('error',failed);signal?.removeEventListener('abort',abort);error?reject(error):resolve();},ready=()=>finish(),failed=()=>finish(Error('A video frame could not be decoded.')),abort=()=>finish(Error('Export cancelled.'));timer=setTimeout(()=>finish(Error('A source frame could not be reached. Relink the source or shorten its edit.')),12000);element.addEventListener('seeked',ready,{once:true});element.addEventListener('error',failed,{once:true});signal?.addEventListener('abort',abort,{once:true});element.currentTime=time;if(signal?.aborted)abort();});
}
