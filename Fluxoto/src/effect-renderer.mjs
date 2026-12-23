import {createEngine} from '../../FluxFX/engine.mjs';

// Connects FluxFoto layers to the shared effects engine, and avoids repeating work between redraws.
let engine=null,resets=0,revision=0;
const pictures=new Map(),masks=new Map(),finished=new Map(),KEEP=6;
function same(a,b){
  if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>same(a[k],b[k]));
}
const release=entry=>{if(entry?.canvas)entry.canvas.width=entry.canvas.height=1;};
const remember=(map,key,value,limit)=>{map.delete(key);map.set(key,value);while(map.size>limit){const [old,entry]=map.entries().next().value;release(entry);map.delete(old);}};
function ready(){
  if(engine?.lost){engine.dispose();engine=null;resets++;pictures.clear();masks.clear();}
  if(resets>3)return{supported:false,reason:'The graphics card was reset several times. Reload this page to try again.'};
  return engine??=createEngine();
}
export function effectsSupport(){const {supported,reason=''}=ready();return{supported,reason};}

// Returns a canvas with the finished picture, or null while a mask picture is still loading.
export function drawEffects(layer,{size,output,picture,maskFor}){
  const fx=ready();if(!fx.supported)throw Error(`Effects cannot be drawn here. ${fx.reason}`);
  const key={src:layer.src,width:layer.width,height:layer.height,size,fill:layer.fill,paint:layer.paint??null,levels:layer.levels??null,curves:layer.curves??null},limit=Math.min(1,fx.maxTexture/Math.max(size.width,size.height));
  let known=pictures.get(layer.id);
  if(!known||!fx.hasSource(layer.id)||!same(known.key,key)){
    const content=picture();let image=content;
    try{if(limit<1){image=document.createElement('canvas');image.width=Math.floor(size.width*limit);image.height=Math.floor(size.height*limit);image.getContext('2d').drawImage(content,0,0,image.width,image.height);}fx.setSource(layer.id,image,{width:image.width,height:image.height});}
    finally{content.width=content.height=1;image.width=image.height=1;}
    known={key,revision:++revision};
  }
  remember(pictures,layer.id,known,24);
  const place=id=>`${layer.id}/${id}`,used=[];
  for(const effect of layer.fx.effects){
    if(!effect.enabled||!effect.mask?.enabled)continue;
    const id=place(effect.id);let held=masks.get(id);
    // Turning a mask around does not change its picture.
    const shape={...effect.mask,invert:false};
    if(!held||!fx.hasMask(id)||!same(held.mask,shape)){const canvas=maskFor(effect.mask);if(!canvas)return null;fx.setMask(id,canvas,{width:canvas.width,height:canvas.height,feather:effect.mask.feather});held={mask:shape,revision:++revision};}
    remember(masks,id,held,48);used.push(held.revision);
  }
  const look={effects:layer.fx.effects.map(({mask,author,note,...e})=>({...e,masked:mask?.enabled?(mask.invert?2:1):0})),used,output,picture:known.revision},before=finished.get(layer.id);
  if(before&&same(before.look,look)){remember(finished,layer.id,before,KEEP);return before.canvas;}
  const canvas=before?.canvas??document.createElement('canvas');if(canvas.width!==output.width)canvas.width=output.width;if(canvas.height!==output.height)canvas.height=output.height;
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);finished.delete(layer.id);
  fx.paint(ctx,{source:layer.id,stack:layer.fx,width:output.width,height:output.height,maskKey:place});
  remember(finished,layer.id,{look,canvas},KEEP);return canvas;
}
