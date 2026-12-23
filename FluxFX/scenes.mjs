import {normalizeMask} from './masks.mjs';

// Simulations placed inside a picture. A scene is a short list of settings a person can reopen
// and change; FluxEffects turns it into pixels. Nothing here needs a browser.
// The picture of a scene is stored next to it, so opening a file never has to simulate again.
const num=(label,value,min,max,step=1,unit='')=>({label,kind:'number',value,min,max,step,unit});
const color=(label,value)=>({label,kind:'color',value});
const choice=(label,value,options)=>({label,kind:'choice',value,options});
const seed=num('Variation',7,1,9999);
export const SCENE_DURATION=10;
const moment=(value,max=SCENE_DURATION)=>num('Moment',value,0,max,.1,'s');
// `height` is how many metres of the scene fill the picture's height at size 100.
export const SCENES={
  smoke:{label:'Smoke',height:9,pitch:0,anchor:'Where the smoke starts',controls:{
    amount:num('Amount',50,1,100),wind:num('Wind',10,-100,100),rise:num('Rise',45,0,100),swirl:num('Swirl',45,0,100),spread:num('Source width',15,0,100),color:color('Color','#b4b7c0'),opacity:num('Thickness',40,1,100),moment:moment(6),seed}},
  sparks:{label:'Sparks',height:6,pitch:0,anchor:'Where the sparks start',controls:{
    amount:num('Amount',40,1,100),wind:num('Wind',0,-100,100),force:num('Force',60,1,100),fall:num('Fall',50,0,100),spread:num('Spread',45,0,100),color:color('Color','#ff9a2e'),glow:num('Glow',30,0,100),moment:moment(3),seed}},
  water:{label:'Water',height:7,pitch:14,anchor:'Middle of the water',controls:{
    motion:choice('Motion','wave',[['wave','Breaking wave'],['drop','Falling drop']]),push:num('Push',35,0,100),thickness:num('Thickness',10,0,100),color:color('Color','#2484a8'),opacity:num('Opacity',75,1,100),moment:moment(1.2,6),seed}},
  type:{label:'3D type',height:9,pitch:0,anchor:'Middle of the text',controls:{
    text:{label:'Text',kind:'text',value:'FLUX',max:48},depth:num('Depth',25,1,100),turn:num('Turn',-25,-80,80,1,'°'),tilt:num('Tilt',0,-80,80,1,'°'),spacing:num('Spacing',12,0,100),color:color('Color','#f2efe6'),shine:num('Shine',35,0,100)}},
};
export const SCENE_NAMES=Object.keys(SCENES);
// Shared by every scene. x and y are percent of the picture; distance runs from near (0) to far (100).
export const PLACEMENT={x:num('Across',50,-50,150,.5,'%'),y:num('Down',60,-50,150,.5,'%'),distance:num('Distance',50,0,100),size:num('Size',100,10,400,1,'%')};
// In front of everything, woven into the photo by its depth map, or behind a selected subject.
export const ORDERS=['front','depth','subject'];

const fail=message=>{throw Error(message);};
function setting(spec,raw){
  if(raw===undefined)return spec.value;
  if(spec.kind==='number')return typeof raw==='number'&&Number.isFinite(raw)&&raw>=spec.min&&raw<=spec.max?raw:fail(`${spec.label} must be between ${spec.min} and ${spec.max}.`);
  if(spec.kind==='color')return typeof raw==='string'&&/^#[\da-f]{6}$/i.test(raw)?raw.toLowerCase():fail(`${spec.label} must be a color like #ffffff.`);
  if(spec.kind==='choice')return spec.options.some(([id])=>id===raw)?raw:fail(`Unknown choice for ${spec.label}.`);
  return typeof raw==='string'&&raw.trim()&&raw.length<=spec.max&&!/[\r\n\x00-\x1f]/.test(raw)?raw:fail(`${spec.label} needs 1 to ${spec.max} characters on one line.`);
}
const settings=(specs,raw={})=>{if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('Invalid scene settings.');for(const key of Object.keys(raw))if(!Object.hasOwn(specs,key))fail(`Unknown scene setting: ${key}.`);return Object.fromEntries(Object.entries(specs).map(([key,spec])=>[key,setting(spec,raw[key])]));};
export function normalizeScene(raw){
  if(raw==null)return null;if(typeof raw!=='object'||Array.isArray(raw)||raw.version!==1||!Object.hasOwn(SCENES,raw.kind))fail('This scene needs a newer version of FluxCreate.');
  if(!ORDERS.includes(raw.order??'front'))fail('Unknown layer order in a scene.');
  if(raw.photo!=null&&(typeof raw.photo!=='string'||!raw.photo||raw.photo.length>100))fail('Invalid photo in a scene.');
  // Water shows the photo through it. `over` names the look of the photo it was drawn with.
  if(raw.over!=null&&(typeof raw.over!=='string'||!/^[0-9a-z]{1,40}$/.test(raw.over)))fail('Invalid photo mark in a scene.');
  const subject=normalizeMask(raw.subject);if(raw.order==='subject'&&!subject)fail('Select the subject first, then place the scene behind it.');
  return{version:1,kind:raw.kind,place:settings(PLACEMENT,raw.place),settings:settings(SCENES[raw.kind].controls,raw.settings),order:raw.order??'front',photo:raw.photo??null,subject,over:raw.over??null};
}
export const newScene=(kind,values={})=>normalizeScene({version:1,kind,...values});

const mix=(value,from,to)=>from+(to-from)*value/100,round=v=>Math.round(v*1000)/1000,whole=(v,step=10)=>Math.round(v/step)*step;
// The FluxEffects nodes for a scene. Parameters left out keep the FluxEffects defaults.
export function sceneGraph(scene){
  const s=scene.settings;
  if(scene.kind==='smoke'){const lifetime=6,rate=whole(mix(s.amount,20,700));return{duration:SCENE_DURATION,nodes:[{id:'smoke',type:'particleSim',params:{particleStyle:'smoke',color:s.color,endColor:s.color,glow:0,size:.26,sizeVariation:.6,speed:1.4,spread:.7,lifetime,lifetimeVariation:.25,gravity:-.2,drag:.7,noiseScale:.8,lifeEasing:'linear',lifeTransition:true,endOpacity:0,endSize:3,fadeIn:.35,direction:'up',rate,count:Math.max(100,whole(rate*lifetime*1.1)),buoyancy:round(mix(s.rise,.1,2.2)),windX:round(s.wind/100*3),turbulence:round(mix(s.swirl,0,1.6)),radius:round(mix(s.spread,.05,3)),opacity:round(mix(s.opacity,.02,.5)),seed:s.seed}}],links:[],outputs:['smoke']};}
  if(scene.kind==='sparks'){const lifetime=2,rate=whole(mix(s.amount,20,1500));return{duration:SCENE_DURATION,nodes:[{id:'sparks',type:'particleSim',params:{particleStyle:'sparks',color:s.color,endColor:'#c8321e',size:.07,sizeVariation:.7,streakLength:7,lifetime,lifetimeVariation:.5,lifeTransition:true,endOpacity:0,endSize:.1,drag:.25,turbulence:.15,direction:'up',radius:.12,bounce:0,rate,count:Math.max(100,whole(rate*lifetime*1.1)),speed:round(mix(s.force,1,12)),spread:round(mix(s.spread,.1,5)),gravity:round(-mix(s.fall,0,12)),windX:round(s.wind/100*8),glow:round(mix(s.glow,0,3)),seed:s.seed}}],links:[],outputs:['sparks']};}
  if(scene.kind==='water')return{duration:6,nodes:[{id:'water',type:'water',params:{setup:s.motion==='drop'?'falling drop':'dam break',count:2400,impulse:round(mix(s.push,0,5)),viscosity:round(s.thickness/100),obstacle:0,showBasin:false,display:'surface',color:s.color,opacity:round(s.opacity/100),seed:s.seed}}],links:[],outputs:['water']};
  return{duration:1,nodes:[{id:'text',type:'text',params:{text:s.text,size:2,depth:round(mix(s.depth,.02,2)),tracking:round(s.spacing/100),color:s.color}},{id:'finish',type:'material',params:{color:s.color,roughness:round(mix(s.shine,.95,.08)),metalness:round(mix(s.shine,0,.7))}},{id:'pose',type:'transform',params:{rotateX:s.tilt,rotateY:s.turn}}],links:[['text','finish','scene'],['finish','pose','scene']],outputs:['pose']};
}
export const sceneTime=scene=>scene.settings.moment??0;

// Where the camera stands. The scene stays at the origin at its own scale and the camera moves,
// so any size and distance stays within the renderer's range. `depth` is the picture's depth at
// the scene: 1 is nearest. The picture's near and far follow the camera, a factor of 10 apart.
export const FOV=38,DEPTH_RANGE=10;
export function sceneView(scene,aspect){
  const {x,y,distance,size}=scene.place,{height,pitch}=SCENES[scene.kind],half=Math.tan(FOV*Math.PI/360),away=height/(2*half)/(size/100),depth=1-distance/100;
  const right=(x/100-.5)*2*half*aspect*away,up=(.5-y/100)*2*half*away,a=pitch*Math.PI/180,sin=Math.sin(a),cos=Math.cos(a);
  // Camera axes: right (1,0,0), up (0,cos,-sin), forward (0,-sin,-cos).
  const position=[-right,-up*cos+away*sin,up*sin+away*cos].map(round),target=[position[0],position[1]-away*sin,position[2]-away*cos].map(round);
  const far=away*(1+(DEPTH_RANGE-1)*depth);
  return{camera:{position,target,fov:FOV},away,near:far/DEPTH_RANGE,far};
}
