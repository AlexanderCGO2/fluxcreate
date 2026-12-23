import {normalizeMask} from './masks.mjs';
import {CURVE_NAMES,normalizePoints,isLine} from './curves.mjs';
import {normalizeLut} from './lut.mjs';
import {normalizeDepth} from './depth.mjs';

// The open effect stack format. See README.md for the rules that keep saved pictures stable.
export const STACK_VERSION=1;
export const STACK_LIMITS=Object.freeze({effects:24,keyframes:500,noteLength:240});
export const FX_BLENDS=Object.freeze(['normal','multiply','screen','overlay','soft-light','lighten','darken']);
export const AUTHORS=Object.freeze(['you','ai','ai-pixels']);
export const EASINGS=Object.freeze(['linear','smooth','hold']);

const fail=message=>{throw Error(message);};
const object=(value,what)=>value&&typeof value==='object'&&!Array.isArray(value)?value:fail(`${what} must be an object.`);
const id=()=>globalThis.crypto?.randomUUID?.()??`fx-${Date.now()}-${Math.random().toString(36).slice(2)}`;
// neutral leaves the picture unchanged; start is what a newly added effect shows.
const n=(label,min,max,neutral,start=neutral,step=1,unit='')=>Object.freeze({label,min,max,neutral,start,step,unit});
const hueName=h=>['red','orange','yellow','lime','green','mint','cyan','sky blue','blue','violet','magenta','pink'][Math.round(h/30)%12];
const distance=v=>v<20?'up close':v<45?'nearby':v<70?'in the middle distance':'far away';
const wheel=(name,s)=>{const parts=[];if(s[name+'Amount'])parts.push(hueName(s[name+'Hue']));if(s[name+'Light'])parts.push(s[name+'Light']>0?'brighter':'darker');return parts.length?`${name} ${parts.join(' and ')}`:'';};

const define=(name,group,label,numbers,active,say,extra={})=>Object.freeze({name,group,label,numbers:Object.freeze(numbers),active,say,...extra});
const v1=[
  define('exposure','Light','Exposure',{stops:n('Exposure',-5,5,0,.5,.05,'stops')},s=>s.stops,s=>s.stops?`${s.stops>0?'Brighter':'Darker'} by ${Math.abs(s.stops).toFixed(2)} stops`:'No change yet'),
  define('curves','Light','Curves',{},s=>CURVE_NAMES.some(k=>!isLine(s.curves[k])),s=>{const used=CURVE_NAMES.filter(k=>!isLine(s.curves[k]));return used.length?`Shapes the tones of ${used.map(k=>k==='rgb'?'all colors':k).join(', ')}`:'A straight line, so no change yet';},{special:'curves'}),
  define('haze','Light','Haze',{amount:n('Amount',-100,100,0,30),warmth:n('Warmth',-100,100,0)},s=>s.amount,s=>s.amount?s.amount>0?`Adds ${s.amount}% mist`:`Clears ${-s.amount}% of the haze`:'No change yet'),
  define('white-balance','Color','White balance',{warmth:n('Warmth',-100,100,0,20),tint:n('Tint',-100,100,0)},s=>s.warmth||s.tint,s=>[s.warmth&&`${s.warmth>0?'Warmer':'Cooler'} by ${Math.abs(s.warmth)}`,s.tint&&`${s.tint>0?'magenta':'green'} by ${Math.abs(s.tint)}`].filter(Boolean).join(', ')||'No change yet'),
  define('color-wheels','Color','Color wheels',Object.fromEntries(['shadows','midtones','highlights'].flatMap(k=>{const name=k[0].toUpperCase()+k.slice(1);return[[k+'Hue',n(name+' hue',0,360,k==='highlights'?40:210,undefined,1,'°')],[k+'Amount',n(name+' color',0,100,0,k==='midtones'?0:25)],[k+'Light',n(name+' light',-100,100,0)]];})),s=>['shadows','midtones','highlights'].some(k=>s[k+'Amount']||s[k+'Light']),s=>{const text=['shadows','midtones','highlights'].map(k=>wheel(k,s)).filter(Boolean).join(', ');return text?text[0].toUpperCase()+text.slice(1):'No change yet';},{special:'wheels'}),
  define('lut','Color','Lookup table',{},s=>s.lut,s=>s.lut?`Uses ${s.lut.name}`:'Choose a .cube file',{special:'lut'}),
  define('glow','Lens','Glow',{amount:n('Amount',0,100,0,35),size:n('Size',0,100,40),threshold:n('Starts at',0,100,50)},s=>s.amount,s=>s.amount?`Bright areas glow at ${s.amount}%`:'No change yet'),
  define('halation','Lens','Halation',{amount:n('Amount',0,100,0,35),size:n('Size',0,100,25),threshold:n('Starts at',0,100,60),hue:n('Color',0,360,14,14,1,'°')},s=>s.amount,s=>s.amount?`A ${hueName(s.hue)} edge around highlights at ${s.amount}%`:'No change yet'),
  define('lens-blur','Lens','Lens blur',{radius:n('Radius',0,100,0,20),highlights:n('Highlight bloom',0,100,30)},s=>s.radius,s=>s.radius?`Out of focus by ${s.radius}%`:'No change yet'),
  define('sharpen','Lens','Sharpen',{amount:n('Amount',0,200,0,60),radius:n('Radius',.3,5,1,1,.1,'px')},s=>s.amount,s=>s.amount?`Crisper detail at ${s.amount}%`:'No change yet'),
  define('vignette','Film','Vignette',{amount:n('Amount',-100,100,0,35),size:n('Size',0,100,50),softness:n('Softness',0,100,60),roundness:n('Roundness',0,100,0)},s=>s.amount,s=>s.amount?`${s.amount>0?'Darker':'Lighter'} corners at ${Math.abs(s.amount)}%`:'No change yet'),
  define('grain','Film','Grain',{amount:n('Amount',0,100,0,30),size:n('Size',0,100,30),color:n('Color',0,100,15),seed:n('Pattern',0,9999,1)},s=>s.amount,s=>s.amount?`${s.size>60?'Coarse':s.size>25?'Medium':'Fine'} film grain at ${s.amount}%`:'No change yet'),
  // Distances run from 0, nearest, to 100, farthest. They are relative to the picture, never meters.
  define('depth-blur','Depth','Depth blur',{radius:n('Radius',0,100,0,35),focus:n('Focus distance',0,100,0),range:n('In focus',0,100,15),highlights:n('Highlight bloom',0,100,30)},s=>s.radius,s=>s.radius?`Sharp ${distance(s.focus)}, softer elsewhere`:'No change yet',{needs:'depth'}),
  define('depth-haze','Depth','Depth haze',{amount:n('Amount',0,100,0,50),start:n('Starts at',0,100,30),end:n('Full at',0,100,100),warmth:n('Warmth',-100,100,0)},s=>s.amount,s=>s.amount?`Mist gathers ${distance(s.start)} and beyond at ${s.amount}%`:'No change yet',{needs:'depth'}),
  define('living-light','Depth','Living Light',{x:n('Across',-50,150,50,35,.5),y:n('Down',-50,150,50,30,.5),distance:n('Towards you',0,100,60),brightness:n('Brightness',0,200,0,90),hue:n('Color',0,360,38,38,1,'°'),color:n('Color strength',0,100,35),size:n('Reach',0,100,45),darken:n('Darken the rest',0,100,0,30),relief:n('Relief',0,100,50),shadow:n('Shadows',0,100,50)},s=>s.brightness||s.darken,s=>s.brightness?`${s.color>10?(/^[aeiou]/.test(hueName(s.hue))?'An ':'A ')+hueName(s.hue):'A white'} light at ${s.brightness}%${s.darken?`, the rest ${s.darken}% darker`:''}`:s.darken?`The picture ${s.darken}% darker`:'No change yet',{special:'light'}),
];
// Published versions stay here for good. A changed look gets a new version number, never an edit.
export const EFFECTS=Object.freeze(Object.fromEntries(v1.map(e=>[e.name,Object.freeze({latest:1,versions:Object.freeze({1:e})})])));
export const EFFECT_NAMES=Object.freeze(v1.map(e=>e.name));
export const EFFECT_GROUPS=Object.freeze(['Light','Color','Lens','Film','Depth']);
export function definition(effect,version){const found=Object.hasOwn(EFFECTS,effect)?EFFECTS[effect]:null;return found?.versions[version??found.latest]??null;}

function normalizeSettings(def,raw={}){
  object(raw,'Effect settings');const special={curves:'curves',lut:'lut'}[def.special],settings={};
  for(const key of Object.keys(raw))if(!Object.hasOwn(def.numbers,key)&&key!==special)fail(`${def.label} has no setting called ${key.slice(0,60)}.`);
  for(const [key,spec] of Object.entries(def.numbers)){const v=raw[key]===undefined?spec.neutral:raw[key];if(typeof v!=='number'||!Number.isFinite(v)||v<spec.min||v>spec.max)fail(`${def.label}: ${spec.label} must be between ${spec.min} and ${spec.max}.`);settings[key]=v;}
  if(special==='curves'){const curves=raw.curves===undefined?{}:object(raw.curves,'Curves');for(const key of Object.keys(curves))if(!CURVE_NAMES.includes(key))fail('Unknown curve.');settings.curves=Object.fromEntries(CURVE_NAMES.map(k=>[k,normalizePoints(curves[k])]));}
  if(special==='lut')settings.lut=normalizeLut(raw.lut);
  return settings;
}
function normalizeKeyframes(def,raw){
  if(raw===undefined)return{};object(raw,'Keyframes');const result={};
  for(const [key,list] of Object.entries(raw)){
    const spec=key==='opacity'?{min:0,max:1}:Object.hasOwn(def.numbers,key)?def.numbers[key]:fail(`${def.label} cannot animate ${key.slice(0,60)}.`);
    if(!Array.isArray(list)||list.length>STACK_LIMITS.keyframes)fail('Too many keyframes or an invalid list.');
    const frames=list.map(k=>{object(k,'A keyframe');if(![k.time,k.value].every(Number.isFinite)||k.time<0||k.value<spec.min||k.value>spec.max)fail(`${def.label}: a keyframe is out of range.`);const ease=k.ease??'smooth';if(!EASINGS.includes(ease))fail('Unknown keyframe easing.');return{time:k.time,value:k.value,ease};}).sort((a,b)=>a.time-b.time);
    if(frames.some((k,i)=>i&&k.time===frames[i-1].time))fail('Two keyframes share the same time.');
    if(frames.length)result[key]=frames;
  }
  return result;
}
export function normalizeEffect(raw){
  object(raw,'An effect');const def=definition(raw.effect,raw.version);
  if(!def)fail(Object.hasOwn(EFFECTS,String(raw.effect))?`This project uses a newer version of ${EFFECTS[raw.effect].versions[1].label}. Update FluxCreate to open it.`:`Unknown effect: ${String(raw.effect).slice(0,60)}. Update FluxCreate to open this project.`);
  const opacity=raw.opacity??1,blend=raw.blend??'normal',author=raw.author??'you',enabled=raw.enabled??true,note=raw.note??'',effectId=raw.id??id();
  if(typeof effectId!=='string'||!effectId||effectId.length>100)fail('Invalid effect id.');
  if(typeof enabled!=='boolean')fail('An effect must be on or off.');
  if(typeof opacity!=='number'||!(opacity>=0&&opacity<=1))fail('Effect opacity must be between 0 and 1.');
  if(!FX_BLENDS.includes(blend))fail('Unsupported effect blend mode.');
  if(!AUTHORS.includes(author))fail('Unknown effect author.');
  if(typeof note!=='string'||note.length>STACK_LIMITS.noteLength)fail('An effect note is too long.');
  let mask=null;if(raw.mask!=null){const {invert=false,feather=0}=object(raw.mask,'A mask');if(typeof invert!=='boolean')fail('Invalid mask direction.');if(typeof feather!=='number'||!(feather>=0&&feather<=100))fail('Mask softness must be between 0 and 100.');mask={...normalizeMask(raw.mask),invert,feather};}
  return{id:effectId,effect:raw.effect,version:raw.version??EFFECTS[raw.effect].latest,enabled,settings:normalizeSettings(def,raw.settings),opacity,blend,mask,keyframes:normalizeKeyframes(def,raw.keyframes),author,note};
}
export function normalizeStack(raw){
  if(raw==null)return null;object(raw,'An effect stack');
  if(raw.version!==STACK_VERSION)fail('This effect stack comes from a newer version of FluxCreate.');
  if(!Array.isArray(raw.effects)||raw.effects.length>STACK_LIMITS.effects)fail(`A stack holds up to ${STACK_LIMITS.effects} effects.`);
  const effects=raw.effects.map(normalizeEffect);if(new Set(effects.map(e=>e.id)).size!==effects.length)fail('Two effects share the same id.');
  const depth=normalizeDepth(raw.depth);
  return effects.length||depth?{version:STACK_VERSION,effects,...(depth?{depth}:{})}:null;
}
export function newEffect(effect,values={}){
  const def=definition(effect)??fail('Unknown effect.');
  return normalizeEffect({effect,settings:Object.fromEntries(Object.entries(def.numbers).map(([k,s])=>[k,s.start])),...values});
}
export function settingsAt(entry,time=0){
  const settings={...entry.settings};let opacity=entry.opacity;
  for(const [key,frames] of Object.entries(entry.keyframes)){
    let i=frames.findLastIndex(k=>k.time<=time),value;
    if(i<0)value=frames[0].value;else if(i===frames.length-1)value=frames[i].value;
    else{const a=frames[i],b=frames[i+1];let t=(time-a.time)/(b.time-a.time);t=a.ease==='hold'?0:a.ease==='smooth'?t*t*(3-2*t):t;value=a.value+(b.value-a.value)*t;}
    if(key==='opacity')opacity=value;else settings[key]=value;
  }
  return{settings,opacity};
}
const matters=(def,settings,blend)=>def.active(settings)||(blend!=='normal'&&def.special!=='lut');
// Effects that would change pixels at this time, with their settings resolved.
export function activeEffects(stack,time=0){
  return(stack?.effects??[]).filter(e=>e.enabled).map(entry=>({entry,def:definition(entry.effect,entry.version),...settingsAt(entry,time)})).filter(e=>e.opacity>0&&(e.def.needs!=='depth'||stack.depth)&&matters(e.def,e.settings,e.entry.blend));
}
export const hasActiveStack=stack=>!!stack?.effects.some(e=>e.enabled&&(definition(e.effect,e.version).needs!=='depth'||stack.depth)&&(e.opacity>0||e.keyframes.opacity)&&(Object.keys(e.keyframes).length||matters(definition(e.effect,e.version),e.settings,e.blend)));
export function describeEffect(entry){const def=definition(entry.effect,entry.version);return def.say(entry.settings);}
