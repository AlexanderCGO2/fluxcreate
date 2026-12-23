import {scoresToAlpha} from '../../FluxFX/ai/pixels.mjs';

// One Smart Select session, as steps that never change, so going back is just showing an earlier one.
// under: the selection before the object being chosen. scores: the model's answer for that object. add: false takes the object away.
// strokes: the person's brush. It is always applied last, so the model can never overrule it.
export const emptyStep=under=>({under:under??null,add:true,points:[],box:null,guesses:[],guess:0,scores:null,strokes:[],alpha:under??null});
export const STEP_LIMIT=12;

export function combine(under,object,add){
  if(!object)return under;const out=new Uint8Array(object.length);
  for(let i=0;i<out.length;i++)out[i]=add?Math.max(under?under[i]:0,object[i]):Math.min(under?under[i]:0,255-object[i]);
  return out;
}
export const objectAlpha=(step,w,h)=>combine(step.under,step.scores&&scoresToAlpha(step.scores,256,256,w,h),step.add);
// What a click means: refine the object in hand, or start with a new one to add or take away.
export function planClick(step,u,v,keep){
  const settled=!step.scores||!step.add;
  if(!settled)return{under:step.under,add:true,points:[...step.points,[u,v,keep?1:0]],box:step.box,previous:step.scores};
  const under=step.scores?step.settled:step.under;
  if(!keep&&!under)return null;
  return{under,add:keep,points:[[u,v,1]],box:null,previous:null};
}
export const planBox=(step,box,keep)=>{const under=step.scores?step.settled:step.under;if(!keep&&!under)return null;return{under,add:keep,points:[],box,previous:null};};
export function layerMatrix(l,w,h){const a=l.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a),sx=l.width/w,sy=l.height/h,x=l.x+l.width/2,y=l.y+l.height/2;return[c*sx,s*sx,-s*sy,c*sy,x-c*l.width/2+s*l.height/2,y-s*l.width/2-c*l.height/2];}
export function invertMatrix([a,b,c,d,e,f]){const n=a*d-b*c;return[d/n,-b/n,-c/n,a/n,(c*f-d*e)/n,(b*e-a*f)/n];}
export const mapPoint=([a,b,c,d,e,f],x,y)=>[a*x+c*y+e,b*x+d*y+f];
export const anySelected=alpha=>!!alpha&&alpha.some(v=>v>127);
