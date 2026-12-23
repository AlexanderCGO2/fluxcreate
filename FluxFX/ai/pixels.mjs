// Plain number work around the models. Nothing here needs a browser.
export const MEAN=[.485,.456,.406],STD=[.229,.224,.225];
export function toTensor(rgba){const n=rgba.length/4,out=new Float32Array(n*3);for(let i=0;i<n;i++)for(let k=0;k<3;k++)out[k*n+i]=(rgba[i*4+k]/255-MEAN[k])/STD[k];return out;}
// Resizes a map of numbers, blending between neighbors.
export function resizeMap(a,aw,ah,w,h){
  const out=new Float32Array(w*h),xs=new Int32Array(w),fs=new Float32Array(w);for(let x=0;x<w;x++){const u=Math.max(0,Math.min(aw-1,(x+.5)*aw/w-.5));xs[x]=u|0;fs[x]=u-xs[x];}
  for(let y=0;y<h;y++){const v=Math.max(0,Math.min(ah-1,(y+.5)*ah/h-.5)),y0=(v|0)*aw,y1=Math.min(ah-1,(v|0)+1)*aw,fy=v-(v|0);for(let x=0;x<w;x++){const x0=xs[x],x1=x0+1<aw?x0+1:x0,f=fs[x],top=a[y0+x0]*(1-f)+a[y0+x1]*f,low=a[y1+x0]*(1-f)+a[y1+x1]*f;out[y*w+x]=top*(1-fy)+low*fy;}}
  return out;
}
export const sigmoid=x=>1/(1+Math.exp(-Math.max(-40,Math.min(40,x))));
// A model's yes-or-no scores as a selection. The step from 0 to 1 is about one pixel wide.
export function scoresToAlpha(scores,sw,sh,w,h){const big=resizeMap(scores,sw,sh,w,h),out=new Uint8Array(w*h);for(let i=0;i<out.length;i++)out[i]=Math.round(sigmoid(big[i]*8)*255);return out;}
export function area(scores){let n=0;for(const v of scores)if(v>0)n++;return n;}
export function bounds(alpha,w,h,floor=127){let x0=w,y0=h,x1=-1,y1=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(alpha[y*w+x]>floor){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}return x1<0?null:{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1};}
export function paddedBounds(box,w,h,share=.1){const px=Math.ceil(box.width*share),py=Math.ceil(box.height*share),x=Math.max(0,box.x-px),y=Math.max(0,box.y-py);return{x,y,width:Math.min(w,box.x+box.width+px)-x,height:Math.min(h,box.y+box.height+py)-y};}
// How close each pixel is to the selection: 1 inside, falling to 0 at the given distance.
export function nearness(alpha,w,h,reach){
  const INF=1e9,d=new Float32Array(w*h),D=Math.SQRT2;for(let i=0;i<d.length;i++)d[i]=alpha[i]>127?0:INF;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;let v=d[i];if(x)v=Math.min(v,d[i-1]+1);if(y){v=Math.min(v,d[i-w]+1);if(x)v=Math.min(v,d[i-w-1]+D);if(x<w-1)v=Math.min(v,d[i-w+1]+D);}d[i]=v;}
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;let v=d[i];if(x<w-1)v=Math.min(v,d[i+1]+1);if(y<h-1){v=Math.min(v,d[i+w]+1);if(x<w-1)v=Math.min(v,d[i+w+1]+D);if(x)v=Math.min(v,d[i+w-1]+D);}d[i]=v;}
  for(let i=0;i<d.length;i++)d[i]=Math.max(0,Math.min(1,2-2*d[i]/reach));return d;
}
// The edge model may choose its own subject, so it only counts close to what the person selected.
export function mergeMatte(alpha,w,h,matte,box){
  const reach=Math.max(4,Math.max(box.width,box.height)*.04),near=nearness(alpha,w,h,reach),out=new Uint8Array(w*h);
  for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){const i=(y+box.y)*w+x+box.x;out[i]=Math.round(matte[y*box.width+x]*near[i]*255);}
  return out;
}
export function depthSize(width,height,edge=518,step=14){const f=edge/Math.min(width,height),cap=Math.min(1,1036/(Math.max(width,height)*f));return[width,height].map(v=>Math.max(step,Math.round(v*f*cap/step)*step));}
