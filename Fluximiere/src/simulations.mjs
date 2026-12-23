import {EASINGS,settingsAt} from '../../FluxFX/format.mjs';
import {PLACEMENT,SCENES,normalizeScene,sceneGraph} from '../../FluxFX/scenes.mjs';

// Smoke, sparks, water and 3D type as clips. The scene is the shared FluxFX format, so FluxFoto and FluxVideo mean the same by it.
// A clip shows the simulation from `sourceIn` on, at its playback rate. Keyframe times count in that same running time,
// so trims, splits and speed changes keep every movement where it was in the simulation.
const LIMIT=86400,EPSILON=1e-6;
const fail=message=>{throw Error(message);};
/** How long a new simulation has been running when its clip starts. Smoke needs a moment to rise. */
const RUNNING={smoke:3,sparks:1,water:0,type:0};
export const startsRunning=kind=>RUNNING[kind];
/** A text stands still, so there is no beginning to run out of when its clip is made longer to the left. */
export const isStill=scene=>!!scene&&!SCENES[scene.kind].controls.moment;
/** Settings that may change over time. The others describe the simulation itself, and changing those would start it again. */
export const movable=kind=>({x:PLACEMENT.x,y:PLACEMENT.y,size:PLACEMENT.size,...(kind==='type'?{turn:SCENES.type.controls.turn,tilt:SCENES.type.controls.tilt}:{})});
/** Water shows what is below it, bent and mirrored, so its picture has to follow every change there. */
export const seesThrough=scene=>scene?.kind==='water';
const PLACE=['x','y','size'];

function normalizeKeys(raw,kind){
  const specs=movable(kind),keyframes={};if(raw===undefined)return keyframes;if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('Invalid simulation keyframes.');
  for(const [key,list]of Object.entries(raw)){
    const spec=Object.hasOwn(specs,key)?specs[key]:fail('This setting of a simulation cannot be animated.');if(!Array.isArray(list)||!list.length||list.length>2000)fail('Invalid simulation keyframes.');
    const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:fail('Invalid simulation keyframes.');
    keyframes[key]=list.map(k=>({time:number(k?.time,0,LIMIT),value:number(k?.value,spec.min,spec.max),ease:EASINGS.includes(k?.ease??'linear')?k.ease??'linear':fail('Invalid simulation keyframes.')})).sort((a,b)=>a.time-b.time);
    if(keyframes[key].some((k,i,all)=>i&&k.time===all[i-1].time))fail('Two simulation keyframes share one moment.');
  }
  return keyframes;
}
/** The simulation of a clip, checked. Other clips have none. */
export function normalizeClipScene(raw,type){
  if(type!=='scene')return {};
  const {keyframes,behind=null,...scene}=raw.scene&&typeof raw.scene==='object'?raw.scene:fail('This simulation clip has lost its settings.');
  // Depth and painted subjects belong to one still photo. On moving footage a followed outline takes their place.
  if((scene.order??'front')!=='front')fail('This simulation uses the depth or subject of a photo, which only FluxFoto can show.');
  if(behind!==null&&(typeof behind!=='string'||!behind||behind.length>200))fail('This simulation has lost its outline.');
  const {version,kind,place,settings}=normalizeScene({...scene,photo:null,subject:null});
  return {scene:{version,kind,place,settings,keyframes:normalizeKeys(keyframes,kind),...(behind?{behind}:{})}};
}

/** The movable settings in the shape the keyframe helpers work on, and back. */
export function movingPart(scene){const from={...scene.settings,...scene.place};return {settings:Object.fromEntries(Object.keys(movable(scene.kind)).map(k=>[k,from[k]])),keyframes:scene.keyframes,opacity:1};}
export function withMovingPart(scene,{settings,keyframes}){
  const place={...scene.place},own={...scene.settings};for(const [key,value]of Object.entries(settings))(PLACE.includes(key)?place:own)[key]=value;return {...scene,place,settings:own,keyframes};
}
/** The scene as FluxFX draws it, at one moment of its running time. */
export function sceneAt(scene,running){
  const {settings}=settingsAt(movingPart(scene),running+EPSILON);
  const now=withMovingPart(scene,{settings,keyframes:{}});
  return {version:now.version,kind:now.kind,place:now.place,settings:isStill(scene)?now.settings:{...now.settings,moment:running},order:'front',photo:null,subject:null};
}
/** Clips with the same key run the same simulation, for example the two halves of a split. */
export const simulationKey=scene=>JSON.stringify(sceneGraph(scene));
/** Keyframes of a simulation in sequence seconds, for the timeline. */
export function sceneKeyTimes(clip){
  const times=new Set(Object.values(clip.scene?.keyframes??{}).flat().map(k=>k.time));
  return [...times].sort((a,b)=>a-b).map(t=>clip.start+(t-clip.sourceIn)/clip.playbackRate).filter(t=>t>=clip.start-EPSILON&&t<=clip.start+clip.duration+EPSILON);
}
/** Keyframes moved along the running time. What would lie before the beginning is held there. */
export function shiftKeyframes(scene,seconds){
  if(!seconds)return scene;const part=movingPart(scene);
  return {...scene,keyframes:Object.fromEntries(Object.entries(scene.keyframes).map(([key,list])=>{
    const moved=list.map(k=>({...k,time:Math.round((k.time+seconds)*1e6)/1e6})),kept=moved.filter(k=>k.time>=0);if(kept.length===moved.length)return [key,moved];
    const first={time:0,value:settingsAt(part,-seconds).settings[key],ease:moved.findLast(k=>k.time<0).ease};return [key,kept[0]?.time===0?kept:[first,...kept]];
  }))};
}
/** Another starting moment. Keyframes stay where they are on the timeline. */
export const startRunningAt=(clip,running)=>({sourceIn:running,scene:shiftKeyframes(clip.scene,running-clip.sourceIn)});

const text=scene=>scene.kind==='type'?` “${scene.settings.text}”`:'';
export const describeScene=scene=>({simulation:SCENES[scene.kind].label+text(scene),settings:Object.fromEntries(Object.entries(scene.settings).filter(([k])=>k!=='moment'&&k!=='seed')),place:{x:scene.place.x,y:scene.place.y,size:scene.place.size},animated:Object.keys(scene.keyframes),behindSelection:!!scene.behind});
