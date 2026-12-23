// Tone curves for the effect stack: smooth, never overshooting, and evaluated in 16 bits.
const LINE=[[0,0],[1,1]];
export const CURVE_NAMES=Object.freeze(['rgb','red','green','blue']);
export function normalizePoints(raw){
  if(raw===undefined)return LINE.map(p=>[...p]);
  if(!Array.isArray(raw)||raw.length<2||raw.length>16)throw Error('A curve needs 2 to 16 points.');
  const points=raw.map(p=>{if(!Array.isArray(p)||p.length!==2||p.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0||n>1))throw Error('Curve points must be between 0 and 1.');return[...p];});
  if(points[0][0]!==0||points.at(-1)[0]!==1)throw Error('A curve must start at 0 and end at 1.');
  if(points.some((p,i)=>i&&p[0]-points[i-1][0]<.001))throw Error('Curve points must run from left to right without overlapping.');
  return points;
}
export const isLine=points=>points.every(([x,y])=>Math.abs(x-y)<1e-6);
// Monotone cubic interpolation (Fritsch and Carlson). A rising curve never dips between its points.
export function curveAt(points,x){
  const n=points.length,slope=[],tangent=[];
  for(let i=0;i<n-1;i++)slope.push((points[i+1][1]-points[i][1])/(points[i+1][0]-points[i][0]));
  for(let i=0;i<n;i++)tangent.push(i===0?slope[0]:i===n-1?slope[n-2]:slope[i-1]*slope[i]<=0?0:(slope[i-1]+slope[i])/2);
  for(let i=0;i<n-1;i++){
    if(!slope[i]){tangent[i]=tangent[i+1]=0;continue;}
    const a=tangent[i]/slope[i],b=tangent[i+1]/slope[i],length=Math.hypot(a,b);
    if(length>3){tangent[i]=3*a/length*slope[i];tangent[i+1]=3*b/length*slope[i];}
  }
  const sample=value=>{
    let i=0;while(i<n-2&&value>points[i+1][0])i++;
    const h=points[i+1][0]-points[i][0],t=Math.min(1,Math.max(0,(value-points[i][0])/h)),t2=t*t,t3=t2*t;
    return Math.min(1,Math.max(0,(2*t3-3*t2+1)*points[i][1]+(t3-2*t2+t)*h*tangent[i]+(3*t2-2*t3)*points[i+1][1]+(t3-t2)*h*tangent[i+1]));
  };
  return typeof x==='number'?sample(x):Array.from(x,sample);
}
// Four floats per entry: red, green and blue after the combined curve, then 1.
export function curveTable(curves,size=1024){
  const inputs=Array.from({length:size},(_,i)=>i/(size-1)),rgb=curveAt(curves.rgb,inputs),table=new Float32Array(size*4).fill(1);
  ['red','green','blue'].forEach((name,c)=>curveAt(curves[name],rgb).forEach((v,i)=>{table[i*4+c]=v;}));
  return table;
}
