import {definition,newEffect,normalizeStack} from '../../FluxFX/format.mjs';
import {validateProject} from './model.mjs';

// Three different takes on a direction the person names. They are ordinary effects, made by plain code on this device.
// Nothing here ranks them: the order says nothing about quality.
const DIRECTIONS=[
  {id:'colder',label:'Colder',takes:[['Cool light',[['white-balance',{warmth:-38}]]],['Cold shadows',[['color-wheels',{shadowsHue:215,shadowsAmount:42,highlightsAmount:0}]]],['Winter air',[['white-balance',{warmth:-22,tint:-4}],['haze',{amount:26,warmth:-35}]]]]},
  {id:'warmer',label:'Warmer',takes:[['Warm light',[['white-balance',{warmth:34}]]],['Golden highlights',[['color-wheels',{highlightsHue:42,highlightsAmount:46,shadowsAmount:0}]]],['Warm haze',[['white-balance',{warmth:18}],['haze',{amount:22,warmth:45}]]]]},
  {id:'darker',label:'Darker',takes:[['Less light',[['exposure',{stops:-.9}]]],['Deep shadows',[['color-wheels',{shadowsLight:-45,midtonesLight:-14,shadowsAmount:0,highlightsAmount:0}]]],['Dark edges',[['exposure',{stops:-.3}],['vignette',{amount:62,size:42,softness:75}]]]]},
  {id:'brighter',label:'Brighter',takes:[['More light',[['exposure',{stops:.7}]]],['Open shadows',[['color-wheels',{shadowsLight:42,midtonesLight:14,shadowsAmount:0,highlightsAmount:0}]]],['Bright and glowing',[['exposure',{stops:.35}],['glow',{amount:38,size:55,threshold:45}]]]]},
  {id:'softer',label:'Softer',takes:[['Soft glow',[['glow',{amount:48,size:62,threshold:28}]]],['Light haze',[['haze',{amount:30}]]],['Film softness',[['halation',{amount:40}],['grain',{amount:20}]]]]},
  {id:'crisper',label:'Crisper',takes:[['Fine detail',[['sharpen',{amount:95,radius:.8}]]],['Clear air',[['haze',{amount:-38}]]],['Strong structure',[['sharpen',{amount:70,radius:3}],['haze',{amount:-16}]]]]},
];
export const covers=(l,p)=>l.type==='image'&&!l.scene&&!l.rotation&&l.x<=.5&&l.y<=.5&&l.x+l.width>=p.width-.5&&l.y+l.height>=p.height-.5;
const CLOSER={id:'closer',label:'Closer'};
/** The directions that make sense for this photo. Moving closer needs a photo that fills the canvas. */
export const directionsFor=(layer,project)=>layer?.type==='image'&&layer.src&&!layer.locked?[...DIRECTIONS,...(covers(layer,project)&&!layer.mask?.enabled?[CLOSER]:[])].map(({id,label})=>({id,label})):[];

function closer(l,p){
  const zoom=(name,by,u,v)=>{const width=l.width*by,height=l.height*by;return{name,values:{width,height,x:Math.min(0,Math.max(p.width-width,p.width*.5-(p.width*u-l.x)*by)),y:Math.min(0,Math.max(p.height-height,p.height*.5-(p.height*v-l.y)*by))}};};
  return[zoom('Middle',1.35,.5,.5),zoom('Left side',1.5,.33,.5),zoom('Right side',1.5,.67,.5)];
}
export function takesOn(raw,layerId,directionId){
  const project=validateProject(raw),layer=project.layers.find(l=>l.id===layerId);if(!directionsFor(layer,project).some(d=>d.id===directionId))throw Error('Choose an unlocked photo first.');
  const place=values=>validateProject({...project,layers:project.layers.map(l=>l.id===layerId?{...l,...values}:l)});
  if(directionId==='closer')return closer(layer,project).map(({name,values})=>({id:'closer/'+name,name,says:'Moves and enlarges this layer. No pixels are invented.',project:place(values)}));
  return DIRECTIONS.find(d=>d.id===directionId).takes.map(([name,list])=>{
    const effects=list.map(([effect,settings])=>newEffect(effect,{settings}));
    return{id:directionId+'/'+name,name,says:'Adds '+list.map(([effect])=>definition(effect).label.toLowerCase()).join(' and ')+'.',project:place({fx:normalizeStack({version:1,...layer.fx,effects:[...(layer.fx?.effects??[]),...effects]})})};
  });
}

// Settings that say how much. The others say what kind, and a change of strength leaves them alone.
const AMOUNTS={exposure:['stops'],haze:['amount'],'white-balance':['warmth','tint'],'color-wheels':['shadowsAmount','shadowsLight','midtonesAmount','midtonesLight','highlightsAmount','highlightsLight'],glow:['amount'],halation:['amount'],'lens-blur':['radius'],sharpen:['amount'],vignette:['amount'],grain:['amount'],'depth-blur':['radius'],'depth-haze':['amount'],'living-light':['brightness','darken']};
const LAYER={brightness:[100,0,300],contrast:[100,0,300],saturation:[100,0,300],blur:[0,0,100]};
const between=(neutral,value,by,min,max)=>Math.min(max,Math.max(min,neutral+(value-neutral)*by));
/** The same proposal, weaker or stronger. Only what the proposal added or changed is scaled. */
export function scaleProposal(before,after,by){
  return validateProject({...after,layers:after.layers.map(l=>{
    const old=before.layers.find(o=>o.id===l.id);if(!old||l.type!=='image')return l;const next={...l},known=new Set((old.fx?.effects??[]).map(e=>e.id));
    for(const [key,[,min,max]]of Object.entries(LAYER))if(l[key]!==old[key])next[key]=between(old[key],l[key],by,min,max);
    if(l.fx)next.fx={...l.fx,effects:l.fx.effects.map(e=>{
      if(known.has(e.id))return e;const settings={...e.settings},numbers=definition(e.effect).numbers;
      if(e.effect==='curves'&&settings.curves)settings.curves=Object.fromEntries(Object.entries(settings.curves).map(([channel,points])=>[channel,Array.isArray(points)?points.map(([x,y])=>[x,between(x,y,by,0,1)]):points]));
      for(const key of AMOUNTS[e.effect]||[])settings[key]=between(numbers[key].neutral,settings[key],by,numbers[key].min,numbers[key].max);
      return{...e,settings};
    })};
    return next;
  })});
}
/** Three strengths of one AI proposal, without asking again. Only for proposals that have a strength. */
export function strengthsOf(before,after){
  const same=(a,b)=>JSON.stringify(a.layers)===JSON.stringify(b.layers),list=[['A little',.5],['As asked',1],['Further',1.6]].map(([name,by])=>({id:'strength/'+name,name,project:by===1?after:scaleProposal(before,after,by)}));
  return list.filter((v,i)=>i===1||!same(v.project,after));
}
