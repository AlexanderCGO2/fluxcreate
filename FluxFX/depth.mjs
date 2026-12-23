// A depth map says how near each part of a picture is. White is near, black is far, and distances are only relative.
const fail=message=>{throw Error(message);};
export const DEPTH_ENCODINGS=Object.freeze(['gray','rg16']);
export function normalizeDepth(raw){
  if(raw==null)return null;if(typeof raw!=='object'||Array.isArray(raw))fail('Invalid depth map.');
  const {src,width,height,encoding='gray',flip=false,author='you',note=''}=raw;
  if(typeof src!=='string'||src.length>30000000||!/^data:image\/png;base64,[a-z\d+/]+=*$/i.test(src))fail('A depth map must be a local PNG picture.');
  if(![width,height].every(v=>Number.isInteger(v)&&v>=2&&v<=4096))fail('A depth map can have 2 to 4096 pixels per side.');
  if(!DEPTH_ENCODINGS.includes(encoding))fail('This depth map comes from a newer version of FluxCreate.');
  if(typeof flip!=='boolean')fail('Invalid depth direction.');if(!['you','ai'].includes(author))fail('Unknown depth map author.');
  if(typeof note!=='string'||note.length>120)fail('A depth map note is too long.');
  return{src,width,height,encoding,flip,author,note};
}
// rg16 keeps 65,536 steps in an ordinary PNG: red holds the coarse part, green the fine part.
export function packDepth(values){
  const out=new Uint8ClampedArray(values.length*4);
  for(let i=0;i<values.length;i++){const v=Math.round(Math.min(1,Math.max(0,values[i]))*65535);out[i*4]=v>>8;out[i*4+1]=v&255;out[i*4+3]=255;}
  return out;
}
export function unpackDepth(pixels,{encoding='gray',flip=false}={}){
  const out=new Float32Array(pixels.length/4);
  for(let i=0;i<out.length;i++){const k=i*4,v=encoding==='rg16'?(pixels[k]*256+pixels[k+1])/65535:(pixels[k]*.2126+pixels[k+1]*.7152+pixels[k+2]*.0722)/255;out[i]=flip?1-v:v;}
  return out;
}
// Spreads any range of finite numbers over 0 to 1.
export function stretchDepth(values){
  let low=Infinity,high=-Infinity;for(const v of values)if(Number.isFinite(v)){if(v<low)low=v;if(v>high)high=v;}
  if(!(high>low))fail('This picture gave no usable depth.');return Float32Array.from(values,v=>Number.isFinite(v)?(v-low)/(high-low):0);
}
// A simple stand-in for depth without AI: the ground runs away from the viewer towards the horizon.
export function groundDepth(width,height,horizon=.4){
  const out=new Float32Array(width*height);for(let y=0;y<height;y++){const v=(y+.5)/height,d=v<=horizon?0:(v-horizon)/(1-horizon);out.fill(d,y*width,(y+1)*width);}return out;
}
// Depth and its slope for each point. Slopes are measured before the graphics card rounds the numbers, so light stays smooth.
export function depthTable(values,width,height,sigma=1.2){
  if(values.length!==width*height)fail('The depth map has the wrong size.');
  const r=Math.ceil(sigma*3),k=Array.from({length:r*2+1},(_,i)=>Math.exp(-((i-r)**2)/(2*sigma*sigma))),sum=k.reduce((a,b)=>a+b),clamp=(v,n)=>v<0?0:v>=n?n-1:v;
  const pass=(from,horizontal)=>{const to=new Float32Array(from.length);for(let y=0;y<height;y++)for(let x=0;x<width;x++){let t=0;for(let i=-r;i<=r;i++)t+=k[i+r]*(horizontal?from[y*width+clamp(x+i,width)]:from[clamp(y+i,height)*width+x]);to[y*width+x]=t/sum;}return to;};
  const soft=pass(pass(values,true),false),out=new Float32Array(values.length*4),scale=Math.max(width,height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,l=clamp(x-1,width),e=clamp(x+1,width),t=clamp(y-1,height),b=clamp(y+1,height);let dx=(soft[y*width+e]-soft[y*width+l])/Math.max(1,e-l)*scale,dy=(soft[b*width+x]-soft[t*width+x])/Math.max(1,b-t)*scale;
    const steep=Math.hypot(dx,dy),limit=steep>8?8/steep:1;out[i*4]=values[i];out[i*4+1]=dx*limit;out[i*4+2]=dy*limit;out[i*4+3]=1;
  }
  return out;
}
export function depthAt(values,width,height,u,v){const x=Math.min(width-1,Math.max(0,Math.floor(u*width))),y=Math.min(height-1,Math.max(0,Math.floor(v*height)));return values[y*width+x];}
