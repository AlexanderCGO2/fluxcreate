import {packDepth,stretchDepth,groundDepth,unpackDepth} from '../../FluxFX/depth.mjs';
import {normalizeMask} from './masks.mjs';
import {depthCanvas,photoCanvas,readyImages} from './renderer.mjs';
import {invertMatrix,layerMatrix} from './smart-select.mjs';

export function depthRecord(values,width,height,extra={}){
  const c=document.createElement('canvas');c.width=width;c.height=height;c.getContext('2d').putImageData(new ImageData(packDepth(values),width,height),0,0);
  const src=c.toDataURL('image/png');c.width=c.height=1;return{src,width,height,encoding:'rg16',flip:false,author:'you',note:'',...extra};
}
export async function findDepth(ai,layer){
  const canvas=photoCanvas(layer,1400),bitmap=await createImageBitmap(canvas);canvas.width=canvas.height=1;
  const found=await ai.ask('depth',{bitmap},{transfer:[bitmap]});return depthRecord(stretchDepth(found.values),found.width,found.height,{author:'ai',note:found.name});
}
export function simpleGround(layer){const f=512/Math.max(layer.width,layer.height),w=Math.max(2,Math.round(layer.width*f)),h=Math.max(2,Math.round(layer.height*f));return depthRecord(groundDepth(w,h),w,h,{note:'Simple ground'});}
export async function depthFromFile(file,layer){
  if(!file||file.size>45000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('Choose a PNG, JPEG or WebP picture up to 45 MB.');
  let image;try{image=await createImageBitmap(file);}catch{throw Error('This picture could not be opened.');}
  try{
    if(Math.abs(image.width/image.height/(layer.width/layer.height)-1)>.03)throw Error('The depth picture must have the same shape as the photo.');
    const f=Math.min(1,1024/Math.max(image.width,image.height)),w=Math.max(2,Math.round(image.width*f)),h=Math.max(2,Math.round(image.height*f)),c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(image,0,0,w,h);
    const values=stretchDepth(unpackDepth(x.getImageData(0,0,w,h).data));c.width=c.height=1;return depthRecord(values,w,h,{note:file.name.slice(0,120)});
  }finally{image.close();}
}
export const photoBehind=(layers,id)=>{const i=layers.findIndex(l=>l.id===id);return i<0?null:layers.slice(i+1).find(l=>l.type==='image'&&l.visible&&l.fx?.depth)??null;};
// A mask that hides the layer wherever the photo behind it is nearer than the chosen distance.
export async function placeInDepth(layer,photo,distance){
  await readyImages({layers:[photo]});const f=Math.min(1,2048/Math.max(layer.width,layer.height)),width=Math.max(1,Math.round(layer.width*f)),height=Math.max(1,Math.round(layer.height*f)),beyond=depthCanvas(photo,{cut:distance/100});
  if(!beyond)throw Error('The depth map is still opening. Try again.');const c=document.createElement('canvas');c.width=width;c.height=height;
  try{const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,width,height);x.transform(...invertMatrix(layerMatrix(layer,width,height)));x.transform(...layerMatrix(photo,photo.width,photo.height));x.globalCompositeOperation='destination-out';x.fillRect(0,0,photo.width,photo.height);x.globalCompositeOperation='lighter';x.drawImage(beyond,0,0,photo.width,photo.height);
    return normalizeMask({enabled:true,width,height,src:c.toDataURL('image/png'),defaultAlpha:255,strokes:[]});}finally{c.width=c.height=beyond.width=beyond.height=1;}
}
