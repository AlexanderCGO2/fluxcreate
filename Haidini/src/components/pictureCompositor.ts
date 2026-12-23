import * as THREE from 'three';
import type {Picture} from '../engine/picture.ts';
import {copyFrame} from './copyFrame.ts';
import {PictureWaterPass,visibleWaters} from './pictureWater.ts';
import {VolumeDepth,visibleVolumes} from './volumeDepth.ts';
export type PictureTextures={source?:THREE.Texture;mask?:THREE.Texture;depth?:THREE.Texture};
/** Masks, depth maps and pictures are read as plain values, without colour conversion. */
export function pictureTexture(image:HTMLCanvasElement|HTMLVideoElement){const texture=new THREE.Texture(image);texture.colorSpace=THREE.NoColorSpace;texture.generateMipmaps=false;texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;return texture;}
const fullscreen='varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}';
/** Light adds colour without covering what is behind it, so it must not add alpha. Opaque output is unchanged. */
export function keepLightTransparent(root:THREE.Object3D){root.traverse(o=>{if(!(o instanceof THREE.Mesh))return;for(const m of Array.isArray(o.material)?o.material:[o.material])if(m.blending===THREE.AdditiveBlending){m.blending=THREE.CustomBlending;m.blendEquation=THREE.AddEquation;m.blendSrc=THREE.SrcAlphaFactor;m.blendDst=THREE.OneFactor;m.blendSrcAlpha=THREE.ZeroFactor;m.blendDstAlpha=THREE.OneFactor;}});}
/**
 * Draws the scene as a premultiplied, display-referred layer, then places it over a picture or
 * leaves it transparent. The normal scene render never comes through here.
 *
 * Depth map: written to the depth buffer first, so nearer parts of the picture hide effects.
 * Mask: the scene is drawn twice, whole and cut off at the subject's distance, and the mask
 * blends between them. That keeps soft mask edges, which a depth test alone cannot do.
 * Clouds and tornadoes have no single depth, so their rays stop at the picture instead.
 */
export class PictureCompositor{
 private quad=new THREE.PlaneGeometry(2,2);private flat=new THREE.Camera();
 private depth=new THREE.ShaderMaterial({depthTest:true,depthFunc:THREE.AlwaysDepth,depthWrite:true,colorWrite:false,toneMapped:false,uniforms:{map:{value:null},nearest:{value:1},farthest:{value:10},whiteIsNear:{value:true},cameraRange:{value:new THREE.Vector2()}},vertexShader:fullscreen,
  // Models return relative inverse depth, so interpolate 1/distance.
  fragmentShader:`uniform sampler2D map;uniform float nearest,farthest;uniform bool whiteIsNear;uniform vec2 cameraRange;varying vec2 at;
void main(){float v=dot(texture2D(map,at).rgb,vec3(.2126,.7152,.0722));if(!whiteIsNear)v=1.-v;
 float z=1./mix(1./farthest,1./nearest,v),n=cameraRange.x,f=cameraRange.y;
 gl_FragDepth=clamp(f*(z-n)/(z*(f-n)),0.,1.);gl_FragColor=vec4(0.);}`});
 private blend=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,uniforms:{whole:{value:null},front:{value:null},mask:{value:null},source:{value:null},masked:{value:false},overPicture:{value:false}},vertexShader:fullscreen,
  // A straight-alpha file cannot hold light without cover, so alpha rises to the brightest channel.
  fragmentShader:`uniform sampler2D whole,front,mask,source;uniform bool masked,overPicture;varying vec2 at;
void main(){vec4 layer=texture2D(whole,at);if(masked)layer=mix(layer,texture2D(front,at),dot(texture2D(mask,at).rgb,vec3(.2126,.7152,.0722)));
 if(overPicture)gl_FragColor=vec4(layer.rgb+texture2D(source,at).rgb*(1.-layer.a),1.);
 else gl_FragColor=vec4(layer.rgb,max(layer.a,max(layer.r,max(layer.g,layer.b))));}`});
 private depthScene=new THREE.Scene();private blendScene=new THREE.Scene();private whole?:THREE.FramebufferTexture;private front?:THREE.FramebufferTexture;
 private renderer:THREE.WebGLRenderer;private volumeDepth=new VolumeDepth();private water:PictureWaterPass;
 constructor(renderer:THREE.WebGLRenderer){this.renderer=renderer;this.water=new PictureWaterPass(renderer);for(const [scene,material] of [[this.depthScene,this.depth],[this.blendScene,this.blend]] as const){const mesh=new THREE.Mesh(this.quad,material);mesh.frustumCulled=false;scene.add(mesh);}}
 private texture(old:THREE.FramebufferTexture|undefined,size:THREE.Vector2){if(old&&old.image.width===size.x&&old.image.height===size.y)return old;old?.dispose();const next=new THREE.FramebufferTexture(size.x,size.y);next.format=THREE.RGBAFormat;return next;}
 render(scene:THREE.Scene,camera:THREE.PerspectiveCamera,output:'picture'|'transparent',textures:PictureTextures,picture?:Pick<Picture,'subject'|'near'|'far'|'whiteIsNear'>,overlays:THREE.Object3D[]=[]){
  const r=this.renderer,size=r.getDrawingBufferSize(new THREE.Vector2()),clear=r.getClearColor(new THREE.Color()),alpha=r.getClearAlpha(),auto=r.autoClear,far=camera.far,shown=overlays.map(o=>o.visible);
  const volumes=picture&&(textures.depth||textures.mask)?visibleVolumes(scene):[];
  const waters=textures.source?visibleWaters(scene):[];let wet=false;
  const layer=(target:THREE.FramebufferTexture,depth:boolean)=>{const pictureDepth=()=>{if(depth&&picture&&textures.depth){const u=this.depth.uniforms;u.map.value=textures.depth;u.nearest.value=picture.near;u.farthest.value=picture.far;u.whiteIsNear.value=picture.whiteIsNear;u.cameraRange.value.set(camera.near,camera.far);r.render(this.depthScene,this.flat);}};
   if(volumes.length)this.volumeDepth.capture(r,volumes,camera,size,()=>{pictureDepth();r.render(scene,camera);});
   r.clear();pictureDepth();r.render(scene,camera);
   if(wet)this.water.draw(camera,size,()=>{pictureDepth();r.render(scene,camera);});
   copyFrame(r,target);};
  try{r.autoClear=false;r.setClearColor(0,0);overlays.forEach(o=>{o.visible=false;});
   if(waters.length)wet=this.water.begin(waters,textures.source!,picture&&textures.mask);if(wet)waters.forEach(w=>w.hideNormal(true));
   this.whole=this.texture(this.whole,size);layer(this.whole,true);
   const u=this.blend.uniforms;u.masked.value=!!(textures.mask&&picture);
   if(textures.mask&&picture){this.front=this.texture(this.front,size);if(picture.subject>camera.near){camera.far=picture.subject;camera.updateProjectionMatrix();layer(this.front,false);}else{r.clear();copyFrame(r,this.front);}}
   u.whole.value=this.whole;u.front.value=this.front??this.whole;u.mask.value=textures.mask??null;u.source.value=textures.source??null;u.overPicture.value=output==='picture';
   r.clear();r.render(this.blendScene,this.flat);
  }finally{if(wet)waters.forEach(w=>w.hideNormal(false));this.volumeDepth.release(volumes);if(camera.far!==far){camera.far=far;camera.updateProjectionMatrix();}overlays.forEach((o,i)=>{o.visible=shown[i];});r.setClearColor(clear,alpha);r.autoClear=auto;}
  if(shown.some(Boolean)){// Handles and the grid stay on top of the picture.
   r.autoClear=false;try{r.clearDepth();for(const o of overlays)if(o.visible)r.render(o,camera);}finally{r.autoClear=auto;}}
 }
 dispose(){this.volumeDepth.dispose();this.water.dispose();this.quad.dispose();this.depth.dispose();this.blend.dispose();this.whole?.dispose();this.front?.dispose();}
}
