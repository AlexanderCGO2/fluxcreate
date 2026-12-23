import {settingsAt,EASINGS} from '../../FluxFX/format.mjs';

// Where on the picture an effect applies. An area belongs to one effect of one clip and is stored beside its settings.
// ellipse and box are numbers that can be animated. outline points at an outline that was drawn by click and may follow its object.
const LIMIT=86400,GRID=4096;
const fail=message=>{throw Error(message);};
const n=(label,min,max,start,step=.1,unit='%')=>Object.freeze({label,min,max,neutral:start,start,step,unit});
/** Shares of the picture, so an area fits any copy or export size. Width counts the picture's width, height its height. */
export const AREA_NUMBERS=Object.freeze({x:n('Across',-50,150,50),y:n('Down',-50,150,50),width:n('Width',1,300,50),height:n('Height',1,300,50),rotation:n('Turn',-180,180,0,.5,'°')});
export const AREA_SHAPES=Object.freeze(['ellipse','box','outline']);
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:fail('This area has an invalid number.');
export const newArea=(shape,values={})=>normalizeArea({shape,...values});
export function normalizeArea(raw){
  if(raw==null)return null;if(typeof raw!=='object'||Array.isArray(raw)||!AREA_SHAPES.includes(raw.shape))fail('This area comes from a newer version of FluxCreate.');
  const {shape,invert=false,feather=shape==='outline'?4:30}=raw;if(typeof invert!=='boolean')fail('Invalid area.');
  const base={shape,invert,feather:number(feather,0,100)};
  if(shape==='outline'){if(typeof raw.outline!=='string'||!raw.outline||raw.outline.length>200)fail('This area has lost its outline.');return {...base,outline:raw.outline,settings:{},keyframes:{}};}
  const settings=Object.fromEntries(Object.entries(AREA_NUMBERS).map(([k,s])=>[k,number(raw.settings?.[k]??s.start,s.min,s.max)])),keyframes={};
  for(const [key,list]of Object.entries(raw.keyframes??{})){
    const spec=Object.hasOwn(AREA_NUMBERS,key)?AREA_NUMBERS[key]:fail('This part of an area cannot be animated.');if(!Array.isArray(list)||!list.length||list.length>2000)fail('Invalid area keyframes.');
    keyframes[key]=list.map(k=>({time:number(k?.time,0,LIMIT),value:number(k?.value,spec.min,spec.max),ease:EASINGS.includes(k?.ease??'linear')?k.ease??'linear':fail('Invalid area keyframes.')})).sort((a,b)=>a.time-b.time);
    if(keyframes[key].some((k,i,all)=>i&&k.time===all[i-1].time))fail('Two area keyframes share one moment.');
  }
  return {...base,settings,keyframes};
}
/** The numbers of a shape at one moment of the clip's effect clock. */
export const areaAt=(area,at)=>settingsAt({settings:area.settings,keyframes:area.keyframes,opacity:1},at).settings;

// Outlines. One per picture of the footage, as closed loops in 4096ths of the picture. They are tied to the footage, not to the
// clip, so trims, splits, slips and speed changes keep them in place.
export const toBase64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
export const fromBase64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
/** loops: [[x,y,x,y,…],…] with values from 0 to 1. Differences between neighbours are short, so a loop takes about two bytes a point. */
export function encodeLoops(loops){
  const out=[],put=v=>{let z=v<0?-v*2-1:v*2;while(z>127){out.push(z&127|128);z=Math.floor(z/128);}out.push(z);};
  for(const loop of loops){put(loop.length/2);let px=0,py=0;for(let i=0;i<loop.length;i+=2){const x=Math.round(loop[i]*GRID),y=Math.round(loop[i+1]*GRID);put(x-px);put(y-py);px=x;py=y;}}
  return toBase64(Uint8Array.from(out));
}
export function decodeLoops(text){
  const bytes=fromBase64(text),loops=[];let at=0;
  const take=()=>{let v=0,f=1,b;do{if(at>=bytes.length||f>2**28)fail('This outline is damaged.');b=bytes[at++];v+=(b&127)*f;f*=128;}while(b&128);return v%2?-(v+1)/2:v/2;};
  while(at<bytes.length){const count=take();if(count<3||count>20000)fail('This outline is damaged.');const loop=new Float32Array(count*2);let x=0,y=0;for(let i=0;i<count;i++){x+=take();y+=take();loop[i*2]=x/GRID;loop[i*2+1]=y/GRID;}loops.push(loop);}
  return loops;
}
/** The line where scores pass zero, as closed loops from 0 to 1. Scores above zero are inside. */
export function traceScores(scores,w,h,{tolerance=.18,smallest=6}={}){
  // A border of clearly outside values closes every loop at the edge of the picture.
  const W=w+2,H=h+2,at=(x,y)=>x<1||y<1||x>w||y>h?-1e-3:scores[(y-1)*w+x-1],inside=v=>v>0,next=new Map();
  const point=(x,y,side)=>{const [ax,ay,bx,by]=side===0?[x,y,x+1,y]:side===1?[x+1,y,x+1,y+1]:side===2?[x,y+1,x+1,y+1]:[x,y,x,y+1],a=at(ax,ay),b=at(bx,by),t=a/(a-b);return [Math.min(1,Math.max(0,(ax+(bx-ax)*t-.5)/w)),Math.min(1,Math.max(0,(ay+(by-ay)*t-.5)/h))];};
  const key=(x,y,side)=>side===2?(y+1)*W*2+x*2:side===1?y*W*2+(x+1)*2+1:y*W*2+x*2+(side===3?1:0);
  const LINES=[[],[[3,2]],[[2,1]],[[3,1]],[[1,0]],[[3,0],[1,2]],[[2,0]],[[3,0]],[[0,3]],[[0,2]],[[0,1],[2,3]],[[0,1]],[[1,3]],[[1,2]],[[2,3]],[]];
  for(let y=0;y<H-1;y++)for(let x=0;x<W-1;x++){
    const c=(inside(at(x,y))?8:0)|(inside(at(x+1,y))?4:0)|(inside(at(x+1,y+1))?2:0)|(inside(at(x,y+1))?1:0);
    for(const [from,to]of LINES[c])next.set(key(x,y,from),{to:key(x,y,to),p:point(x,y,from)});
  }
  const loops=[];
  while(next.size){const [first]=next.keys();let k=first;const pts=[];while(next.has(k)){const e=next.get(k);next.delete(k);pts.push(e.p);k=e.to;}
    let area=0;pts.forEach((p,i)=>{const q=pts[(i+1)%pts.length];area+=p[0]*q[1]-q[0]*p[1];});if(pts.length<3||Math.abs(area)/2*w*h<smallest)continue;
    const kept=simplify(pts,tolerance/Math.max(w,h));if(kept.length>=3)loops.push(kept.flat());}
  return loops;
}
function simplify(points,tolerance){
  // Two far apart points split the loop, then points close to a straight line go.
  const far=points.reduce((b,p,i)=>Math.hypot(p[0]-points[0][0],p[1]-points[0][1])>Math.hypot(points[b][0]-points[0][0],points[b][1]-points[0][1])?i:b,0),all=[...points,points[0]],keep=new Uint8Array(all.length);
  keep[0]=keep[far]=keep[all.length-1]=1;const work=[[0,far],[far,all.length-1]];
  while(work.length){const [a,b]=work.pop();if(b-a<2)continue;const [ax,ay]=all[a],dx=all[b][0]-ax,dy=all[b][1]-ay,len=Math.hypot(dx,dy);let most=0,at=0;
    for(let i=a+1;i<b;i++){const d=len?Math.abs((all[i][0]-ax)*dy-(all[i][1]-ay)*dx)/len:Math.hypot(all[i][0]-ax,all[i][1]-ay);if(d>most){most=d;at=i;}}
    if(most>tolerance){keep[at]=1;work.push([a,at],[at,b]);}}
  return all.filter((_,i)=>keep[i]&&i<all.length-1);
}

export const OUTLINE_LIMITS=Object.freeze({outlines:64,frames:20000,characters:48*1024*1024});
/** frames[i] is the outline on picture first+i of the footage, '' where the object is not visible. */
export function normalizeOutlines(raw,clips,assets){
  if(raw===undefined)raw=[];if(!Array.isArray(raw)||raw.length>1000)fail('Invalid outlines.');
  const used=new Set(clips.flatMap(c=>[c.scene?.behind,...(c.fx?.effects.map(e=>e.area?.outline)??[])].filter(Boolean))),seen=new Set();let size=0;
  const list=raw.filter(o=>used.has(o?.id)).map(o=>{
    if(seen.has(o.id))fail('Duplicate outline.');seen.add(o.id);if(typeof o.name!=='string'||o.name.length>120||typeof o.assetId!=='string')fail('Invalid outline.');
    if(!Array.isArray(o.frames)||!o.frames.length||o.frames.length>OUTLINE_LIMITS.frames||o.frames.some(f=>typeof f!=='string'||!/^[a-z\d+/]*=*$/i.test(f)))fail('Invalid outline.');
    size+=o.frames.reduce((s,f)=>s+f.length,0);return {id:o.id,name:o.name,assetId:o.assetId,fps:number(o.fps,1,240),first:Number.isInteger(o.first)&&o.first>=0?o.first:fail('Invalid outline.'),frames:o.frames};});
  if(list.length>OUTLINE_LIMITS.outlines||size>OUTLINE_LIMITS.characters)fail('This project has too many outlines. Remove one first.');
  for(const id of used)if(!seen.has(id))fail('This area has lost its outline.');
  if(clips.some(c=>c.fx?.effects.some(e=>e.area?.shape==='outline'&&list.find(o=>o.id===e.area.outline).assetId!==c.assetId)))fail('An outline only fits the footage it was made on.');
  return list;
}
export const outlineIndex=(outline,sourceTime)=>Math.floor(sourceTime*outline.fps+1e-3);
/** The last moment of the sequence that shows this clip, also when it ends between two frames. */
export const lastMoment=(clip,fps)=>Math.max(clip.start,(Math.ceil((clip.start+clip.duration)*fps-1e-3)-1)/fps);
/** Before its first and after its last picture an outline stays as it was there. */
export const outlineText=(outline,sourceTime)=>outline.frames[Math.min(outline.frames.length-1,Math.max(0,outlineIndex(outline,sourceTime)-outline.first))];
/** Put pictures into an outline from picture `at` on. Later pictures that are not replaced stay. A gap is filled with its neighbour. */
export function withFrames(outline,at,frames){
  if(!outline.frames.length)return {...outline,first:at,frames:[...frames]};
  const first=Math.min(outline.first,at),end=Math.max(outline.first+outline.frames.length,at+frames.length),out=Array.from({length:end-first},(_,i)=>{const k=i+first;return k>=at&&k<at+frames.length?frames[k-at]:outline.frames[k-outline.first];});
  for(let i=1;i<out.length;i++)out[i]??=out[i-1];for(let i=out.length-2;i>=0;i--)out[i]??=out[i+1];return {...outline,first,frames:out};
}

/** Where the footage of a clip lies in the sequence: its middle, size and turn. Outlines are shares of this. */
export function footageFrame(clip,asset){const w=asset?.width||clip.width,h=asset?.height||clip.height,f=Math.min(clip.width/w,clip.height/h);return {x:clip.x,y:clip.y,turn:clip.rotation,w:w*f,h:h*f};}
/** Draws the area in white on an empty canvas of the picture's shape. */
export function paintArea(ctx,width,height,shape,data){
  ctx.clearRect(0,0,width,height);ctx.fillStyle='#fff';ctx.beginPath();
  if(shape==='outline')for(const loop of data){ctx.moveTo(loop[0]*width,loop[1]*height);for(let i=2;i<loop.length;i+=2)ctx.lineTo(loop[i]*width,loop[i+1]*height);ctx.closePath();}
  else{
    const x=data.x/100*width,y=data.y/100*height,w=data.width/200*width,h=data.height/200*height,turn=data.rotation*Math.PI/180;
    if(shape==='ellipse')ctx.ellipse(x,y,w,h,turn,0,Math.PI*2);
    else{const c=Math.cos(turn),s=Math.sin(turn);[[-w,-h],[w,-h],[w,h],[-w,h]].forEach(([a,b],i)=>ctx[i?'lineTo':'moveTo'](x+a*c-b*s,y+a*s+b*c));ctx.closePath();}
  }
  ctx.fill('evenodd');
}
