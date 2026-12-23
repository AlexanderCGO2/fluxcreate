import {photoFor,readyImages} from './renderer.mjs';
import {renderSelection} from './selection-raster.mjs';
import {invertMatrix,layerMatrix} from './smart-select.mjs';
import {areaBounds,growRect,repairAlpha,frameAround,matchSurroundings,patchPixels,changedOutside,normalizeRepairs} from './repair.mjs';

const sheet=(width,height)=>{const c=document.createElement('canvas');c.width=width;c.height=height;return c;};
const context=c=>c.getContext('2d',{willReadFrequently:true});
const free=(...list)=>{for(const c of list)if(c)c.width=c.height=1;};
const breathe=()=>new Promise(resolve=>setTimeout(resolve,0));
const sizeOf=p=>({width:p.naturalWidth||p.width,height:p.naturalHeight||p.height});
const RING=12;
export const defaultGrow=photo=>Math.max(3,Math.min(24,Math.round(Math.max(photo.width,photo.height)*.004)));

function selectionAlpha(selection,layer,photo,box,scale=1){
  const m=invertMatrix(layerMatrix(layer,photo.width*scale,photo.height*scale)),c=renderSelection(box.width,box.height,selection,{matrix:[m[0],m[1],m[2],m[3],m[4]-box.x,m[5]-box.y]}),{data}=context(c).getImageData(0,0,box.width,box.height),out=new Uint8Array(box.width*box.height);
  for(let i=0;i<out.length;i++)out[i]=data[i*4+3];free(c);return out;
}

/** Everything about a repair that is decided before anything leaves this computer. */
export async function prepareRepair(layer,selection,{grow}={}){
  if(layer?.type!=='image'||!layer.src)throw Error('Choose a photo to repair.');if(layer.locked)throw Error('Unlock this photo before repairing it.');if(layer.suiteSource)throw Error('This object belongs to another studio. Repair it there, or place it as a photo.');
  await readyImages({layers:[layer]});const picture=photoFor(layer);if(!picture)throw Error('Wait for the photo to open, or relink it.');
  const photo=sizeOf(picture),scale=Math.min(1,1024/Math.max(photo.width,photo.height)),small={x:0,y:0,width:Math.max(1,Math.round(photo.width*scale)),height:Math.max(1,Math.round(photo.height*scale))};
  const rough=areaBounds(selectionAlpha(selection,layer,photo,small,scale),small.width,small.height);if(!rough)throw Error('Mark something inside the photo first.');
  const search=growRect({x:rough.x/scale,y:rough.y/scale,width:rough.width/scale,height:rough.height/scale},2/scale,photo.width,photo.height),found=selectionAlpha(selection,layer,photo,search),marked=found.map(v=>v>127?255:0),tight=areaBounds(marked,search.width,search.height);if(!tight)throw Error('The marked area is too small. Brush over a little more.');
  const spread=grow??defaultGrow(photo),area={x:search.x+tight.x,y:search.y+tight.y,width:tight.width,height:tight.height},region=growRect(area,spread+RING,photo.width,photo.height);
  const core=new Uint8Array(region.width*region.height);for(let y=0;y<tight.height;y++)for(let x=0;x<tight.width;x++)core[(area.y-region.y+y)*region.width+area.x-region.x+x]=marked[(tight.y+y)*search.width+tight.x+x];
  const alpha=repairAlpha(core,region.width,region.height,spread),share=alpha.reduce((n,v)=>n+(v?1:0),0)/(photo.width*photo.height);if(share>.5)throw Error('This marks more than half of the photo. A repair needs surroundings to continue. Mark less, or make a new picture.');
  return{layer,photo,region,alpha,grow:spread,share,frame:frameAround(growRect(area,spread,photo.width,photo.height),photo.width,photo.height)};
}

function areaCanvas(job,paint){const c=sheet(job.region.width,job.region.height),x=context(c),d=x.createImageData(c.width,c.height);for(let i=0;i<job.alpha.length;i++)if(job.alpha[i]){d.data[i*4]=paint[0];d.data[i*4+1]=paint[1];d.data[i*4+2]=paint[2];d.data[i*4+3]=255;}x.putImageData(d,0,0);return c;}
/** The only picture that leaves the computer: the area and its surroundings, never the whole project. */
export function sentPictures(job,{mask}){
  const {frame,region}=job,sx=frame.sendWidth/frame.width,sy=frame.sendHeight/frame.height,c=sheet(frame.sendWidth,frame.sendHeight),x=context(c),picture=photoFor(job.layer),left=Math.max(0,frame.x),top=Math.max(0,frame.y),w=Math.min(job.photo.width,frame.x+frame.width)-left,h=Math.min(job.photo.height,frame.y+frame.height)-top,area=areaCanvas(job,[255,0,255]),place=[(region.x-frame.x)*sx,(region.y-frame.y)*sy,region.width*sx,region.height*sy];let cut;
  try{
    x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
    // Where the frame reaches past the photo, a stretched copy keeps the colors plausible.
    x.drawImage(picture,left,top,w,h,0,0,c.width,c.height);x.drawImage(picture,left,top,w,h,(left-frame.x)*sx,(top-frame.y)*sy,w*sx,h*sy);
    if(!mask){x.imageSmoothingEnabled=false;x.drawImage(area,...place);}
    let image=c.toDataURL('image/png');for(const q of [.95,.88,.75])if(image.length>2600000)image=c.toDataURL('image/jpeg',q);
    if(!mask)return{image};
    cut=sheet(c.width,c.height);const m=context(cut);m.fillStyle='#fff';m.fillRect(0,0,cut.width,cut.height);m.globalCompositeOperation='destination-out';m.imageSmoothingEnabled=false;m.drawImage(area,...place);return{image,mask:cut.toDataURL('image/png')};
  }finally{free(c,cut,area);}
}

/** Compares the finished photo with the photo before it, pixel by pixel, the way it is really drawn. */
export async function compareOutside(before,after,{region,alpha,photo}){
  const step=512,a=sheet(photo.width,Math.min(step,photo.height)),b=sheet(a.width,a.height),ax=context(a),bx=context(b);let changed=0;
  try{for(let y=0;y<photo.height;y+=step){for(const [x,p]of [[ax,before],[bx,after]]){x.clearRect(0,0,a.width,a.height);x.drawImage(p(),0,-y);}changed+=changedOutside(ax.getImageData(0,0,a.width,a.height).data,bx.getImageData(0,0,b.width,b.height).data,a.width,{x:region.x,y:region.y-y,width:region.width,height:region.height,alpha});await breathe();}return{changed,compared:photo.width*photo.height};}
  finally{free(a,b);}
}

/** Turns the model's picture into a repair, and refuses it unless every pixel outside the area is identical. */
export async function finishRepair(job,result,details){
  const image=new Image();image.src=result.src;await image.decode();
  const {region,frame,alpha,layer}=job,c=sheet(region.width,region.height),x=context(c),sx=frame.width/image.naturalWidth,sy=frame.height/image.naturalHeight;
  try{
    x.imageSmoothingQuality='high';x.drawImage(photoFor(layer),-region.x,-region.y);const source=x.getImageData(0,0,c.width,c.height).data;
    x.clearRect(0,0,c.width,c.height);x.drawImage(image,frame.x-region.x,frame.y-region.y,frame.width,frame.height);const fill=x.getImageData(0,0,c.width,c.height).data,{offset,error}=matchSurroundings(fill,source,alpha);
    x.putImageData(new ImageData(patchPixels(fill,alpha,offset),c.width,c.height),0,0);
    const repair={id:crypto.randomUUID(),...region,src:c.toDataURL('image/png'),enabled:true,...details},repairs=normalizeRepairs([...(layer.repairs||[]),repair]),next={...layer,repairs};
    await readyImages({layers:[layer,next]});const check=await compareOutside(()=>photoFor(layer),()=>photoFor(next),job);
    if(check.changed)throw Error(`This repair would have changed ${check.changed.toLocaleString('en-US')} pixels outside the area, so it was not used. Your photo is unchanged.`);
    const warnings=[];if(Math.abs(sx/sy-1)>.04)warnings.push('The model returned a different shape, so the repair may look stretched.');if(error!==null&&error>16)warnings.push('The surroundings came back changed, so the repair may not line up. Look closely at its edge.');if(Math.max(sx,sy)>1.35)warnings.push(`The repair has about ${Math.round(100/Math.max(sx,sy))}% of this photo’s detail. It may look softer up close.`);
    return{repair:repairs.at(-1),repairs,check,warnings};
  }finally{free(c);}
}
