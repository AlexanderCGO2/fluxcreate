import {newLayer} from './model.mjs';
import {SCENES,newScene} from '../../FluxFX/scenes.mjs';
import {depthCanvas,finishedCanvas,imageFor,maskCanvas,readyImages} from './renderer.mjs';

// Simulations as layers: the picture is stored in `src` and the settings that made it in `scene`.
let scenes=null;
const engine=()=>scenes??=import(new URL('./scene-renderer.js',document.baseURI).href).then(m=>m.createScenes({workerURL:new URL('./scene-worker.js',document.baseURI).href})).catch(e=>{scenes=null;throw Error('Simulations cannot be drawn here. '+e.message);});
export const isPhoto=l=>l?.type==='image'&&!!l.src&&!l.scene&&!l.suiteSource;
export const scenePhoto=(project,layer)=>project.layers.find(l=>l.id===layer.scene?.photo&&isPhoto(l))??null;
// The photo a new simulation belongs to: the selected one, or else the topmost.
export function choosePhoto(project,selected){const layer=project.layers.find(l=>l.id===selected);if(isPhoto(layer))return layer;return(layer?.scene&&scenePhoto(project,layer))||project.layers.find(l=>isPhoto(l)&&l.visible)||null;}
export function sceneLayer(project,kind,photo){
  const frame=photo??{x:0,y:0,width:project.width,height:project.height,rotation:0};
  return newLayer('image',{name:SCENES[kind].label,x:frame.x,y:frame.y,width:frame.width,height:frame.height,rotation:frame.rotation,scene:newScene(kind,{photo:photo?.id??null,order:photo?.fx?.depth?'depth':'front',...(kind==='type'?{place:{y:50}}:{})})});
}
export function insertScene(project,layer){const at=project.layers.findIndex(l=>l.id===layer.scene.photo),layers=[...project.layers];layers.splice(Math.max(0,at),0,layer);return{...project,layers};}

// Water shows the photo through it, so its picture has to follow every change to the photo.
export const showsPhoto=l=>l.scene?.kind==='water';
const marks=new Map();
function mark(text){let a=0x811c9dc5,b=0x9e3779b9;for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,0x01000193);b=Math.imul(b^c,0x85ebca6b)^b>>>13;}return(a>>>0).toString(36)+(b>>>0).toString(36)+text.length.toString(36);}
// Pictures are long and rarely change, so each is read once.
const short=(key,value)=>{if(typeof value!=='string'||value.length<2000)return value;let known=marks.get(value);if(!known){known=mark(value);marks.set(value,known);if(marks.size>40)marks.delete(marks.keys().next().value);}return known;};
// What the photo looks like, without its place, name or layer opacity.
export function photoLook(photo){const {id,name,x,y,rotation,opacity,blend,visible,locked,...look}=photo;return mark(JSON.stringify(look,short));}
const FRAME=['x','y','width','height','rotation'];
export const frameOf=photo=>Object.fromEntries(FRAME.map(k=>[k,photo[k]]));
// The water layers whose photo has changed since they were drawn.
export function staleWater(project){return project.layers.filter(l=>{if(!showsPhoto(l))return false;const photo=scenePhoto(project,l);return!!photo&&(l.scene.over!==photoLook(photo)||FRAME.some(k=>l[k]!==photo[k]));});}

let seen=null;
async function through(layer,photo){
  if(!photo||!showsPhoto(layer))return{};const look=photoLook(photo);
  if(seen?.look!==look){const canvas=await finishedCanvas(photo,FULL_EDGE),image=await createImageBitmap(canvas);canvas.width=canvas.height=1;seen?.image.close();seen={look,image};}
  return{source:seen.image};
}
let held=null;
const drop=()=>{held?.image.close();held=null;};
// What hides the scene, as an opaque gray picture. Kept while someone moves a slider.
async function cover(scene,photo){
  const key=scene.order==='depth'?photo?.fx?.depth&&[photo.src,photo.repairs,photo.fx.depth,photo.paint,photo.levels,photo.curves,photo.width,photo.height]:scene.order==='subject'?[scene.subject.src,scene.subject.strokes.length]:null;
  if(!key){drop();return{};}
  if(!held||held.order!==scene.order||key.length!==held.key.length||key.some((v,i)=>v!==held.key[i]&&JSON.stringify(v)!==JSON.stringify(held.key[i]))){
    let picture;if(scene.order==='depth'){await readyImages({layers:[photo]});picture=depthCanvas(photo,{edge:2048});if(!picture)throw Error('The depth map is still opening. Try again.');}
    else{if(scene.subject.src)await readyImages({layers:[{type:'shape',mask:{...scene.subject,enabled:true}}]});const mask=maskCanvas(scene.subject);picture=document.createElement('canvas');picture.width=mask.width;picture.height=mask.height;const x=picture.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,picture.width,picture.height);x.drawImage(mask,0,0);}
    const image=await createImageBitmap(picture);picture.width=picture.height=1;drop();held={order:scene.order,key,image};
  }
  return scene.order==='depth'?{depth:held.image}:{subject:held.image};
}
export const FULL_EDGE=3072,PREVIEW_EDGE=800;
// One at a time: every drawing shares the engine and the picture that hides it.
let turn=Promise.resolve();
export function drawScene(layer,photo,options={}){const drawn=turn.then(()=>{options.signal?.throwIfAborted();return draw(layer,photo,options);});turn=drawn.catch(()=>{});return drawn;}
async function draw(layer,photo,{edge=FULL_EDGE,signal}){
  const image=photo&&imageFor(photo.src),natural=edge===PREVIEW_EDGE?edge:Math.max(layer.width,layer.height,image?.naturalWidth??0,image?.naturalHeight??0),f=Math.min(edge,natural)/Math.max(layer.width,layer.height);
  const width=Math.max(2,Math.round(layer.width*f)),height=Math.max(2,Math.round(layer.height*f)),drawer=await engine(),hidden={...await cover(layer.scene,photo),...await through(layer,photo)};signal?.throwIfAborted();
  const drawn=await drawer.draw(layer.scene,{width,height,...hidden,signal}),copy=document.createElement('canvas');copy.width=width;copy.height=height;copy.getContext('2d').drawImage(drawn,0,0,width,height);return copy;
}
// WebP keeps soft smoke small. Browsers that cannot write it return a PNG instead.
export function scenePicture(canvas){const src=canvas.toDataURL('image/webp',.95);canvas.width=canvas.height=1;return src;}
