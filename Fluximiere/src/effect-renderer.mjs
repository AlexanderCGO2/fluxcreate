import {createEngine} from '../../FluxFX/engine.mjs';
import {activeEffects} from '../../FluxFX/format.mjs';
import {stackAt} from './effects.mjs';
import {decodeLoops,paintArea} from './areas.mjs';
import {decodeDepth} from './depths.mjs';

// One engine for the page. Every monitor and export has its own stage, so their pictures never mix.
let engine=null,resets=0,generation=0,stages=0;
export const LONGEST=8192;
function ready(){
  if(engine?.lost){engine.dispose();engine=null;resets++;generation++;}
  if(resets>3)return {supported:false,reason:'The graphics card was reset several times. Reload this page to try again.'};
  return engine??=createEngine();
}
export function effectsSupport(){const {supported,reason=''}=ready();return {supported,reason};}
function same(a,b){
  if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>same(a[k],b[k]));
}
const newCanvas=(width,height)=>{const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;};
const free=canvas=>{if(canvas)canvas.width=canvas.height=1;};

export class EffectStage {
  constructor(){this.prefix=`v${++stages}/`;this.pictures=new Map();this.results=new Map();this.areas=new Map();this.depths=new Map();this.canvas=null;this.copy=null;this.stencil=null;}
  /** Draw one clip's picture with its effects.
   *  picture() returns {image,width,height}. A `version` says the picture is unchanged since the last call; without one it is always read again.
   *  width and height set the detail of the result; x, y, w, h place it in the context. */
  draw(ctx,clip,{time,fps,picture,version=null,opaque=false,exact=true,pixelScale=1,outlines,depth=null,sourceTime,width,height,x,y,w,h}){
    const stack=stackAt(clip,time,fps,{pixelScale,outlines,depth,sourceTime});
    // A graphics reset in the middle of a frame gets one new start.
    for(let attempt=0;;attempt++){
      const fx=ready();if(!fx.supported)throw Error(`Effects cannot be drawn here. ${fx.reason}`);
      try{return this.paint(fx,ctx,clip.id,stack,{picture,version,opaque,exact,width,height,x,y,w,h});}
      catch(error){if(!fx.lost||attempt)throw error;}
    }
  }
  paint(fx,ctx,id,stack,{picture,version,opaque,exact,width,height,x,y,w,h}){
    const key=this.prefix+id,known=this.pictures.get(id),kept=version!==null&&known&&known.generation===generation&&same(known.version,version)&&fx.hasSource(key);
    if(!kept){
      this.forget(id);const {image,width:iw,height:ih}=picture(),limit=Math.min(1,Math.min(fx.maxTexture,LONGEST)/Math.max(iw,ih)),sw=Math.max(1,Math.round(iw*limit)),sh=Math.max(1,Math.round(ih*limit));
      let source=image;
      // Going through a canvas gives the same colors, orientation and size handling as drawing without effects.
      if(exact||limit<1){const copy=this.copy??=newCanvas(sw,sh);if(copy.width!==sw||copy.height!==sh){copy.width=sw;copy.height=sh;}const c=copy.getContext('2d');c.globalCompositeOperation='copy';c.drawImage(image,0,0,sw,sh);source=copy;}
      fx.setSource(key,source,{width:sw,height:sh,...(opaque?{opaque:true}:{})});this.pictures.set(id,{version,generation});
    }
    const look={stack,width,height},before=this.results.get(id);
    if(kept&&before&&same(before.look,look)){ctx.drawImage(before.canvas,x,y,w,h);return;}
    // A picture that never changes keeps its result, so a graded still costs nothing while it plays.
    const still=version!==null&&width*height<=LONGEST*LONGEST/4;let canvas=still?before?.canvas:this.canvas;canvas??=newCanvas(width,height);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    if(still)this.results.set(id,{canvas,look:null});else this.canvas=canvas;
    const out=canvas.getContext('2d');out.clearRect(0,0,width,height);this.place(fx,id,stack,Math.min(exact?2048:1024,Math.max(width,height)),h/w);fx.paint(out,{source:key,stack,width,height,depth:this.measure(fx,id,stack,kept),maskKey:effect=>`${key}/${effect}`});
    if(still)this.results.get(id).look=look;
    ctx.drawImage(canvas,x,y,w,h);
  }
  /** Hand the depth of the picture to the graphics card. The picture's edges sharpen the map, so a new picture needs it again. */
  measure(fx,id,stack,kept){
    if(!stack.depth||!activeEffects(stack).some(e=>e.def.group==='Depth'))return null;
    const key=this.prefix+id;if(kept&&fx.hasDepth(key)&&same(this.depths.get(id),stack.depth))return key;
    const {width,height}=stack.depth;fx.setDepth(key,decodeDepth(stack.depth),{width,height,source:key});this.depths.set(id,stack.depth);return key;
  }
  /** Hand the areas of a clip's effects to the graphics card, each only when it changed. */
  place(fx,id,stack,long,shape){
    const known=this.areas.get(id)??new Map(),next=new Map(),width=Math.max(1,Math.round(shape>1?long/shape:long)),height=Math.max(1,Math.round(shape>1?long:long*shape));this.areas.set(id,next);
    for(const {id:effect,area,enabled}of stack.effects)if(area&&enabled){
      const key=`${this.prefix}${id}/${effect}`,look={area,width,height,generation};next.set(effect,look);if(fx.hasMask(key)&&same(known.get(effect),look))continue;
      const c=this.stencil??=newCanvas(width,height);if(c.width!==width||c.height!==height){c.width=width;c.height=height;}
      paintArea(c.getContext('2d'),width,height,area.shape,area.shape==='outline'?decodeLoops(area.data):area.data);fx.setMask(key,c,{width,height,feather:area.feather});
    }
    for(const effect of known.keys())if(!next.has(effect))fx.removeMask(`${this.prefix}${id}/${effect}`);
  }
  forget(id){for(const effect of this.areas.get(id)?.keys()??[])engine?.removeMask?.(`${this.prefix}${id}/${effect}`);this.areas.delete(id);engine?.removeDepth?.(this.prefix+id);this.depths.delete(id);engine?.removeSource?.(this.prefix+id);this.pictures.delete(id);free(this.results.get(id)?.canvas);this.results.delete(id);}
  /** Release clips that are no longer on screen. */
  keep(ids){for(const id of [...this.pictures.keys()])if(!ids.has(id))this.forget(id);}
  dispose(){this.keep(new Set());free(this.canvas);free(this.copy);free(this.stencil);this.canvas=this.copy=this.stencil=null;}
}
export const changesNothing=(clip,time,fps)=>!activeEffects(stackAt(clip,time,fps)).length;
