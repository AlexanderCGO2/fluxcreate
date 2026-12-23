import {newEffect} from './format.mjs';
import {curveAt} from './curves.mjs';

// Look Match: measures two pictures and proposes ordinary effects that bring one towards the other. Plain arithmetic, no AI.
export const MATCH_PARTS=Object.freeze(['light','color','grain']);
const BINS=32,clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),luma=(r,g,b)=>.2126*r+.7152*g+.0722*b,round=(v,n)=>Math.round(v*n)/n;

// A list of up to 40,000 visible pixels as red, green, blue between 0 and 1. Takes straight 8-bit RGBA.
export function samplePixels(data,most=40000){
  const count=data.length/4,step=Math.max(1,Math.floor(count/most)),out=[];
  for(let i=0;i<count;i+=step)if(data[i*4+3]>127)out.push(data[i*4]/255,data[i*4+1]/255,data[i*4+2]/255);
  if(out.length<300)throw Error('There is too little visible picture to match.');return Float32Array.from(out);
}
const lumas=px=>Float32Array.from({length:px.length/3},(_,i)=>luma(px[i*3],px[i*3+1],px[i*3+2]));

// A tone curve that gives one picture the spread of light and dark of the other, without harsh jumps.
export function matchTones(from,to){
  const a=lumas(from).sort(),b=lumas(to).sort(),at=(list,p)=>list[Math.min(list.length-1,Math.floor(p*list.length))],points=[];
  for(const p of [.01,.05,.15,.3,.5,.7,.85,.95,.99]){const x=at(a,p);if(x>.02&&x<.98&&x-(points.at(-1)?.[0]??0)>.05)points.push([x,at(b,p)]);}
  // Follow the reference only as far as a picture can bear: slopes stay between a third and two and a half.
  const middle=Math.floor(points.length/2);
  for(let i=middle+1;i<points.length;i++){const before=points[i-1],gap=points[i][0]-before[0];points[i][1]=clamp(points[i][1],before[1]+gap/3,before[1]+gap*2.5);}
  for(let i=middle-1;i>=0;i--){const next=points[i+1],gap=next[0]-points[i][0];points[i][1]=clamp(points[i][1],next[1]-gap*2.5,next[1]-gap/3);}
  const first=points[0]??[.5,.5],last=points.at(-1)??[.5,.5],low=clamp(at(b,.002)-at(a,.002),Math.max(0,first[1]-first[0]*2.5),Math.max(0,first[1])),high=clamp(at(b,.998)+1-at(a,.998),Math.min(1,last[1]),Math.min(1,last[1]+(1-last[0])*2.5));
  return[[0,low],...points,[1,high]].map(([x,y])=>[round(x,1e3),round(clamp(y,0,1),1e3)]);
}
const blend=(points,k)=>points.map(([x,y])=>[x,round(x+(y-x)*k,1e3)]);
function throughCurve(px,points){const table=curveAt(points,Array.from({length:1024},(_,i)=>i/1023));return px.map(v=>table[Math.round(v*1023)]);}

// The usual tint at each brightness. Strong colors count less, so one red coat does not turn everything red.
function tints(px){
  const sum=new Float64Array(BINS*3),weight=new Float64Array(BINS);
  for(let i=0;i<px.length;i+=3){const l=luma(px[i],px[i+1],px[i+2]),d=[px[i]-l,px[i+1]-l,px[i+2]-l],w=1/(1+(Math.hypot(...d)/.15)**2),b=Math.min(BINS-1,Math.floor(l*BINS));weight[b]+=w;for(let c=0;c<3;c++)sum[b*3+c]+=d[c]*w;}
  return{sum,weight,total:weight.reduce((a,b)=>a+b)};
}
function solve3(m,v){
  const a=m.map((row,i)=>[...row,v[i]]);
  for(let i=0;i<3;i++){let p=i;for(let r=i+1;r<3;r++)if(Math.abs(a[r][i])>Math.abs(a[p][i]))p=r;[a[i],a[p]]=[a[p],a[i]];for(let r=0;r<3;r++)if(r!==i){const f=a[r][i]/a[i][i];for(let c=i;c<4;c++)a[r][c]-=f*a[i][c];}}
  return a.map((row,i)=>row[3]/row[i]);
}
const pure=h=>[0,4,2].map(o=>clamp(Math.abs(((h/60+o)%6)-3)-1,0,1)),PUSH=Array.from({length:360},(_,h)=>{const p=pure(h),l=luma(...p);return p.map(v=>(v-l)*.5);});
// Finds the color wheel settings whose tint comes closest. The weights are the ones the effect itself uses.
export function matchColors(from,to){
  const a=tints(from),b=tints(to),m=[[.02,0,0],[0,.02,0],[0,0,.02]],v=[[0,0,0],[0,0,0],[0,0,0]];
  for(let i=0;i<BINS;i++){
    if(!a.weight[i]||!b.weight[i])continue;const l=(i+.5)/BINS,w=[(1-l)**2,2*l*(1-l),l*l],trust=Math.sqrt(a.weight[i]/a.total*b.weight[i]/b.total);
    for(let r=0;r<3;r++){for(let c=0;c<3;c++)m[r][c]+=trust*w[r]*w[c];for(let c=0;c<3;c++)v[c][r]+=trust*w[r]*(b.sum[i*3+c]/b.weight[i]-a.sum[i*3+c]/a.weight[i]);}
  }
  const shift=v.map(x=>solve3(m,x)),settings={};
  ['shadows','midtones','highlights'].forEach((name,k)=>{
    const d=shift.map(c=>c[k]);let best=0,amount=0,error=Infinity;
    PUSH.forEach((p,h)=>{const t=clamp((d[0]*p[0]+d[1]*p[1]+d[2]*p[2])/(p[0]**2+p[1]**2+p[2]**2),0,.7),e=(d[0]-p[0]*t)**2+(d[1]-p[1]*t)**2+(d[2]-p[2]*t)**2;if(e<error){error=e;best=h;amount=t;}});
    settings[name+'Hue']=best;settings[name+'Amount']=amount*100;
  });
  return settings;
}

// How strong and how coarse the film grain effect looks at a given number of pixels per grain. Measured from the effect's own noise.
export const GRAIN_TABLE=Object.freeze([{pixels:0.5,strength:0.136,link:-0.01},{pixels:0.65,strength:0.14,link:0},{pixels:0.8,strength:0.172,link:0.015},{pixels:0.9,strength:0.193,link:0.061},{pixels:1.1,strength:0.231,link:0.154},{pixels:1.37,strength:0.232,link:0.264},{pixels:1.6,strength:0.23,link:0.337},{pixels:1.9,strength:0.226,link:0.455},{pixels:2.3,strength:0.22,link:0.548},{pixels:2.8,strength:0.21,link:0.644},{pixels:3.4,strength:0.2,link:0.713},{pixels:4.1,strength:0.188,link:0.774},{pixels:5.3,strength:0.168,link:0.825},{pixels:6.6,strength:0.148,link:0.848}].map(Object.freeze));
const between=(x,x0,x1,y0,y1)=>x1===x0?y0:y0+(y1-y0)*clamp((x-x0)/(x1-x0),0,1);
function lookUp(key,value,want){for(let i=1;i<GRAIN_TABLE.length;i++){const a=GRAIN_TABLE[i-1],b=GRAIN_TABLE[i];if(value<=b[key]||i===GRAIN_TABLE.length-1)return between(value,a[key],b[key],a[want],b[want]);}}
// Finds the noise that remains in the calmest parts of a picture. Expects it near its own resolution.
export function measureGrain(data,width,height){
  const N=16,found=[],stepX=Math.max(N,Math.floor(width/80)),stepY=Math.max(N,Math.floor(height/80));
  for(let y=0;y+N<=height;y+=stepY)for(let x=0;x+N<=width;x+=stepX){
    const v=new Float64Array(N*N);let mean=0,gx=0,gy=0,solid=true;
    for(let j=0;j<N&&solid;j++)for(let i=0;i<N;i++){const k=((y+j)*width+x+i)*4;if(data[k+3]<255){solid=false;break;}const l=luma(data[k],data[k+1],data[k+2])/255;v[j*N+i]=l;mean+=l;gx+=l*(i-7.5);gy+=l*(j-7.5);}
    mean/=N*N;if(!solid||mean<.12||mean>.88)continue;gx/=N*N*21.25;gy/=N*N*21.25;let power=0,beside=0;
    for(let j=0;j<N;j++)for(let i=0;i<N;i++)v[j*N+i]-=mean+gx*(i-7.5)+gy*(j-7.5);
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){const a=v[j*N+i];power+=a*a;if(i)beside+=a*v[j*N+i-1];if(j)beside+=a*v[(j-1)*N+i];}
    const shape=.35+2.6*mean*(1-mean);found.push({power:power/(N*N)/shape**2,link:beside/(2*N*(N-1))/(power/(N*N)||1)});
  }
  if(found.length<12)return{strength:0,link:0,spread:Infinity,edge:Math.max(width,height)};
  found.sort((a,b)=>a.power-b.power);const calm=found.slice(Math.floor(found.length*.05),Math.max(Math.floor(found.length*.05)+4,Math.ceil(found.length*.15)));
  // Grain is even: the calm parts are all about as noisy. Grass, fabric and other texture is not.
  const spread=found[Math.floor(found.length*.2)].power/(found[Math.floor(found.length*.05)].power||1e-9);
  return{spread,strength:Math.sqrt(calm.reduce((t,f)=>t+f.power,0)/calm.length),link:calm.reduce((t,f)=>t+f.link,0)/calm.length,edge:Math.max(width,height)};
}
// Even and not stronger than film ever gets. When in doubt the answer is no, because false grain spoils a picture.
export const hasGrain=g=>g.strength>=.006&&g.strength<=.05&&g.spread<=2;
export function matchGrain(from,to){
  if(!hasGrain(to))return null;const extra=Math.sqrt(Math.max(0,to.strength**2-(hasGrain(from)?from.strength**2:0)));if(extra<.006)return null;
  const pixels=lookUp('link',to.link,'pixels'),across=clamp(to.edge/pixels,420,3200),shown=lookUp('pixels',to.edge/across,'strength');
  return{amount:clamp(Math.round(extra/(.32*shown)*100),1,100),size:Math.round(((3200-across)/2780)**2*100),color:0,seed:1};
}

// measured: {pixels, grain}. Returns ordinary effects. With a strength of 0 or nothing to change the list is empty.
export function proposeMatch(from,to,{parts=MATCH_PARTS,strength=100,name='the reference'}={}){
  const k=clamp(strength/100,0,1),list=[],note=`Matched to ${name}`.slice(0,240),add=(effect,settings)=>list.push(newEffect(effect,{settings,note}));let px=from.pixels;
  if(!k)return list;
  if(parts.includes('light')){const rgb=matchTones(px,to.pixels);px=throughCurve(px,rgb);if(rgb.some(([x,y])=>Math.abs(x-y)*k>.004))add('curves',{curves:{rgb:blend(rgb,k)}});}
  if(parts.includes('color')){const settings=matchColors(px,to.pixels);for(const key of Object.keys(settings))settings[key]=Math.round(settings[key]*(key.endsWith('Amount')?k:1));if(['shadows','midtones','highlights'].some(z=>settings[z+'Amount']))add('color-wheels',settings);}
  if(parts.includes('grain')){const settings=matchGrain(from.grain,to.grain);if(settings){settings.amount=Math.round(settings.amount*k);if(settings.amount)add('grain',settings);}}
  return list;
}
