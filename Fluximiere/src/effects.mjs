import {normalizeStack,settingsAt,hasActiveStack,newEffect,definition} from '../../FluxFX/format.mjs';
import {normalizeArea,areaAt,outlineText} from './areas.mjs';

// Effects on timeline clips. The stack itself is the shared FluxFX format, so a look from a photo opens unchanged.
// Keyframe times count from the clip's own first picture. `fxOffset` is how much of that has been trimmed away,
// so trims and splits never rewrite or lose a keyframe.
const EPSILON=1e-6,LIMIT=86400;
/** Depth belongs to one still picture, so these effects have nothing to work with on a timeline yet. */
export const needsDepth=name=>definition(name)?.needs==='depth';
export const canHaveEffects=clip=>!!clip&&clip.type!=='audio';
/** Seconds on the keyframe clock of a clip. */
export const effectTime=(clip,time)=>(clip.fxOffset??0)+(time-clip.start);
/** The start of a clip moved by this many seconds within its own content. */
export const trimEffects=(clip,seconds)=>clip.fx?{...clip,fxOffset:(clip.fxOffset??0)+seconds}:clip;

export function normalizeClipEffects(raw,type){
  if(raw.fx==null)return {};
  const stack=normalizeStack(raw.fx);if(!stack)return {};
  const areas=new Map(raw.fx.effects.map((e,i)=>[stack.effects[i]?.id,normalizeArea(e.area)])),fx={...stack,effects:stack.effects.map(e=>areas.get(e.id)?{...e,area:areas.get(e.id)}:e)};
  if(type!=='video'&&type!=='image'&&fx.effects.some(e=>e.area?.shape==='outline'))throw Error('An outline needs footage or a photo.');
  if(type==='audio')throw Error('Effects belong on picture clips.');
  // Drawing a masked effect over the whole picture would be a wrong result, not a simplified one.
  if(fx.effects.some(e=>e.mask))throw Error('FluxVideo cannot show effects with a painted area yet. Remove the area in FluxFoto, or update FluxCreate.');
  if(fx.depth||fx.effects.some(e=>needsDepth(e.effect)))throw Error('FluxVideo cannot show depth effects yet. Remove them in FluxFoto, or update FluxCreate.');
  const offset=raw.fxOffset??0;if(typeof offset!=='number'||!Number.isFinite(offset)||Math.abs(offset)>LIMIT)throw Error('Invalid effect timing.');
  if(offset>=0)return offset>EPSILON?{fx,fxOffset:offset}:{fx};
  // The clip was extended to before its first picture. Count from the new start, because keyframe times cannot be negative.
  const later=keyframes=>Object.fromEntries(Object.entries(keyframes).map(([key,list])=>[key,list.map(k=>({...k,time:k.time-offset}))]));
  return {fx:offset<-EPSILON?{...fx,effects:fx.effects.map(e=>({...e,keyframes:later(e.keyframes),...(e.area?{area:{...e.area,keyframes:later(e.area.keyframes)}}:{})}))}:fx};
}

/** The stack as it looks at one moment: settings resolved, nothing left to animate. */
export function stackAt(clip,time,fps,{pixelScale=1,outlines=[],sourceTime=0}={}){
  const at=effectTime(clip,time)+EPSILON,frame=Math.round(effectTime(clip,time)*fps);
  return {version:clip.fx.version,effects:clip.fx.effects.map(entry=>{
    const {settings,opacity}=settingsAt(entry,at);
    // Film grain changes with every frame; a still pattern would look like dirt on the lens. The first frame keeps the photo's pattern.
    if(entry.effect==='grain'&&!entry.keyframes.seed)settings.seed=(((settings.seed+frame*7919)%10000)+10000)%10000;
    // Sharpen is measured in pixels of the original footage, also when a smaller copy is showing.
    if(entry.effect==='sharpen')settings.radius*=pixelScale;
    const {area,...rest}=entry,now={...rest,settings,opacity,keyframes:{}};if(!area)return now;
    // The engine only needs to know that there is a mask. The renderer draws it from `area`.
    const outline=area.shape==='outline'?outlines.find(o=>o.id===area.outline):null;
    return {...now,mask:{enabled:true,invert:area.invert,feather:area.feather},area:{shape:area.shape,feather:area.feather,data:area.shape==='outline'?outline?outlineText(outline,sourceTime):'':areaAt(area,at)}};
  })};
}
export const showsEffects=clip=>canHaveEffects(clip)&&hasActiveStack(clip.fx);
export const hasKeyframes=clip=>!!clip.fx?.effects.some(e=>Object.keys(e.keyframes).length||Object.keys(e.area?.keyframes??{}).length);
/** Every keyframe of a clip in sequence seconds, for the timeline. */
export function keyframeTimes(clip){
  const times=new Set((clip.fx?.effects??[]).flatMap(e=>[...Object.values(e.keyframes),...Object.values(e.area?.keyframes??{})].flat().map(k=>Math.round(k.time*1e6)/1e6)));
  return [...times].sort((a,b)=>a-b).map(t=>clip.start+t-(clip.fxOffset??0)).filter(t=>t>=clip.start-EPSILON&&t<=clip.start+clip.duration+EPSILON);
}

// Keyframe editing. `key` is a number setting or 'opacity'; `at` is effect time; two times within half a frame are the same moment.
const withBase=(entry,key,value)=>key==='opacity'?{...entry,opacity:value}:{...entry,settings:{...entry.settings,[key]:value}};
const near=(at,fps)=>k=>Math.abs(k.time-at)<.5/fps;
export function valueAt(entry,key,at){const now=settingsAt(entry,at+EPSILON);return key==='opacity'?now.opacity:now.settings[key];}
export const keyframeAt=(entry,key,at,fps)=>(entry.keyframes[key]??[]).find(near(at,fps))??null;
export function setKeyframe(entry,key,at,fps,values={}){
  const list=entry.keyframes[key]??[],old=list.find(near(at,fps)),time=old?.time??Math.max(0,Math.round(at*1e6)/1e6);
  const next={time,value:valueAt(entry,key,at),ease:list.findLast(k=>k.time<at)?.ease??'smooth',...old,...values};
  return {...entry,keyframes:{...entry.keyframes,[key]:[...list.filter(k=>k!==old),next].sort((a,b)=>a.time-b.time)}};
}
export function removeKeyframe(entry,key,at,fps){
  const old=keyframeAt(entry,key,at,fps);if(!old)return entry;
  const left=entry.keyframes[key].filter(k=>k!==old),keyframes={...entry.keyframes,[key]:left};
  if(left.length)return {...entry,keyframes};
  // With the last keyframe gone, the setting keeps the value it was showing.
  delete keyframes[key];return withBase({...entry,keyframes},key,old.value);
}
/** An animated setting is changed at the playhead; any other setting is changed for the whole clip. */
export const editSetting=(entry,key,value,at,fps)=>entry.keyframes[key]?setKeyframe(entry,key,at,fps,{value}):withBase(entry,key,value);
export const stepKeyframe=(entry,key,at,fps,direction)=>(direction<0?(entry.keyframes[key]??[]).findLast(k=>k.time<at-.5/fps):(entry.keyframes[key]??[]).find(k=>k.time>at+.5/fps))??null;

/** What the assistant may read: names and summaries, never lookup-table data. */
export function describeClipEffects(clip){return clip.fx.effects.map(e=>({effect:definition(e.effect,e.version).label,on:e.enabled,summary:definition(e.effect,e.version).say(e.settings),...(e.area?{only:`${e.area.invert?'outside':'inside'} ${{ellipse:'an ellipse',box:'a rectangle',outline:'an outlined object'}[e.area.shape]}`}:{}),animated:Object.keys(e.keyframes)}));}

// Look files. A look never carries painted areas, because those belong to one picture.
const LOOK_FORMAT='flux-look';
const cleanLook=(name,effects)=>({name:String(name||'Imported look').trim().slice(0,60)||'Imported look',effects:normalizeStack({version:1,effects:effects.map(({mask,area,author,note,...e})=>({...e,id:newEffect(e.effect).id}))}).effects.map(({id,mask,author,note,...e})=>e)});
export const encodeLook=look=>JSON.stringify({format:LOOK_FORMAT,version:1,name:look.name,effects:look.effects},null,1);
/** Reads a look file, or collects the looks used in a FluxFoto project. */
export function readLookFile(text,fileName=''){
  let data;try{data=JSON.parse(text);}catch{throw Error('Choose a look file or a FluxFoto project.');}
  if(data?.format===LOOK_FORMAT){if(data.version!==1)throw Error('This look comes from a newer version of FluxCreate.');if(!Array.isArray(data.effects)||!data.effects.length)throw Error('This look file has no effects.');return {looks:[cleanLook(data.name,data.effects)],masked:false};}
  const photo=data?.format==='fluxcreate-project'&&data.app==='fluxoto'?data.project:data?.format==='fluxoto-project'?data:null;
  if(!photo||!Array.isArray(photo.layers))throw Error('Choose a look file or a FluxFoto project.');
  const layers=photo.layers.filter(l=>l?.fx?.effects?.length);if(!layers.length)throw Error('This FluxFoto project has no effects on its photos.');
  const title=photo.name||fileName.replace(/\.[^.]+$/,'');
  return {looks:layers.map(l=>cleanLook(layers.length>1?`${title} · ${l.name}`:title,l.fx.effects)),masked:layers.some(l=>l.fx.effects.some(e=>e.mask))};
}
/** Give the photos of an opened FluxFoto project their effects back. */
export function carryPhotoEffects(project,photo,warnings){
  const layers=new Map((photo?.layers??[]).filter(l=>l?.fx?.effects?.length).map(l=>[l.id,l.fx]));if(!layers.size)return {project,warnings};
  let masked=false,depth=false;
  const clips=project.clips.map(c=>{const fx=layers.get(c.id);if(!fx||c.type!=='image')return c;
    // An effect limited to one area would otherwise cover the whole picture.
    const whole=fx.effects.filter(e=>!e.mask?.enabled&&!needsDepth(e.effect)).map(({mask,...e})=>e);if(fx.effects.some(e=>e.mask?.enabled))masked=true;
    if(fx.effects.some(e=>needsDepth(e.effect)||(fx.depth&&e.effect==='living-light')))depth=true;return whole.length?{...c,fx:{version:fx.version,effects:whole}}:c;});
  return {project:{...project,clips},warnings:[...warnings.filter(w=>!w.startsWith('Effect stacks remain editable in FluxFoto')),...(masked?['Effects limited to a painted area were left out. FluxVideo cannot show them yet. Keep the FluxFoto project.']:[]),...(depth?['Depth was left out, with the effects that need it. Living Light stays, without relief and shadows. Keep the FluxFoto project.']:[])]};
}
