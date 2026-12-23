import toolkit from './media-toolkit.cjs';
import {hasMedia} from './local-media.mjs';
import {SOURCE_FRAME_EPSILON} from './frame-time.mjs';
import {traceScores,encodeLoops,decodeLoops,paintArea} from './areas.mjs';

// Carries an outline from one picture of the footage to the next. The model only proposes: each step starts from the last outline,
// and following stops as soon as the result stops looking like the same thing, so a person can correct it.
export const SIDE=256,AGREE=.5,CUT=.32;
const EDGE=1024;

/** Pictures of a video in the order asked for, or the same photo. Each is only valid until the next one. */
export async function* pictures(asset,indexes,fps,signal){
  if(!hasMedia(asset))throw Error(`Relink ${asset?.name??'this source'} first.`);const blob=asset.blob??await (await fetch(asset.src,{signal})).blob();signal?.throwIfAborted();
  const shrink=(image,w,h)=>{const f=Math.min(1,EDGE/Math.max(w,h));return createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(w*f)),resizeHeight:Math.max(1,Math.round(h*f)),resizeQuality:'high'});};
  if(asset.type==='image'){const image=await createImageBitmap(blob);try{for(const index of indexes)yield {index,bitmap:await shrink(image,image.width,image.height)};}finally{image.close();}return;}
  const {Input,BlobSource,ALL_FORMATS,CanvasSink}=toolkit,input=new Input({source:new BlobSource(blob),formats:ALL_FORMATS});
  try{
    const track=await input.getPrimaryVideoTrack();if(!track||!await track.canDecode())throw Error(`This browser cannot read the pictures of ${asset.name}.`);
    const sink=new CanvasSink(track,{poolSize:1}),back=indexes.length>1&&indexes[1]<indexes[0],size=back?12:indexes.length;
    // Video only decodes forwards, so going back reads short runs and hands them out in reverse.
    for(let from=0;from<indexes.length;from+=size){
      const run=indexes.slice(from,from+size);if(back)run.reverse();const kept=[];let i=0;
      try{for await(const item of sink.canvasesAtTimestamps(run.map(n=>n/fps+SOURCE_FRAME_EPSILON))){
        signal?.throwIfAborted();const index=run[i++];if(!item)continue;const next={index,bitmap:await shrink(item.canvas,item.canvas.width,item.canvas.height)};if(back)kept.push(next);else yield next;}
        while(kept.length)yield kept.pop();
      }finally{kept.forEach(k=>k.bitmap.close());}
    }
  }finally{input.dispose();}
}

/** The middle of the thickest part, as shares of the picture. A click there is surely on the object. */
export function insidePoint(scores,side=SIDE){
  const d=new Float32Array(side*side),at=(x,y)=>x<0||y<0||x>=side||y>=side?0:d[y*side+x];let best=0,found=null;
  for(let y=0;y<side;y++)for(let x=0;x<side;x++)d[y*side+x]=scores[y*side+x]>0?Math.min(at(x-1,y)+1,at(x,y-1)+1,at(x-1,y-1)+1.41,at(x+1,y-1)+1.41):0;
  for(let y=side-1;y>=0;y--)for(let x=side-1;x>=0;x--){const i=y*side+x;if(!d[i])continue;d[i]=Math.min(d[i],at(x+1,y)+1,at(x,y+1)+1,at(x+1,y+1)+1.41,at(x-1,y+1)+1.41);if(d[i]>best){best=d[i];found=[(x+.5)/side,(y+.5)/side];}}
  return found;
}
export function extent(scores,side=SIDE){
  let x0=side,y0=side,x1=-1,y1=-1,n=0,sx=0,sy=0;for(let y=0;y<side;y++)for(let x=0;x<side;x++)if(scores[y*side+x]>0){n++;sx+=x;sy+=y;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  return n?{area:n,x:sx/n,y:sy/n,x0,y0,x1:x1+1,y1:y1+1}:null;
}
export function overlap(a,b){let both=0,any=0;for(let i=0;i<a.length;i++){const p=a[i]>0,q=b[i]>0;if(p&&q)both++;if(p||q)any++;}return any?both/any:0;}
/** The outline moved on by as much as it moved last time. */
export function moved(scores,dx,dy,side=SIDE){
  dx=Math.round(dx);dy=Math.round(dy);if(!dx&&!dy)return scores;const out=new Float32Array(scores.length).fill(-10);
  for(let y=Math.max(0,dy);y<Math.min(side,side+dy);y++)for(let x=Math.max(0,dx);x<Math.min(side,side+dx);x++)out[y*side+x]=scores[(y-dy)*side+x-dx];return out;
}
export const outlineOf=scores=>encodeLoops(traceScores(scores,SIDE,SIDE));
/** Scores for an outline that was saved, for the model to start from. */
export function scoresFrom(text){
  const c=new OffscreenCanvas(SIDE,SIDE),x=c.getContext('2d',{willReadFrequently:true});paintArea(x,SIDE,SIDE,'outline',decodeLoops(text));
  const px=x.getImageData(0,0,SIDE,SIDE).data;return Float32Array.from({length:SIDE*SIDE},(_,i)=>(px[i*4+3]/255-.5)*16);
}
/** One step: a click on the thickest part and a box around where the object should be. The guess most like the last outline wins. */
export async function step(ai,key,expected){
  const e=extent(expected),point=insidePoint(expected);if(!e||!point)return null;
  const w=(e.x1-e.x0)*.03,h=(e.y1-e.y0)*.03,share=v=>Math.min(1,Math.max(0,v/SIDE)),box=[share(e.x0-w),share(e.y0-h),share(e.x1+w),share(e.y1+h)];
  const {guesses}=await ai.ask('select',{key,points:[[...point,1]],box});
  return guesses.map(scores=>({scores,like:overlap(scores,expected)})).reduce((a,b)=>b.like>a.like?b:a);
}
/** How the colours are spread over the four quarters of a small picture of 64 by 36 points. */
export function colours(px,w=64,h=36){
  const out=new Float32Array(2048),share=4/(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;out[(y*2>=h?1024:0)+(x*2>=w?512:0)+(px[i]>>5)*64+(px[i+1]>>5)*8+(px[i+2]>>5)]+=share;}return out;
}
/** 0 when two pictures share their colours, 1 when they share none. A cut to another shot is above CUT; movement within a shot stays below. */
export function difference(a,b){let same=0;for(let i=0;i<a.length;i++)same+=Math.min(a[i],b[i]);return 1-same/4;}
export function coloursOf(bitmap){const x=new OffscreenCanvas(64,36).getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(bitmap,0,0,64,36);return colours(x.getImageData(0,0,64,36).data);}
let runs=0;
/** Follows `scores` through the pictures in `indexes`. Returns why it stopped early, or '' when it reached the end. */
export async function follow({ai,asset,fps,from,indexes,scores,signal,onFrame}){
  const run=++runs;let now=scores,where=extent(now),dx=0,dy=0,before=null;if(!where)return 'Nothing is selected on this picture.';
  for await(const {index,bitmap}of pictures(asset,[from,...indexes],fps,signal)){
    const spread=coloursOf(bitmap),cut=before&&difference(before,spread)>CUT;before=spread;if(index===from||cut){bitmap.close();if(cut)return 'Following stopped at a cut to another shot. The pictures up to there are kept.';continue;}
    const key=`follow-${run}-${index}`;await ai.ask('look',{key,bitmap},{transfer:[bitmap],signal});signal?.throwIfAborted();
    let expected=moved(now,dx,dy);if(!extent(expected))expected=now;const found=await step(ai,key,expected);signal?.throwIfAborted();
    if(!found||found.like<AGREE)return 'Following stopped because the selection changed too much at once. The pictures up to there are kept. Go to the next picture, use Fix here, then follow again.';
    const next=extent(found.scores),most=SIDE*.12,cap=v=>Math.min(most,Math.max(-most,v));dx=cap(next.x-where.x);dy=cap(next.y-where.y);now=found.scores;where=next;onFrame(index,outlineOf(now));
  }
  return '';
}
