import {sceneAt,simulationKey} from './simulations.mjs';
import {clipShows,clipSourceTime} from './frame-time.mjs';
import {decodeLoops,footageFrame,outlineText,paintArea} from './areas.mjs';

// Pictures of simulation clips. Drawing a simulation takes longer than a frame may wait, so the monitor shows the newest
// finished picture and asks for the next one. Exports wait for the exact picture of every frame.
const LONGEST=3840;
/** Every running simulation needs a graphics context of its own, and browsers only allow a few. */
export const MOST_SIMULATIONS=4;
const IDLE=10000;
let library=null;
const load=()=>library??=import(new URL('./scene-renderer.js',document.baseURI).href).catch(()=>{library=null;throw Error('Simulations could not be loaded. Reload the page and try again.');});
const newRunner=async()=>(await load()).createScenes({workerURL:new URL('./scene-worker.js',document.baseURI).href});
const newCanvas=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
const free=canvas=>{if(canvas)canvas.width=canvas.height=1;};
function copyOf(from,canvas){if(canvas.width!==from.width||canvas.height!==from.height){canvas.width=from.width;canvas.height=from.height;}const c=canvas.getContext('2d');c.globalCompositeOperation='copy';c.drawImage(from,0,0);return canvas;}
/** Two pictures with the same mark have the same pixels. */
function markOf(data){const words=new Uint32Array(data.buffer,data.byteOffset,data.byteLength>>2);let a=0x811c9dc5,b=0x9e3779b9;for(const w of words){a=Math.imul(a^w,0x01000193);b=Math.imul(b^w,0x85ebca6b)^b>>>13;}return `${a>>>0}/${b>>>0}`;}

export function sceneSize(clip,sx,sy,canvas,detail=1){
  const wide=clip.width*sx,tall=clip.height*sy,scale=Math.min(1,Math.min(LONGEST,Math.max(canvas.width,canvas.height))/Math.max(wide,tall))*detail;
  return {width:Math.max(2,Math.round(wide*scale)),height:Math.max(2,Math.round(tall*scale))};
}
export class SceneStage {
  constructor(onChange=()=>{}){this.onChange=onChange;this.items=new Map();this.runners=[];this.disposed=false;}
  /** `below` is what a see-through simulation shows: {canvas,mark}, where the mark says whether that picture is still the same. */
  wanted(clip,time,size,below=null){const scene=sceneAt(clip.scene,clipSourceTime(clip,time));return {scene,...size,below,key:JSON.stringify([scene,size.width,size.height,below?.mark??null]),simulation:simulationKey(scene)};}
  /** The newest finished picture of a clip, or null. `exact` says whether it is the one asked for. */
  get(clip,time,size,below=null){
    const want=this.wanted(clip,time,size,below),item=this.item(clip.id);
    if(item.shown!==want.key&&item.failed!==want.key){
      // The picture below changes with the next frame, so what is asked for keeps a copy of its own.
      if(below){const spare=item.want?.below?.canvas??item.spare??newCanvas(1,1);item.spare=null;want.below={...below,canvas:copyOf(below.canvas,spare)};}
      item.want=want;this.work(clip.id,item);
    }
    // Water calculated ahead of its cut, or over other tracks, has not seen this footage. No water is better than the wrong one.
    return {canvas:item.shown&&item.through===!!below?item.canvas:null,serial:item.serial,exact:item.shown===want.key,problem:item.failed===want.key?item.problem:''};
  }
  /** The picture of this moment, for exports. */
  async exact(clip,time,size,signal,below=null){
    const want=this.wanted(clip,time,size,below),item=this.item(clip.id);
    while(item.running)await item.running;
    if(below||item.shown!==want.key)await this.paint(clip.id,item,want,signal);
    return {canvas:item.canvas,serial:item.serial};
  }
  /** What lies under a see-through simulation, seen through the simulation's own box. */
  below(clip,picture,project,{width,height},mark){
    const canvas=this.under??=newCanvas(1,1);if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const c=canvas.getContext('2d');c.setTransform(1,0,0,1,0,0);c.fillStyle=project.background;c.fillRect(0,0,width,height);
    c.setTransform(width/clip.width,0,0,height/clip.height,width/2,height/2);c.rotate(-clip.rotation*Math.PI/180);c.translate(-clip.x,-clip.y);c.drawImage(picture,0,0,project.width,project.height);
    return {canvas,mark:mark??markOf(c.getImageData(0,0,width,height).data)};
  }
  /** Start calculating a clip that is about to show, unless one that is showing now will hand its simulation over. */
  prepare(clip,size){
    const {simulation}=this.wanted(clip,clip.start,size);if(this.items.has(clip.id)||this.runners.some(r=>r.simulation===simulation)||this.runners.filter(r=>r.owner).length>=MOST_SIMULATIONS)return;
    this.get(clip,clip.start,size);
  }
  item(id){if(!this.items.has(id))this.items.set(id,{canvas:null,shown:'',through:false,serial:0,want:null,spare:null,running:null,failed:'',problem:'',cut:null});return this.items.get(id);}
  work(id,item){
    if(item.running)return;
    item.running=(async()=>{while(item.want&&this.items.get(id)===item){const want=item.want;item.want=null;if(item.shown===want.key)continue;
      try{await this.paint(id,item,want);item.failed='';}catch(error){item.failed=want.key;item.problem=error.message;}
      if(want.below)item.spare=want.below.canvas;
      if(this.items.get(id)===item)this.onChange();}})().finally(()=>{item.running=null;});
  }
  async paint(id,item,want,signal){
    for(let attempt=0;;attempt++){
      const runner=this.claim(id,want.simulation);
      try{
        const scenes=await(runner.scenes??=newRunner()),drawn=await scenes.draw(want.scene,{width:want.width,height:want.height,source:want.below?.canvas??null,signal});
        if(this.items.get(id)!==item)return;const canvas=item.canvas??=newCanvas(want.width,want.height);if(canvas.width!==want.width||canvas.height!==want.height){canvas.width=want.width;canvas.height=want.height;}
        const c=canvas.getContext('2d');c.globalCompositeOperation='copy';c.drawImage(drawn,0,0);item.shown=want.key;item.through=!!want.below;item.serial++;return;
      }catch(error){
        if(this.items.get(id)!==item)return;this.close(runner);
        // A reset graphics card gets one new start. A calculation that failed would only fail again.
        if(attempt||signal?.aborted||!/graphics context/i.test(error.message))throw error;
      }
    }
  }
  claim(id,simulation){
    const mine=this.runners.find(r=>r.owner===id);if(mine){mine.simulation=simulation;return mine;}
    const idle=this.runners.filter(r=>!r.owner);let runner=idle.find(r=>r.simulation===simulation)??idle[0];
    if(!runner){if(this.runners.length>=MOST_SIMULATIONS)throw Error(`Up to ${MOST_SIMULATIONS} simulations can show at the same time. Move or remove one, or export this part as a movie and use that.`);runner={scenes:null};this.runners.push(runner);}
    runner.owner=id;runner.simulation=simulation;return runner;
  }
  close(runner){this.runners=this.runners.filter(r=>r!==runner);runner.scenes?.then(s=>s.dispose(),()=>{});}
  /** Release clips that are no longer on screen. Their simulations wait a while for the next clip. */
  keep(ids){
    for(const [id,item]of this.items)if(!ids.has(id)){free(item.canvas);free(item.cut?.canvas);free(item.spare);this.items.delete(id);const runner=this.runners.find(r=>r.owner===id);if(runner){runner.owner=null;runner.since=performance.now();}}
    for(const runner of this.runners)if(!runner.owner&&performance.now()-runner.since>IDLE)this.close(runner);
  }
  /** The picture with a followed object taken out, so the object appears in front of the simulation. */
  behind(clip,time,project,picture){
    const outline=project.outlines?.find(o=>o.id===clip.scene.behind),item=this.items.get(clip.id);if(!outline||!item)return picture;
    const footage=footageOf(project,outline.assetId,time);if(!footage)return picture;
    const text=outlineText(outline,footage.type==='image'?0:clipSourceTime(footage,time));if(!text)return picture;
    const frame=footageFrame(footage,project.assets.find(a=>a.id===footage.assetId)),{width,height}=picture.canvas,key=JSON.stringify([picture.serial,text,frame,clip.x,clip.y,clip.width,clip.height,clip.rotation,width,height]);
    const cut=item.cut??={canvas:newCanvas(width,height),shape:newCanvas(1,1),key:'',serial:0};if(cut.key===key)return {...picture,canvas:cut.canvas,serial:`cut ${cut.serial}`};
    const {canvas,shape}=cut;canvas.width=width;canvas.height=height;shape.width=Math.max(1,Math.round(width/2));shape.height=Math.max(1,Math.round(height/2));
    // The outline is a share of the footage; the simulation may be placed, sized and turned differently.
    const s=shape.getContext('2d'),rad=Math.PI/180;s.setTransform(shape.width/clip.width,0,0,shape.height/clip.height,shape.width/2,shape.height/2);s.rotate(-clip.rotation*rad);s.translate(frame.x-clip.x,frame.y-clip.y);s.rotate(frame.turn*rad);s.translate(-frame.w/2,-frame.h/2);
    paintArea(s,frame.w,frame.h,'outline',decodeLoops(text));
    const c=canvas.getContext('2d');c.drawImage(picture.canvas,0,0);c.globalCompositeOperation='destination-out';c.filter=`blur(${Math.max(width,height)/1200}px)`;c.drawImage(shape,0,0,width,height);c.filter='none';c.globalCompositeOperation='source-over';
    cut.key=key;cut.serial++;return {...picture,canvas,serial:`cut ${cut.serial}`};
  }
  dispose(){this.keep(new Set());free(this.under);for(const runner of [...this.runners])this.close(runner);}
}
/** The footage that shows at this moment and carries an outline: the one on top, when there are several. */
export const footageOf=(project,assetId,time)=>project.clips.filter(c=>(c.type==='video'||c.type==='image')&&(assetId===undefined||c.assetId===assetId)&&c.opacity>0&&clipShows(c,time,project.fps)).sort((a,b)=>Number(b.track.slice(1))-Number(a.track.slice(1)))[0]??null;
