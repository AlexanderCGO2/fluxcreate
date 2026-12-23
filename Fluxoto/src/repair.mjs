// Clean Repair, the exact part. A repair is a small picture laid over the photo at whole source pixels.
// The model proposes pixels. This file decides where they may appear, and proves that nothing else changed.
const fail=message=>{throw Error(message);};
export const REPAIR_LIMITS={count:24,layerChars:60000000,edge:16384,pixels:33554432};
const whole=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max?v:fail('This repair has an invalid position or size.');
const text=(v,max)=>v===undefined?'':typeof v==='string'&&v.length<=max?v:fail('This repair has invalid details.');
const time=v=>v===undefined||v===''?'':typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v))?v:fail('This repair has an invalid date.');

export function normalizeRepairs(raw){
  if(!Array.isArray(raw)||raw.length>REPAIR_LIMITS.count)fail(`A photo can hold at most ${REPAIR_LIMITS.count} repairs.`);
  const seen=new Set(),repairs=raw.map(r=>{
    if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.id!=='string'||!r.id||r.id.length>100||seen.has(r.id))fail('This repair is invalid.');seen.add(r.id);
    const src=r.src??'';if(typeof src!=='string'||src&&!/^data:image\/png;base64,/i.test(src))fail('A repair must hold a local PNG.');
    const width=whole(r.width,1,REPAIR_LIMITS.edge),height=whole(r.height,1,REPAIR_LIMITS.edge);if(width*height>REPAIR_LIMITS.pixels)fail('This repair is too large.');
    if(r.enabled!==undefined&&typeof r.enabled!=='boolean')fail('This repair is invalid.');
    return{id:r.id,x:whole(r.x,0,REPAIR_LIMITS.edge),y:whole(r.y,0,REPAIR_LIMITS.edge),width,height,src,enabled:r.enabled??true,request:text(r.request,2000),model:text(r.model,200),gateway:text(r.gateway,100),createdAt:time(r.createdAt),approvedAt:time(r.approvedAt)};
  });
  if(repairs.reduce((n,r)=>n+r.src.length,0)>REPAIR_LIMITS.layerChars)fail('The repairs on this photo are too large together. Remove one first.');
  return repairs.length?repairs:null;
}
export const activeRepairs=repairs=>(repairs||[]).filter(r=>r.enabled&&r.src);
export const hasRepairs=layer=>layer.type==='image'&&activeRepairs(layer.repairs).length>0;

/** The rectangle that holds every marked pixel, or null. */
export function areaBounds(alpha,width,height){
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++)if(alpha[i]){if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;bottom=y;}
  return right<0?null:{x:left,y:top,width:right-left+1,height:bottom-top+1};
}
export function growRect(rect,by,width,height){const x=Math.max(0,Math.floor(rect.x-by)),y=Math.max(0,Math.floor(rect.y-by));return{x,y,width:Math.min(width,Math.ceil(rect.x+rect.width+by))-x,height:Math.min(height,Math.ceil(rect.y+rect.height+by))-y};}

/** The marked area is replaced completely. Around it, new pixels fade out over `grow` pixels and then stop: 0 means untouched. */
export function repairAlpha(marked,width,height,grow){
  const far=1e9,distance=new Float32Array(width*height),out=new Uint8ClampedArray(width*height);
  for(let i=0;i<distance.length;i++)distance[i]=marked[i]>127?0:far;
  const near=(i,j,cost)=>{const d=distance[j]+cost;if(d<distance[i])distance[i]=d;},D=Math.SQRT2;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x;if(x)near(i,i-1,1);if(y){near(i,i-width,1);if(x)near(i,i-width-1,D);if(x<width-1)near(i,i-width+1,D);}}
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){const i=y*width+x;if(x<width-1)near(i,i+1,1);if(y<height-1){near(i,i+width,1);if(x<width-1)near(i,i+width+1,D);if(x)near(i,i+width-1,D);}}
  for(let i=0;i<out.length;i++)out[i]=distance[i]===0?255:distance[i]<=grow?Math.max(1,Math.round(255*(1-distance[i]/(grow+1)))):0;
  return out;
}

/** What the model gets to see: the area with room around it, in a shape image models return unchanged. May reach past the edge of the photo. */
export function frameAround(rect,width,height){
  const pad=Math.max(48,Math.max(rect.width,rect.height)*.5),w=Math.max(rect.width,Math.min(width,rect.width+pad*2)),h=Math.max(rect.height,Math.min(height,rect.height+pad*2));
  const [ratio,sendWidth,sendHeight]=[[1,1024,1024],[1.5,1536,1024],[2/3,1024,1536]].sort((a,b)=>Math.abs(Math.log(w/h/a[0]))-Math.abs(Math.log(w/h/b[0])))[0];
  const fw=Math.ceil(Math.max(w,h*ratio)),fh=Math.ceil(Math.max(h,w/ratio)),place=(start,size,span,total)=>span>=total?Math.round((total-span)/2):Math.min(total-span,Math.max(0,Math.round(start+size/2-span/2)));
  return{x:place(rect.x,rect.width,fw,width),y:place(rect.y,rect.height,fh,height),width:fw,height:fh,sendWidth,sendHeight};
}

/** Compares the pixels around the area, which should not have changed. A steady color shift is corrected; the rest says how well it lines up. */
export function matchSurroundings(fill,source,alpha){
  const sum=[0,0,0];let count=0;
  for(let i=0;i<alpha.length;i++)if(!alpha[i]&&source[i*4+3]===255){count++;for(let c=0;c<3;c++)sum[c]+=source[i*4+c]-fill[i*4+c];}
  if(count<64)return{offset:[0,0,0],error:null};
  const offset=sum.map(v=>Math.max(-24,Math.min(24,v/count)));let error=0;
  for(let i=0;i<alpha.length;i++)if(!alpha[i]&&source[i*4+3]===255)for(let c=0;c<3;c++)error+=Math.abs(source[i*4+c]-fill[i*4+c]-offset[c]);
  return{offset,error:error/count/3};
}
export function patchPixels(fill,alpha,offset=[0,0,0]){const out=new Uint8ClampedArray(alpha.length*4);for(let i=0;i<alpha.length;i++)if(alpha[i]){for(let c=0;c<3;c++)out[i*4+c]=fill[i*4+c]+offset[c];out[i*4+3]=alpha[i];}return out;}

/** Counts pixels outside the area that differ in any channel, however little. `area` places the alpha inside the compared strip. */
export function changedOutside(before,after,width,area=null){
  if(before.length!==after.length)throw Error('Only pictures of the same size can be compared.');let changed=0;
  for(let i=0,p=0;i<before.length;i+=4,p++){
    if(before[i]===after[i]&&before[i+1]===after[i+1]&&before[i+2]===after[i+2]&&before[i+3]===after[i+3])continue;
    if(area){const x=p%width-area.x,y=Math.floor(p/width)-area.y;if(x>=0&&y>=0&&x<area.width&&y<area.height&&area.alpha[y*area.width+x])continue;}
    changed++;
  }
  return changed;
}

export function repairPrompt(wish,{marked}){
  const area=marked?'the solid magenta area':'the transparent area of the mask',want=wish.trim();
  return`${want?`Fill ${area} of this photo with: ${want}.`:`Fill ${area} of this photo with only the empty background that surrounds it. Add no object, person, animal or text there.`} Continue the surrounding shapes, light, focus and grain so the repair cannot be seen.${marked?' No magenta may remain.':''} Keep everything else, the framing and the size exactly as they are.`;
}
