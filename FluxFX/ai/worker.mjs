import * as ort from 'onnxruntime-web/webgpu';
import {MODELS,RUNTIME,filesOf,modelFor} from './models.mjs';
import {createStore} from './store.mjs';
import {area,bounds,depthSize,mergeMatte,paddedBounds,resizeMap,sigmoid,toTensor} from './pixels.mjs';

// Runs the models away from the interface, so the page never freezes. Pictures stay on this device.
const store=createStore({base:self.location.href}),runtime=RUNTIME.file,sessions=new Map();
let device=null,ready=null,seen=null;
const tensor=(data,dims,type='float32')=>new ort.Tensor(type,data,dims);
async function findDevice(){if(device)return device;try{const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});device=adapter?.features.has('shader-f16')?'gpu':'cpu';}catch{device='cpu';}return device;}
async function status(job){const model=modelFor(job,await findDevice()),missing=[];for(const f of [runtime,...filesOf(model)])if(!await store.has(f))missing.push(f);return{device,name:model.name,by:model.by,licence:model.licence,page:model.page,bytes:missing.reduce((s,f)=>s+f.bytes,0),ready:!missing.length};}
async function start(signal,onBytes){ready??=(async()=>{ort.env.wasm.numThreads=1;ort.env.wasm.wasmBinary=await store.get(runtime,{signal,onBytes});})().catch(e=>{ready=null;throw e;});return ready;}
async function load(job,{onProgress=()=>{},signal}={}){
  const model=modelFor(job,await findDevice());if(sessions.has(model.id))return{model,run:sessions.get(model.id)};
  const files=[runtime,...filesOf(model)],total=files.reduce((s,f)=>s+f.bytes,0);let got=0;const onBytes=n=>{got+=n;onProgress(Math.min(1,got/total));};
  await start(signal,onBytes);got=runtime.bytes;const run={};
  for(const [name,part] of Object.entries(model.parts)){
    const fetchPart=async f=>{const before=got,data=await store.get(f,{onBytes,signal});got=before+f.bytes;onProgress(Math.min(1,got/total));return data;};
    const graph=await fetchPart(part.graph),options={executionProviders:[device==='gpu'?'webgpu':'wasm']};
    if(part.data)options.externalData=[{path:part.data.url.split('/').at(-1),data:new Uint8Array(await fetchPart(part.data))}];
    signal?.throwIfAborted();run[name]=await ort.InferenceSession.create(new Uint8Array(graph),options);
  }
  sessions.set(model.id,run);return{model,run};
}
function scaled(bitmap,w,h,crop={x:0,y:0,width:bitmap.width,height:bitmap.height}){const c=new OffscreenCanvas(w,h),x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.fillStyle='#808080';x.fillRect(0,0,w,h);x.drawImage(bitmap,crop.x,crop.y,crop.width,crop.height,0,0,w,h);return tensor(toTensor(x.getImageData(0,0,w,h).data),[1,3,h,w]);}
const values=async t=>Float32Array.from(await t.getData());

const READERS={
  sam2:{
    async look({model,run},{key,bitmap}){if(seen?.key===key)return;const out=await run.encoder.run({pixel_values:scaled(bitmap,model.size,model.size)}),emb={};for(let i=0;i<3;i++){const name='image_embeddings.'+i;emb[name]=tensor(await values(out[name]),out[name].dims);}seen={key,emb};},
    // points hold [across, down, 1 to keep or 0 to leave out], from 0 to 1. The first click gives three guesses, smallest first.
    async select({model,run},{key,points,box,previous}){
      if(seen?.key!==key)throw Error('Look at the picture again before selecting.');
      const n=points.length,ask={input_points:tensor(Float32Array.from(points.flatMap(p=>[p[0]*model.size,p[1]*model.size])),[1,1,n,2]),input_labels:tensor(BigInt64Array.from(points,p=>BigInt(p[2])),[1,1,n],'int64'),...seen.emb};
      if(previous&&n){const out=await run.corrector.run({...ask,input_masks:tensor(previous.map(v=>Math.max(-32,Math.min(32,v))),[1,1,256,256])});return{guesses:[(await values(out.pred_masks)).slice(0,65536)],best:0};}
      const out=await run.decoder.run({...ask,input_boxes:box?tensor(Float32Array.from(box,v=>v*model.size),[1,1,4]):tensor(new Float32Array(0),[1,0,4])}),score=await values(out.iou_scores),all=await values(out.pred_masks);
      const list=[0,1,2].map(i=>({scores:all.slice(i*65536,(i+1)*65536),good:score[i]})).map(g=>({...g,area:area(g.scores)})).sort((a,b)=>a.area-b.area);
      return{guesses:list.map(g=>g.scores),best:list.reduce((b,g,i)=>g.good>list[b].good?i:b,0)};
    },
  },
  matte:{
    // With a selection, cleans its edge. Without one, finds the main subject.
    async cutout({model,run},{bitmap,alpha}){
      const w=bitmap.width,h=bitmap.height,found=alpha&&bounds(alpha,w,h);if(alpha&&!found)throw Error('Select something first.');
      const box=found?paddedBounds(found,w,h):{x:0,y:0,width:w,height:h},s=run.matte,out=await s.run({[s.inputNames[0]]:scaled(bitmap,model.size,model.size,box)}),matte=resizeMap((await values(out[s.outputNames[0]])).map(sigmoid),model.size,model.size,box.width,box.height);
      return{alpha:alpha?mergeMatte(alpha,w,h,matte,box):Uint8Array.from(matte,v=>Math.round(v*255)),width:w,height:h};
    },
  },
  depth:{async depth({model,run},{bitmap}){const [w,h]=depthSize(bitmap.width,bitmap.height,model.size),out=await run.depth.run({pixel_values:scaled(bitmap,w,h)});return{values:await values(out[run.depth.outputNames[0]]),width:w,height:h,name:model.name};}},
};
const STEPS={look:'select',select:'select',cutout:'cutout',depth:'depth'},active=new Map();
let queue=Promise.resolve();
async function handle({id,step,job,...input}){
  const control=new AbortController();active.set(id,control);const onProgress=share=>self.postMessage({id,progress:share});
  try{
    if(step==='status')return self.postMessage({id,result:await status(job)});
    if(step==='load'){await load(job,{onProgress,signal:control.signal});return self.postMessage({id,result:await status(job)});}
    if(step==='forget'){sessions.clear();seen=null;await store.clear();return self.postMessage({id,result:true});}
    const known=STEPS[step];if(!known)throw Error('Unknown AI step.');
    const loaded=await load(known,{onProgress,signal:control.signal});control.signal.throwIfAborted();
    let result;try{result=await READERS[loaded.model.reader][step](loaded,input);}
    catch(e){if(device!=='gpu'||/first|again/.test(e.message))throw e;console.warn(e);device='cpu';sessions.clear();seen=null;throw Error('Your graphics card could not run this model. Try again to use the processor, which is slower.');}
    self.postMessage({id,result:result??true});
  }catch(e){console.warn(e);self.postMessage({id,error:control.signal.aborted?'Cancelled.':String(e?.message||e).slice(0,300),cancelled:control.signal.aborted});}
  finally{active.delete(id);input.bitmap?.close?.();}
}
self.onmessage=({data})=>{if(data.cancel){active.get(data.cancel)?.abort();return;}if(data.step==='status'){handle(data);return;}queue=queue.then(()=>handle(data));};
