import * as THREE from 'three';
/**
 * Lets a ray-marched volume stop at whatever the picture or a solid object puts in its way, so it
 * fades out there. A depth test can only keep or drop the whole volume at a pixel. The picture
 * compositor switches this on; normal scene renders keep the depth test.
 * `volumeEnd` limits the distance along the normalized ray (vertex position minus camera).
 */
export const volumeDepthUniforms=()=>({cutByDepth:{value:false},sceneDepth:{value:null as THREE.Texture|null},cameraRange:{value:new THREE.Vector2(.1,400)}});
// The box may reach past the far plane. Flattening it there keeps its back faces, which start the rays.
export const volumeDepthVertex={head:'uniform bool cutByDepth;varying float rayDepth;',main:'rayDepth=gl_Position.w;if(cutByDepth&&gl_Position.w>0.)gl_Position.z=min(gl_Position.z,gl_Position.w*.9999);'};
export const volumeDepthFragment=`uniform bool cutByDepth;uniform highp sampler2D sceneDepth;uniform vec2 cameraRange;varying float rayDepth;
float volumeEnd(float end,vec3 ray){if(!cutByDepth)return end;float n=cameraRange.x,f=cameraRange.y,z=n*f/(f-texelFetch(sceneDepth,ivec2(gl_FragCoord.xy),0).r*(f-n));return min(end,z*length(ray)/rayDepth);}`;
type VolumeMesh=THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
export function visibleVolumes(root:THREE.Object3D){const found:VolumeMesh[]=[];root.traverseVisible(o=>{if(o.userData.volume)found.push(o as VolumeMesh);});return found;}
/** Depth of everything solid, read by volumes while they draw. */
export class VolumeDepth{
 private target?:THREE.WebGLRenderTarget;
 /** `draw` renders the scene; volumes are hidden meanwhile. Returns the depth texture. */
 capture(r:THREE.WebGLRenderer,volumes:VolumeMesh[],camera:THREE.PerspectiveCamera,size:THREE.Vector2,draw:()=>void){
  if(this.target?.width!==size.x||this.target.height!==size.y){this.dispose();this.target=new THREE.WebGLRenderTarget(size.x,size.y,{depthTexture:new THREE.DepthTexture(size.x,size.y)});}
  const shadows=r.shadowMap.autoUpdate;volumes.forEach(v=>{v.visible=false;});
  try{r.shadowMap.autoUpdate=false;r.setRenderTarget(this.target);r.clear();draw();}finally{r.setRenderTarget(null);r.shadowMap.autoUpdate=shadows;volumes.forEach(v=>{v.visible=true;});}
  for(const {material} of volumes){material.depthTest=false;material.uniforms.cutByDepth.value=true;material.uniforms.sceneDepth.value=this.target.depthTexture;material.uniforms.cameraRange.value.set(camera.near,camera.far);}
  return this.target.depthTexture!;
 }
 release(volumes:VolumeMesh[]){for(const {material} of volumes){material.depthTest=true;material.uniforms.cutByDepth.value=false;material.uniforms.sceneDepth.value=null;}}
 dispose(){this.target?.depthTexture?.dispose();this.target?.dispose();this.target=undefined;}
}
