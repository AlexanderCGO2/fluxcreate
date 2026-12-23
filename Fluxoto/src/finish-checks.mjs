import {newLayer} from './model.mjs';
import {scenePhoto,staleWater} from './scene-object.mjs';

// Things worth a look before exporting. Plain measurements, never a verdict on taste, and never a reason to block.
const PLACEHOLDER=newLayer('text').text;
function corners(l){const a=l.rotation*Math.PI/180,cx=l.x+l.width/2,cy=l.y+l.height/2;return[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>{const x=u*l.width/2,y=v*l.height/2;return[cx+x*Math.cos(a)-y*Math.sin(a),cy+x*Math.sin(a)+y*Math.cos(a)];});}
// `sizeOf` gives the pixels a picture really has, or null while that is unknown.
export function finishChecks(project,sizeOf=()=>null){
  const found=[],say=(layer,text)=>found.push({id:layer?.id??null,text}),shown=project.layers.filter(l=>l.visible&&l.opacity>0),hidden=project.layers.length-shown.length;
  if(!shown.length)say(null,project.background==='transparent'?'The canvas is empty and transparent.':'The canvas is empty.');
  for(const l of shown){
    if(l.type==='image'&&!l.src){say(l,`“${l.name}” has lost its picture.`);continue;}
    const points=corners(l),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    if(l.type!=='stroke'){
      if(right<=0||bottom<=0||left>=project.width||top>=project.height){say(l,`“${l.name}” lies outside the canvas and will not be seen.`);continue;}
      if(l.type==='text'&&(left<-1||top<-1||right>project.width+1||bottom>project.height+1))say(l,`The box of “${l.name}” reaches past the edge, so some words may be cut off.`);
    }
    if(l.type==='text'&&!l.text.trim())say(l,`“${l.name}” has no words in it.`);
    if(l.type==='text'&&l.text===PLACEHOLDER)say(l,`“${l.name}” still has the sample words.`);
    if(l.type==='image'&&!l.scene&&!l.suiteSource&&!/^data:image\/svg/i.test(l.src)){const size=sizeOf(l);if(size?.width&&size.height){const grown=Math.max(l.width/size.width,l.height/size.height);if(grown>=1.5)say(l,`“${l.name}” is shown at ${Math.round(grown*100)}% of its real size and may look soft.`);}}
    if(l.scene?.photo&&!scenePhoto(project,l))say(l,`The photo that “${l.name}” was made for is gone.`);
    if(l.repairs?.some(r=>r.enabled))say(l,`“${l.name}” contains pixels made by AI, in the repairs you kept.`);
  }
  for(const l of staleWater(project))if(shown.includes(l))say(l,`“${l.name}” is still catching up with its photo. Wait a moment.`);
  if(hidden)say(null,`${hidden} hidden ${hidden===1?'layer':'layers'} will not be in the picture.`);
  return found;
}
