import {toBase64,fromBase64} from './areas.mjs';

// How near each part of the footage is, picture by picture. Like outlines, depth is tied to the footage and not to a clip, so trims,
// splits, slips and speed changes keep it in place. One record per source: {assetId,fps,width,height,note,shots}.
// A shot is an unbroken run of pictures measured on one scale: value = (base + step * code - low) / (high - low), 0 far to 1 near.
// The model's numbers only mean something within a shot. Stretching every picture on its own would make the depth pump.
const fail=message=>{throw Error(message);};
export const DEPTH_LIMITS=Object.freeze({characters:48*1024*1024,shots:5000,edge:1100});
/** Longest side and number of steps. A photo is looked at for longer than a moving picture, so its map is finer. */
export const DEPTH_DETAIL=Object.freeze({video:{edge:224,steps:1023},image:{edge:1036,steps:4095}});

// Each number is predicted from its neighbours, and only the small difference is written (Rice coding in blocks of 32).
const guess=(q,w,x,y)=>{const i=y*w+x;if(!y)return x?q[i-1]:0;if(!x)return q[i-w];const a=q[i-1],b=q[i-w],c=q[i-w-1];return c>=Math.max(a,b)?Math.min(a,b):c<=Math.min(a,b)?Math.max(a,b):a+b-c;};
export function packCodes(q,w,h){
  const n=w*h,z=new Uint32Array(n),out=[];let byte=0,used=0;
  const bit=b=>{byte=byte<<1|b;if(++used===8){out.push(byte);byte=used=0;}};
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){const d=q[i]-guess(q,w,x,y);z[i]=d<0?-2*d-1:2*d;}
  for(let from=0;from<n;from+=32){
    const to=Math.min(n,from+32);let best=0,least=Infinity;for(let k=0;k<16;k++){let bits=(to-from)*(k+1);for(let i=from;i<to;i++)bits+=z[i]>>>k;if(bits<least){least=bits;best=k;}}
    for(let b=3;b>=0;b--)bit(best>>b&1);for(let i=from;i<to;i++){for(let u=z[i]>>>best;u;u--)bit(1);bit(0);for(let b=best-1;b>=0;b--)bit(z[i]>>>b&1);}
  }
  while(used)bit(0);return toBase64(Uint8Array.from(out));
}
export function unpackCodes(text,w,h){
  const bytes=fromBase64(text),n=w*h,q=new Int32Array(n),end=bytes.length*8;let at=0,k=0;
  const take=count=>{if(at+count>end)fail('This depth map is damaged.');let v=0;for(;count;count--,at++)v=v<<1|bytes[at>>3]>>(7-(at&7))&1;return v;};
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    if(!(i&31))k=take(4);let u=0;while(take(1))u++;const z=u*2**k+take(k);q[i]=guess(q,w,x,y)+(z%2?-(z+1)/2:z/2);
  }
  return q;
}
/** A smaller map in which every point is the mean of the area it stands for. */
export function shrinkDepth(values,W,H,w,h){
  if(values.length!==W*H)fail('The depth map has the wrong size.');if(W===w&&H===h)return Float32Array.from(values);
  const squeeze=(from,length,size,lines,read,write)=>{for(let i=0;i<size;i++){const a=i*length/size,b=(i+1)*length/size;for(let l=0;l<lines;l++){let sum=0;for(let j=Math.floor(a);j<b;j++)sum+=read(from,j,l)*(Math.min(b,j+1)-Math.max(a,j));write(i,l,sum/(b-a));}}};
  const mid=new Float32Array(w*H),out=new Float32Array(w*h);
  squeeze(values,W,w,H,(f,j,l)=>f[l*W+j],(i,l,v)=>{mid[l*w+i]=v;});squeeze(mid,H,h,w,(f,j,l)=>f[j*w+l],(i,l,v)=>{out[i*w+l]=v;});return out;
}
const mapSize=(W,H,edge)=>{const f=Math.min(1,edge/Math.max(W,H));return [Math.max(2,Math.round(W*f)),Math.max(2,Math.round(H*f))];};
// A few stray points must not decide what is nearest and farthest.
function range(values){const s=Float32Array.from(values).sort(),k=Math.floor(s.length*.001);return [s[k],s[s.length-1-k]];}

const holds=(shot,index)=>index>=shot.first&&index<shot.first+shot.frames.length;
export const hasDepthAt=(record,index)=>!!record?.shots.some(s=>holds(s,index));
export function missingDepth(record,start,end){const out=[];for(let i=start;i<=end;i++)if(!hasDepthAt(record,i))out.push(i);return out;}
/** The map for one picture. Where nothing was measured, the last measured picture before it stands still. */
export function depthPicture(record,index){
  const shot=record.shots.findLast(s=>s.first<=index)??record.shots[0],text=shot.frames[Math.min(shot.frames.length-1,Math.max(0,index-shot.first))],span=shot.high-shot.low;
  return {text,offset:(shot.base-shot.low)/span,scale:shot.step/span,width:record.width,height:record.height};
}
/** 0 far to 1 near. */
export function decodeDepth({text,offset,scale,width,height}){return Float32Array.from(unpackCodes(text,width,height),q=>Math.min(1,Math.max(0,offset+scale*q)));}

/** Collects measured pictures into a record. The record it starts from stays as it is. */
export class DepthBuilder{
  constructor(record,{assetId,fps,type='video'}){this.base={assetId,fps,width:0,height:0,note:'',...record};this.detail=DEPTH_DETAIL[type];this.shots=(record?.shots??[]).map(s=>({...s,frames:[...s.frames]}));this.last=null;this.characters=this.shots.reduce((n,s)=>n+s.frames.reduce((m,f)=>m+f.length,0),0);}
  has(index){return this.shots.some(s=>holds(s,index));}
  /** Raw numbers of the model for one picture. `cut` says that another shot starts here. */
  add(index,values,W,H,{cut=false,note=''}={}){
    const b=this.base;if(!b.width)[b.width,b.height]=mapSize(W,H,this.detail.edge);if(note)b.note=note.slice(0,120);
    let now=shrinkDepth(values,W,H,b.width,b.height),shot=cut?null:this.shots.find(s=>s.first+s.frames.length===index);const [low,high]=range(now);
    if(![low,high].every(Number.isFinite))fail('This picture gave no usable depth.');
    if(!shot){shot={first:index,base:low,step:Math.max(1e-6,(high-low)/this.detail.steps),low,high:Math.max(high,low+1e-3),frames:[]};this.shots.push(shot);this.shots.sort((a,b)=>a.first-b.first);}
    else{
      // Small changes from picture to picture are the model's doubt and are softened. Large ones are movement and pass.
      const before=this.last?.index===index-1?this.last.values:Float32Array.from(unpackCodes(shot.frames.at(-1),b.width,b.height),q=>shot.base+shot.step*q),quiet=.02*(shot.high-shot.low);
      now=now.map((v,i)=>{const d=v-before[i],t=.35+.65*Math.min(1,Math.max(0,(Math.abs(d)-quiet)/(2*quiet)));return before[i]+d*t;});shot.low=Math.min(shot.low,low);shot.high=Math.max(shot.high,high);
    }
    const text=packCodes(Int32Array.from(now,v=>Math.max(-1e6,Math.min(1e6,Math.round((v-shot.base)/shot.step)))),b.width,b.height);
    shot.frames.push(text);this.characters+=text.length;this.last={index,values:now};return this.picture(index);
  }
  /** The pictures up to `index` and those from it on turned out to be one shot, so they share one scale. */
  join(index){const a=this.shots.find(s=>s.first+s.frames.length===index),b=this.shots.find(s=>s.first===index);if(!a||!b)return;const low=Math.min(a.low,b.low),high=Math.max(a.high,b.high);for(const s of [a,b]){s.low=low;s.high=high;}}
  picture(index){return depthPicture({...this.base,shots:this.shots},index);}
  get record(){return this.shots.length?{...this.base,shots:this.shots.map(s=>({...s,frames:[...s.frames]}))}:null;}
}
/** The depth map of a photo that was finished elsewhere: values from 0 far to 1 near. */
export function photoDepth(assetId,values,W,H,note=''){
  const {edge,steps}=DEPTH_DETAIL.image,[width,height]=mapSize(W,H,edge),small=shrinkDepth(values,W,H,width,height);
  return {assetId,fps:1,width,height,note:note.slice(0,120),shots:[{first:0,base:0,step:1/steps,low:0,high:1,frames:[packCodes(Int32Array.from(small,v=>Math.round(v*steps)),width,height)]}]};
}

// Records are large and never change, so a checked one is frozen and passes at once the next time.
const checked=new WeakSet();
const real=(v,min=-1e9,max=1e9)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:fail('Invalid depth map.');
const whole=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max?v:fail('Invalid depth map.');
export function normalizeDepths(raw,clips,room=DEPTH_LIMITS.characters){
  if(raw===undefined)return [];if(!Array.isArray(raw)||raw.length>1000)fail('Invalid depth maps.');
  const used=new Set(clips.filter(c=>c.type==='video'||c.type==='image').map(c=>c.assetId)),seen=new Set();let size=0;
  const list=raw.filter(d=>used.has(d?.assetId)).map(d=>{
    if(seen.has(d.assetId))fail('This source has two depth maps.');seen.add(d.assetId);
    if(!checked.has(d)){
      if(typeof d.note!=='string'||d.note.length>120||!Array.isArray(d.shots)||!d.shots.length||d.shots.length>DEPTH_LIMITS.shots)fail('Invalid depth map.');let end=0;
      const shots=d.shots.map(s=>{
        if(!Array.isArray(s?.frames)||!s.frames.length||s.frames.some(f=>typeof f!=='string'||!f||!/^[a-z\d+/]+=*$/i.test(f)))fail('Invalid depth map.');
        const first=whole(s.first,end,1e8);end=first+s.frames.length;const low=real(s.low);return Object.freeze({first,base:real(s.base),step:real(s.step,1e-9),low,high:real(s.high,low+1e-6),frames:Object.freeze([...s.frames])});});
      d=Object.freeze({assetId:d.assetId,fps:real(d.fps,1,240),width:whole(d.width,2,DEPTH_LIMITS.edge),height:whole(d.height,2,DEPTH_LIMITS.edge),note:d.note,shots:Object.freeze(shots)});checked.add(d);
    }
    size+=d.shots.reduce((n,s)=>n+s.frames.reduce((m,f)=>m+f.length,0),0);return d;});
  if(size>room)fail('This project has too much depth and too many outlines. Remove the depth of a clip first.');
  return list;
}
export const depthSize=record=>record.shots.reduce((n,s)=>n+s.frames.reduce((m,f)=>m+f.length,0),0);
