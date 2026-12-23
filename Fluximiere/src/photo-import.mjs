import {hasActiveStack} from '../../FluxFX/format.mjs';
import {hasActiveLevels} from '../../Fluxoto/src/levels.mjs';
import {hasActiveCurves} from '../../Fluxoto/src/curves.mjs';
import {hasPhotoPaint} from '../../Fluxoto/src/photo-paint.mjs';
import {hasRepairs} from '../../Fluxoto/src/repair.mjs';
import {unpackDepth} from '../../FluxFX/depth.mjs';
import {photoDepth} from './depths.mjs';

// A FluxFoto file holds the editable photo, and a finished copy for other apps in which its effects are already drawn.
// So a clip gets either the photo with its effects, or the finished copy without them. Never both.
const plain=l=>!l.mask?.enabled&&!hasActiveLevels(l.levels)&&!hasActiveCurves(l.curves)&&!hasPhotoPaint(l.paint)&&!hasRepairs(l)&&(l.brightness??100)===100&&(l.contrast??100)===100&&(l.saturation??100)===100&&!l.blur;
const unavailable=e=>e.enabled!==false&&e.mask?.enabled;
/** The size of a picture as the browser shows it. */
export const pictureSize=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve({width:image.naturalWidth,height:image.naturalHeight});image.onerror=()=>reject(Error('This photo could not be opened.'));image.src=src;});

/** The depth map of a photo in FluxFoto, as numbers. */
export async function readDepth(depth){
  const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('This depth map could not be opened.'));image.src=depth.src;});
  const c=document.createElement('canvas');c.width=depth.width;c.height=depth.height;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0,c.width,c.height);
  const values=unpackDepth(x.getImageData(0,0,c.width,c.height).data,depth);c.width=c.height=1;return {values,width:depth.width,height:depth.height};
}

/** Give the photos of an opened FluxFoto project their effects back, where they look the same here. */
export async function carryPhotoEffects(project,photo,warnings,sizeOf=pictureSize,mapOf=readDepth){
  const layers=new Map((photo?.layers??[]).filter(l=>l?.type==='image'&&hasActiveStack(l.fx)).map(l=>[l.id,l])),assets=new Map(project.assets.map(a=>[a.id,a])),clips=[],drawn=[],depths=[];
  for(const clip of project.clips){
    const layer=clip.type==='image'?layers.get(clip.id):null,asset=layer&&assets.get(clip.assetId);clips.push(clip);if(!asset)continue;
    if(plain(layer)&&layer.src&&!layer.fx.effects.some(unavailable)){
      const depth=layer.fx.depth,[size,map]=await Promise.all([sizeOf(layer.src).catch(()=>null),depth?mapOf(depth).catch(()=>null):null]);
      // FluxFoto stretches a photo to its layer, FluxVideo keeps its shape. Only the finished copy can show a stretched photo.
      if(size&&(!depth||map)&&Math.abs(size.width/size.height/(clip.width/clip.height)-1)<.003){
        const effects=layer.fx.effects.filter(e=>!unavailable({...e,enabled:true})).map(({mask,...e})=>e);
        if(map)depths.push(photoDepth(asset.id,map.values,map.width,map.height,depth.note||'From FluxFoto'));
        assets.set(asset.id,{...asset,...size,src:layer.src,missing:false});clips[clips.length-1]={...clip,fx:{version:layer.fx.version,effects}};continue;
      }
    }
    if(asset.src!==layer.src)drawn.push(clip.name);
  }
  if(!layers.size)return {project,warnings};
  return {project:{...project,assets:project.assets.map(a=>assets.get(a.id)),clips,...(depths.length?{depths}:{})},warnings:[...warnings.filter(w=>!w.startsWith('Effect stacks remain editable in FluxFoto')),
    ...(drawn.length?[`${drawn.slice(0,5).join(', ')}${drawn.length>5?` and ${drawn.length-5} more`:''}: shown as finished in FluxFoto, with the effects as part of the picture. To change them, use the FluxFoto project.`]:[])]};
}
