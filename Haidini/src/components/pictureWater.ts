import * as THREE from 'three';
import {MarchingCubes} from 'three/addons/objects/MarchingCubes.js';
import {copyFrame} from './copyFrame.ts';
import {VolumeDepth} from './volumeDepth.ts';
/**
 * Water that belongs to a photo. A photo has no scene behind the water to light it, so the normal
 * glossy material looks like gel. Here the picture itself is bent, tinted by the depth of the water
 * and mirrored on the surface. Used only while the compositor has the picture; other renders keep
 * the normal material. The finished pixels contain the picture, so they cover it completely.
 */
const SIZE=72,HALF=SIZE/2,REACH=5,CELL=REACH/HALF,DROPS=5;
// Inside of the basin in the simulation's own coordinates.
const WALL_X=4.26,WALL_Z=2.71,FLOOR=-2.08;
const smooth=(a:number,b:number,v:number)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t);};
const hash=(n:number)=>{const s=Math.sin(n*127.1+11.7)*43758.5453;return s-Math.floor(s);};

export type WaterStyle={color:THREE.Color;opacity:number;visible:boolean;basin:boolean};
export class PictureWater{
 readonly root=new THREE.Group();
 private surface?:MarchingCubes;private drops?:THREE.InstancedMesh;private frame?:{positions:Float32Array;speeds:Float32Array;time:number};private built?:{frame:object;basin:boolean};
 private weight=new Float32Array(0);private sums=new Float32Array(0);private count:number;private owner:THREE.Object3D;private normal:THREE.Object3D;private style:()=>WaterStyle;
 constructor(owner:THREE.Object3D,normal:THREE.Object3D,count:number,style:()=>WaterStyle){this.owner=owner;this.normal=normal;this.count=count;this.style=style;this.root.matrixAutoUpdate=false;}
 update(positions:Float32Array,speeds:Float32Array,time:number){this.frame={positions,speeds,time};}
 /** The normal surface must not show through while this one is drawn. */
 hideNormal(hidden:boolean){this.normal.visible=!hidden;}
 /** Shapes the newest simulation frame. Returns nothing while there is no water to draw. */
 prepare(material:THREE.ShaderMaterial){
  const look=this.style(),frame=this.frame;if(!frame||!look.visible||look.opacity<=.001)return undefined;
  if(!this.surface){this.surface=new MarchingCubes(SIZE,material,false,true,120000);this.surface.isolation=50;this.surface.scale.setScalar(REACH);this.surface.frustumCulled=false;this.drops=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,2),material,this.count*DROPS);this.drops.frustumCulled=false;this.root.add(this.surface,this.drops);this.weight=new Float32Array(SIZE**3);this.sums=new Float32Array(SIZE**3*5);}
  this.surface.material=material;this.drops!.material=material;
  if(this.built?.frame!==frame||this.built.basin!==look.basin){this.shape(frame.positions,frame.speeds,look.basin);this.built={frame,basin:look.basin};}
  this.owner.updateWorldMatrix(true,false);this.root.matrix.copy(this.owner.matrixWorld);this.root.matrixWorldNeedsUpdate=true;
  return {...look,time:frame.time};
 }
 private shape(p:Float32Array,speeds:Float32Array,basin:boolean){
  const surface=this.surface!,drops=this.drops!,n=p.length/3,spacing=Math.cbrt(27/n),near=spacing*1.7,cells=new Map<number,number[]>(),key=(x:number,y:number,z:number)=>(x+64)*16384+(y+64)*128+z+64;
  for(let i=0;i<n;i++){const k=key(Math.floor(p[i*3]/near),Math.floor(p[i*3+1]/near),Math.floor(p[i*3+2]/near)),list=cells.get(k);if(list)list.push(i);else cells.set(k,[i]);}
  const {weight,sums}=this,reach=spacing*2.1,steps=Math.ceil(reach/CELL),matrix=new THREE.Matrix4();weight.fill(0);sums.fill(0);let shown=0;
  for(let i=0;i<n;i++){
   const x=p[i*3],y=p[i*3+1],z=p[i*3+2],cx=Math.floor(x/near),cy=Math.floor(y/near),cz=Math.floor(z/near);let around=-1,uneven=0;
   for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)for(let c=-1;c<2;c++)for(const j of cells.get(key(cx+a,cy+b,cz+c))||[])if((p[j*3]-x)**2+(p[j*3+1]-y)**2+(p[j*3+2]-z)**2<near*near){around++;uneven+=Math.abs(speeds[j]-speeds[i]);}
   const joined=smooth(2,9,around);
   // A lone particle stands for a splash of small drops, not for one large ball.
   if(around<5)for(let d=0;d<DROPS;d++){const s=i*DROPS+d,size=spacing*(.05+.17*hash(s+.3)**3)*(1-joined*.5),spread=spacing*1.5;matrix.makeScale(size,size,size).setPosition(x+(hash(s)-.5)*spread,Math.max(FLOOR+size,y+(hash(s+.1)-.5)*spread),z+(hash(s+.2)-.5)*spread);drops.setMatrixAt(shown++,matrix);}
   if(around<3)continue;
   // Water froths where neighbours move at different speeds, not where it falls or flows as one.
   const radius=spacing*(.3+.45*joined),foam=smooth(.5,1.8,uneven/Math.max(1,around));
   const gx=Math.round(x/CELL+HALF),gy=Math.round(y/CELL+HALF),gz=Math.round(z/CELL+HALF);
   for(let c=Math.max(1,gz-steps);c<=Math.min(SIZE-2,gz+steps);c++)for(let b=Math.max(1,gy-steps);b<=Math.min(SIZE-2,gy+steps);b++)for(let a=Math.max(1,gx-steps);a<=Math.min(SIZE-2,gx+steps);a++){
    const dx=(a-HALF)*CELL-x,dy=(b-HALF)*CELL-y,dz=(c-HALF)*CELL-z,d=1-(dx*dx+dy*dy+dz*dz)/(reach*reach);if(d<=0)continue;
    const w=d*d*d,q=a+b*SIZE+c*SIZE*SIZE,s=q*5;weight[q]+=w;sums[s]+=w*x;sums[s+1]+=w*y;sums[s+2]+=w*z;sums[s+3]+=w*radius;sums[s+4]+=w*foam;}
  }
  drops.count=shown;drops.instanceMatrix.needsUpdate=true;surface.reset();
  // Distance to the averaged particle position gives a calm surface where separate balls would show.
  const field=surface.field as Float32Array,palette=surface.palette as Float32Array;field.fill(-reach);
  for(let c=1;c<SIZE-1;c++){const z=(c-HALF)*CELL;for(let b=1;b<SIZE-1;b++){const y=(b-HALF)*CELL;for(let a=1,q=1+b*SIZE+c*SIZE*SIZE;a<SIZE-1;a++,q++){
   const w=weight[q];if(w<=1e-6)continue;const s=q*5,x=(a-HALF)*CELL,dx=x-sums[s]/w,dy=y-sums[s+1]/w,dz=z-sums[s+2]/w;let inside=sums[s+3]/w-Math.sqrt(dx*dx+dy*dy+dz*dz);palette[q*3]=sums[s+4]/w;
   // Without a basin nothing holds the water up at the sides, so it rounds off towards the ground.
   if(!basin){const side=Math.min(WALL_X-Math.abs(x),WALL_Z-Math.abs(z)),edge=side<=0?side:3*Math.sqrt(side)-(y-FLOOR);inside=Math.min(inside,edge*.6);}
   field[q]=inside;
  }}}
  // Soften in each direction; `weight` is free again and holds the values from before the step.
  for(const step of [1,SIZE,SIZE*SIZE]){weight.set(field);for(let q=SIZE*SIZE;q<field.length-SIZE*SIZE;q++)field[q]=weight[q]*.5+(weight[q-step]+weight[q+step])*.25;}
  for(let q=0;q<field.length;q++)field[q]=50+field[q]*100;
  surface.update();
 }
 dispose(){this.surface?.geometry.dispose();this.drops?.geometry.dispose();this.drops?.dispose();}
}
export function visibleWaters(root:THREE.Object3D){const found:PictureWater[]=[];root.traverseVisible(o=>{if(o.userData.pictureWater)found.push(o.userData.pictureWater);});return found;}

const vertex=`varying vec3 seen,facing,place;varying float froth;varying float rayDepth;uniform bool keepFar;
void main(){vec4 p=vec4(position,1.);vec3 n=normal;
#ifdef USE_INSTANCING
 p=instanceMatrix*p;n=mat3(instanceMatrix)*n;
#endif
#ifdef USE_COLOR
 froth=color.r;
#else
 froth=0.;
#endif
 place=p.xyz;vec4 v=modelViewMatrix*p;seen=v.xyz;facing=normalMatrix*n;gl_Position=projectionMatrix*v;rayDepth=gl_Position.w;
 if(keepFar&&gl_Position.w>0.)gl_Position.z=min(gl_Position.z,gl_Position.w*.9999);}`;
const depthAt=`uniform highp sampler2D sceneDepth;uniform vec2 cameraRange;
float reach(vec2 at){float n=cameraRange.x,f=cameraRange.y;return n*f/(f-texture2D(sceneDepth,at).r*(f-n));}`;
const surfaceFragment=`uniform sampler2D source,behind,around,thickness,mask;uniform bool masked;uniform vec3 tint;uniform float strength,time,aroundLevels;uniform vec2 size;uniform mat4 projectionMatrix;
varying vec3 seen,facing,place;varying float froth,rayDepth;${depthAt}
vec3 light(vec3 c){return pow(max(c,0.),vec3(2.2));}
vec3 picture(vec2 at){vec4 b=texture2D(behind,at);return light(b.rgb+texture2D(source,at).rgb*(1.-b.a));}
float cell(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(cell(i),cell(i+vec3(1,0,0)),f.x),mix(cell(i+vec3(0,1,0)),cell(i+vec3(1,1,0)),f.x),f.y),mix(mix(cell(i+vec3(0,0,1)),cell(i+vec3(1,0,1)),f.x),mix(cell(i+vec3(0,1,1)),cell(i+vec3(1,1,1)),f.x),f.y),f.z);}
float ripple(vec3 p){return noise(p*2.6+vec3(0,time*.9,time*.4))+.45*noise(p*6.3-vec3(time*.7,time*1.3,0));}
// Only the picture is known, so directions outside it use its nearest, blurred edge.
vec3 surroundings(vec3 ray,float blur){vec2 to=ray.xy*vec2(projectionMatrix[0][0],projectionMatrix[1][1])/(abs(ray.z)+.35);
 float out_=max(0.,max(abs(to.x),abs(to.y))-1.);to=clamp(to,-1.,1.);return textureLod(around,.5+.5*to,clamp(blur+out_*1.5+(ray.z>0.?1.5:0.),0.,aroundLevels)).rgb;}
void main(){
 vec2 at=gl_FragCoord.xy/size;vec3 view=normalize(-seen),n=normalize(facing);if(dot(n,view)<0.)n=-n;
 float e=.04,h=ripple(place);vec3 slope=vec3(ripple(place+vec3(e,0,0))-h,ripple(place+vec3(0,e,0))-h,ripple(place+vec3(0,0,e))-h)/e;
 n=normalize(n-(viewMatrix*vec4(slope,0.)).xyz*(.035+.05*froth));
 float deep=abs(texture2D(thickness,at).r),gap=reach(at)-rayDepth,contact=smoothstep(0.,.12,gap)*strength;
 vec3 bent=refract(-view,n,1./1.33);vec4 landed=projectionMatrix*vec4(seen+bent*min(deep,2.),1.);
 // Past its border the picture is mirrored, because stretched edge pixels show as streaks.
 vec2 through=mix(at,1.-abs(1.-mod(landed.xy/landed.w*.5+.5,2.)),contact);
 // Do not pull something in front of the water into it.
 if(reach(through)<rayDepth-.05)through=at;if(masked)through=mix(through,at,texture2D(mask,through).r);
 vec3 ambient=textureLod(around,vec2(.5),aroundLevels).rgb;
 vec3 daylight=mix(ambient,vec3(dot(ambient,vec3(.2126,.7152,.0722))),.75);
 vec3 loss=-log(max(tint,.03))*.4;vec3 pass=exp(-loss*deep*contact);
 vec3 body=picture(through)*pass+tint*ambient*1.5*(1.-exp(-deep*.45*contact));
 float edge=.02+.98*pow(1.-max(dot(n,view),0.),5.);vec3 ray=reflect(-view,n);
 vec3 color=mix(body,surroundings(ray,1.5),edge*contact);
 // The light comes from above in most photos. Its strength follows the brightness of this one.
 vec3 half_=normalize(view+normalize((viewMatrix*vec4(-.35,.85,.4,0.)).xyz));float shine=max(dot(n,half_),0.);
 color+=(daylight*1.6+.015)*(pow(shine,260.)*5.+pow(shine,40.)*.35)*contact*smoothstep(0.,.2,dot(n,view));
 // Froth is a lace of small bubbles: solid only where the water is wildest.
 vec3 q=place+vec3(noise(place*3.),noise(place*3.+7.),noise(place*3.+13.))*.45;float lace=abs(noise(q*5.)*2.-1.)*.6+abs(noise(q*13.)*2.-1.)*.4,grain=noise(place*50.);
 float white=smoothstep(lace*1.5+.05,lace*1.5+.4,min(froth,.75))*(.35+.65*grain)*contact;
 color=mix(color,min(daylight*2.6+.03,vec3(.92))*(.75+.35*max(n.y,0.)),white*.85);
 gl_FragColor=vec4(pow(clamp(color,0.,1.),vec3(1./2.2)),1.);}`;

/** The passes that need more than one draw: what lies behind the water, how deep it is, and what it mirrors. */
export class PictureWaterPass{
 private scene=new THREE.Scene();private depth=new VolumeDepth();private behind?:THREE.FramebufferTexture;private thick?:THREE.WebGLRenderTarget;private around=new THREE.WebGLRenderTarget(256,256,{type:THREE.HalfFloatType,depthBuffer:false,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
 private flat=new THREE.Camera();private quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,uniforms:{source:{value:null}},vertexShader:'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
  // A photo clips its lamps and its sun. Raising them again lets them glint on the water.
  fragmentShader:'uniform sampler2D source;varying vec2 at;void main(){vec3 c=texture2D(source,at).rgb;float bright=smoothstep(.85,1.,max(c.r,max(c.g,c.b)));gl_FragColor=vec4(pow(c,vec3(2.2))*(1.+5.*bright*bright),1.);}'}));
 private shared={sceneDepth:{value:null as THREE.Texture|null},cameraRange:{value:new THREE.Vector2()}};
 private thicknessMaterial=new THREE.ShaderMaterial({side:THREE.DoubleSide,depthTest:false,depthWrite:false,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,toneMapped:false,uniforms:{...this.shared,size:{value:new THREE.Vector2()},keepFar:{value:true}},vertexShader:vertex,
  fragmentShader:`uniform vec2 size;varying vec3 seen;varying float rayDepth;${depthAt}
void main(){float d=length(seen)*min(1.,reach(gl_FragCoord.xy/size)/rayDepth);gl_FragColor=vec4(gl_FrontFacing?-d:d);}`});
 private materials=new Map<PictureWater,THREE.ShaderMaterial>();private active:PictureWater[]=[];private renderer:THREE.WebGLRenderer;
 constructor(renderer:THREE.WebGLRenderer){this.renderer=renderer;this.quad.frustumCulled=false;}
 private material(){const material=new THREE.ShaderMaterial({vertexColors:true,toneMapped:false,vertexShader:vertex,fragmentShader:surfaceFragment,uniforms:{...this.shared,source:{value:null},behind:{value:null},around:{value:this.around.texture},thickness:{value:null},mask:{value:null},masked:{value:false},tint:{value:new THREE.Color()},strength:{value:1},time:{value:0},aroundLevels:{value:8},size:{value:new THREE.Vector2()},keepFar:{value:false}}});
  // Drops carry no froth of their own; three.js would otherwise read white.
  (material as unknown as {defaultAttributeValues:Record<string,number[]>}).defaultAttributeValues.color=[0,0,0];return material;}
 /** Call once for each picture, before drawing layers. Returns whether there is water to draw. */
 begin(waters:PictureWater[],source:THREE.Texture,mask?:THREE.Texture){
  for(const [water,material] of this.materials)if(!waters.includes(water)){material.dispose();this.materials.delete(water);}
  this.scene.clear();this.active=[];
  for(const water of waters){let material=this.materials.get(water);if(!material)this.materials.set(water,material=this.material());const look=water.prepare(material);if(!look)continue;const u=material.uniforms;u.source.value=source;u.mask.value=mask??null;u.masked.value=!!mask;u.tint.value.copy(look.color);u.strength.value=look.opacity;u.time.value=look.time;this.scene.add(water.root);this.active.push(water);}
  if(!this.active.length)return false;
  this.quad.material.uniforms.source.value=source;const r=this.renderer;r.setRenderTarget(this.around);r.render(this.quad,this.flat);r.setRenderTarget(null);return true;
 }
 /** Adds the water to the layer that is on the canvas now. `draw` renders everything else once more, for its depth. */
 draw(camera:THREE.PerspectiveCamera,size:THREE.Vector2,draw:()=>void){
  const r=this.renderer;if(!this.behind||this.behind.image.width!==size.x||this.behind.image.height!==size.y){this.behind?.dispose();this.behind=new THREE.FramebufferTexture(size.x,size.y);this.behind.format=THREE.RGBAFormat;this.behind.minFilter=this.behind.magFilter=THREE.LinearFilter;this.thick?.dispose();this.thick=new THREE.WebGLRenderTarget(size.x,size.y,{type:THREE.HalfFloatType,format:THREE.RedFormat,depthBuffer:false});}
  copyFrame(r,this.behind);
  this.shared.sceneDepth.value=this.depth.capture(r,[],camera,size,draw);this.shared.cameraRange.value.set(camera.near,camera.far);
  this.thicknessMaterial.uniforms.size.value.copy(size);this.scene.overrideMaterial=this.thicknessMaterial;r.setRenderTarget(this.thick!);r.clear();r.render(this.scene,camera);r.setRenderTarget(null);this.scene.overrideMaterial=null;
  for(const water of this.active){const u=this.materials.get(water)!.uniforms;u.behind.value=this.behind;u.thickness.value=this.thick!.texture;u.size.value.copy(size);}
  r.render(this.scene,camera);
 }
 dispose(){this.scene.clear();this.materials.forEach(m=>m.dispose());this.thicknessMaterial.dispose();this.quad.geometry.dispose();this.quad.material.dispose();this.around.dispose();this.behind?.dispose();this.thick?.dispose();this.depth.dispose();}
}
