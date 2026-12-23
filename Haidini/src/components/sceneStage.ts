import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {TextGeometry} from 'three/addons/geometries/TextGeometry.js';
import type {Font} from 'three/addons/loaders/FontLoader.js';
import {animatedValue} from '../engine/animation.ts';
import type {Evaluation,Params,RenderItem} from '../engine/evaluator.ts';
import {buildLandscape} from '../engine/geometry.ts';
import {glyphPose,particlePose} from '../engine/motion.ts';
import type {Picture} from '../engine/picture.ts';
import type {Project} from '../engine/project.ts';
import type {SimulationController} from '../engine/simulationController.ts';
import {isAppearanceVisible,renderVisibilityIds} from '../engine/visibility.ts';
import {buildEmissionSource} from './emissionSource.ts';
import {createFxView} from './fxView.ts';
import {createPaintView} from './paintView.ts';
import {enableParticleAlpha,particleLook} from './particleAppearance.ts';
import {createParticleSimulationView} from './particleSimulationView.ts';
import {PictureCompositor,keepLightTransparent,type PictureTextures} from './pictureCompositor.ts';
import {createSceneLight,primitiveGeometry,setSceneCamera,setSurfaceMaterial,surfaceMaterials} from './sceneTools.ts';
import {createSimulationView} from './simulationView.ts';
import {createTornadoView} from './tornadoView.ts';

/** Everything needed to draw a scene, shared by the FluxEffects canvas and `embed.ts`. No page, storage or React. */
export type SceneStage={scene:THREE.Scene;group:THREE.Group;camera:THREE.PerspectiveCamera;renderer:THREE.WebGLRenderer;defaultLights:THREE.Group;compositor:PictureCompositor;
 /** Move objects, colours and simulations to a time. */
 updates:((time:number)=>void)[];simulations:SimulationController[];cameras:Map<string,THREE.PerspectiveCamera>;cleanups:(()=>void)[];
 /** Images the scene still has to decode. */
 loading:Promise<void>[];dispose:()=>void};
export type SceneFonts={fonts:Map<string,Font>;errors:Map<string,string>};
export type SceneStats={nodes:number;triangles:number;instances:number;particles:number;glyphs:number;ms:number;computed:number;cached:number;diagnostics:Record<string,string>};
export const EMPTY_STATS:SceneStats={nodes:0,triangles:0,instances:0,particles:0,glyphs:0,ms:0,computed:0,cached:0,diagnostics:{}};
export function visibleInScene(object:THREE.Object3D){for(let current:THREE.Object3D|null=object;current;current=current.parent)if(!current.visible)return false;return !(object instanceof THREE.Mesh)||(Array.isArray(object.material)?object.material:[object.material]).some(m=>m.visible);}
function disposeGroup(group:THREE.Group){const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();group.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);if(o instanceof THREE.InstancedMesh)o.dispose();}});group.clear();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}
/** Throws when WebGL is unavailable. */
export function createStage():SceneStage{
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
    renderer.setClearColor('#171f23');renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,1,.1,400);scene.fog=new THREE.Fog('#171f23',100,180);
    const environmentScene=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer),environment=pmrem.fromScene(environmentScene,.04);scene.environment=environment.texture;environmentScene.dispose();pmrem.dispose();
    const defaultLights=new THREE.Group();scene.add(defaultLights);defaultLights.add(new THREE.HemisphereLight('#cce3ec','#26302b',1.8));const sun=new THREE.DirectionalLight('#fff0dc',3);sun.position.set(-12,28,25);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-45,right:45,top:45,bottom:-45,near:.5,far:130});sun.shadow.bias=-.0005;defaultLights.add(sun);
    const rim=new THREE.DirectionalLight('#badf98',2);rim.position.set(14,5,-10);defaultLights.add(rim);
    const group=new THREE.Group();group.name='FluxEffects scene';scene.add(group);const compositor=new PictureCompositor(renderer);
    const stage:SceneStage={scene,group,camera,renderer,defaultLights,compositor,updates:[],simulations:[],cameras:new Map(),cleanups:[],loading:[],dispose(){clearStage(stage);compositor.dispose();environment.dispose();sun.shadow.map?.dispose();renderer.dispose();}};
    return stage;
}
function clearStage(h:SceneStage){h.cleanups.forEach(fn=>fn());h.cleanups=[];h.simulations=[];h.loading=[];h.cameras.clear();disposeGroup(h.group);h.updates=[];}
/** Changes when the scene has to be rebuilt. Colours, opacity and similar styling are read while drawing instead. */
export function sceneKey(project:Project){
  const physicsSources=new Set(project.graph.edges.filter(e=>['source','colliders'].includes(e.input)).map(e=>e.source));for(let changed=true;changed;){changed=false;for(const edge of project.graph.edges)if(physicsSources.has(edge.target)&&!physicsSources.has(edge.source)){physicsSources.add(edge.source);changed=true;}}const physicsTracks=(project.animations||[]).filter(t=>t.param==='rate'||physicsSources.has(t.nodeId)&&['x','y','z','scale'].includes(t.param));
  return JSON.stringify({id:project.id,nodes:project.graph.nodes.map(n=>({id:n.id,type:n.type,preview:n.studioObject?.preview,params:Object.fromEntries(Object.entries(n.params).filter(([param])=>!(['text','emitter','particleSim','water','cloud','cloth','fx','shape','paint'].includes(n.type)&&['color','colorA','colorB','colorC','colorD','colorE','colorF','colorG','colorH','colorI','colorJ','colorK','colorL','endlessMotion','showFlow','grainAmount','showInlets','showBasin','opacity','lifeTransition','endColor','endOpacity','endSize','lifeEasing','fadeIn','particleStyle','glow','streakLength'].includes(param))))})),edges:project.graph.edges,physicsTracks});
}
const findSimulation=(items:RenderItem[]):string=>{for(const item of items){if(item.kind==='simulation')return item.simulation;if(item.kind==='fx'&&['ocean','ripples'].includes(String(item.params.preset)))return String(item.params.preset);if(item.kind==='group'||item.kind==='material'){const found=findSimulation(item.items);if(found)return found;}}return '';};
/** Where the camera starts for each kind of scene. */
export function homeView(kind:string,motion:boolean,aspect:number):{position:[number,number,number];target:[number,number,number]}{
 if(kind==='paint')return {position:[0,Math.max(24,24/aspect),.001],target:[0,0,0]};
 if(kind==='ocean'||kind==='ripples')return {position:[17,13,22],target:[0,0,0]};
 if(kind==='water')return {position:[11,8,14],target:[0,-.4,0]};
 if(kind==='cloud')return {position:[4,4.4,25],target:[0,2,0]};
 return motion?{position:[3,3.4,25],target:[0,.8,0]}:{position:[46,36,48],target:[0,1.5,0]};
}
export type StageOptions={fontAssets:SceneFonts;
 /** The newest project; styling changes show without a rebuild. */
 viewed:()=>Project;wire?:boolean;draft?:()=>{nodeId:string;values:Params}|undefined|null;workerURL?:string|URL;onError?:(message:string)=>void};
/** Replaces what the stage shows. */
export function buildStage(h:SceneStage,project:Project,evaluation:Evaluation,{fontAssets,viewed,wire=false,draft,workerURL,onError}:StageOptions){
    clearStage(h);const stats:SceneStats={...EMPTY_STATS,nodes:project.graph.nodes.length,computed:evaluation.computed,cached:evaluation.cached,diagnostics:evaluation.diagnostics};
    const material=(color:string,flat=false)=>new THREE.MeshStandardMaterial({color,roughness:.55,metalness:.15,flatShading:flat,wireframe:wire});
    const dummy=new THREE.Object3D(),deviceNotes:string[]=[];let customLights=0;
    const styleAt=(nodeId:string,base:Params,t:number):Params=>{const current=viewed(),node=current.graph.nodes.find(n=>n.id===nodeId),p={...(node?.params||base)};for(const track of current.animations||[])if(track.nodeId===nodeId)p[track.param]=animatedValue(current.animations,nodeId,track.param,t,p[track.param] as number|string);const edit=draft?.();if(edit?.nodeId===nodeId)Object.assign(p,edit.values);return p;};
    function bindStyle(group:THREE.Object3D,nodeId:string,base:Params,renderId=nodeId){group.userData.transformNode=nodeId;h.updates.push(t=>{const p=styleAt(nodeId,base,t);if('x' in p)group.position.set(Number(p.x),Number(p.y),Number(p.z));if('scale' in p)group.scale.setScalar(Number(p.scale));for(const axis of ['X','Y','Z'])if('rotate'+axis in p)group.rotation[axis.toLowerCase() as 'x'|'y'|'z']=Number(p['rotate'+axis])*Math.PI/180;group.traverse(o=>{if(!(o instanceof THREE.Mesh)||o.userData.node!==renderId||o.userData.fixedAppearance)return;for(const m of Array.isArray(o.material)?o.material:[o.material]){if(m.userData.fluxiniMaterial)continue;if(m instanceof THREE.ShaderMaterial){if(m.uniforms.cloudColor)m.uniforms.cloudColor.value.set(String(p.color));if(m.uniforms.masterOpacity)m.uniforms.masterOpacity.value=Number(p.opacity??1);}else if('color' in m&&p.color){(m as THREE.MeshStandardMaterial).color.set(String(p.color));m.opacity=Number(p.opacity??1);/* Transparency changes the compiled OPAQUE shader define. */const transparent=m.opacity<.999;if(m.transparent!==transparent){m.transparent=transparent;m.needsUpdate=true;}m.depthWrite=!transparent;}m.visible=Number(p.opacity??1)>.001;}});});}

    function add(item:RenderItem,parent:THREE.Group){
      const appearance=new THREE.Group(),visibilityIds=renderVisibilityIds(project.graph,item);appearance.name='Visibility_'+item.nodeId;appearance.userData.visibilityIds=visibilityIds;const updateVisibility=()=>{appearance.visible=isAppearanceVisible(viewed().graph,visibilityIds);};updateVisibility();h.updates.push(updateVisibility);parent.add(appearance);parent=appearance;
      if(item.kind==='studioImage'){
        const group=new THREE.Group(),img=new window.Image(),texture=new THREE.Texture(img),mat=new THREE.MeshBasicMaterial({map:texture,transparent:true,side:THREE.DoubleSide,depthWrite:false,toneMapped:false}),mesh=new THREE.Mesh(new THREE.PlaneGeometry(Number(item.params.width),Number(item.params.height)),mat);texture.colorSpace=THREE.SRGBColorSpace;mesh.userData.node=item.nodeId;mesh.userData.fixedAppearance=true;mesh.name='StudioObject_'+item.nodeId;group.add(mesh);parent.add(group);bindStyle(group,item.nodeId,item.params);stats.triangles+=2;
        let active=true;h.cleanups.push(()=>{active=false;texture.dispose();});const ready=new Promise<void>((resolve,reject)=>{img.onload=()=>{if(img.naturalWidth!==item.preview.width||img.naturalHeight!==item.preview.height){reject(new Error('Studio preview dimensions do not match.'));return;}if(active)texture.needsUpdate=true;resolve();};img.onerror=()=>reject(new Error('Studio preview could not be decoded. Replace its source.'));img.src=item.preview.src;});ready.catch(e=>{if(active)onError?.(e.message);});h.loading.push(ready);h.updates.push(t=>{mat.opacity=Number(styleAt(item.nodeId,item.params,t).opacity);mesh.visible=mat.opacity>.001;});
      }else if(item.kind==='primitive'){const group=new THREE.Group(),mesh=new THREE.Mesh(primitiveGeometry(item.params),material(String(item.params.color)));mesh.name='Geometry_'+item.nodeId;mesh.userData.node=item.nodeId;mesh.castShadow=mesh.receiveShadow=true;group.userData.transformNode=item.nodeId;group.add(mesh);parent.add(group);bindStyle(group,item.nodeId,item.params);stats.triangles+=(mesh.geometry.index?.count||mesh.geometry.getAttribute('position').count)/3;
      }else if(item.kind==='light'){customLights++;const view=createSceneLight(item.params);view.group.userData.transformNode=item.nodeId;view.light.name='Light_'+item.nodeId;view.light.userData.node=item.nodeId;parent.add(view.group);h.updates.push(t=>view.update(styleAt(item.nodeId,item.params,t)));h.cleanups.push(view.dispose);
      }else if(item.kind==='camera'){const shot=new THREE.PerspectiveCamera(Number(item.params.fov),1,.1,400);shot.name='Camera_'+item.nodeId;shot.userData.node=item.nodeId;shot.userData.transformNode=item.nodeId;parent.add(shot);h.cameras.set(item.nodeId,shot);h.updates.push(t=>{shot.aspect=h.camera.aspect;setSceneCamera(shot,styleAt(item.nodeId,item.params,t));});
      }else if(item.kind==='material'){const group=new THREE.Group();group.name='Material_'+item.nodeId;group.userData.node=item.nodeId;parent.add(group);item.items.forEach(child=>add(child,group));const result=surfaceMaterials(group,item.params);if(result.skipped)stats.diagnostics[item.nodeId]='Some particle or volume shaders use their own appearance controls.';h.updates.push(t=>{const p=styleAt(item.nodeId,item.params,t);result.materials.forEach(m=>setSurfaceMaterial(m,p));});
      }else if(item.kind==='shape'){const p=item.params,group=new THREE.Group(),geo=p.shape==='sphere'?new THREE.SphereGeometry(Number(p.radius),28,18):new THREE.BoxGeometry(Number(p.width),Number(p.height),Number(p.depth)),mesh=new THREE.Mesh(geo,material(String(p.color)));mesh.userData.node=item.nodeId;mesh.name='Shape_'+item.nodeId;mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);parent.add(group);bindStyle(group,item.nodeId,p);
      }else if(item.kind==='surface'){
        const land=buildLandscape(item.surface.params,item.surface.settings),geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(land.positions,3));geo.setAttribute('color',new THREE.BufferAttribute(land.colors,3));geo.setIndex(new THREE.BufferAttribute(land.indices,1));geo.computeVertexNormals();
        const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,wireframe:wire}));mesh.receiveShadow=true;mesh.userData.node=item.nodeId;mesh.name='Terrain_'+item.nodeId;parent.add(mesh);stats.triangles+=land.triangles;
      }else if(item.kind==='instances'){
        const count=item.points.length,scale=Number(item.prototype.scale),pine=item.prototype.kind==='pine';stats.instances+=count;
        const parts=pine?[{geo:new THREE.CylinderGeometry(.09,.14,1.9,5),height:.95,color:'#584535'},...Array.from({length:3},(_,k)=>({geo:new THREE.ConeGeometry(.88-k*.16,1.75-k*.18,7),height:1.5+k*.6,color:String(item.prototype.color)}))]:[{geo:new THREE.DodecahedronGeometry(1,0),height:.35,color:String(item.prototype.color)}];
        for(const part of parts){const mesh=new THREE.InstancedMesh(part.geo,material(part.color,true),count);mesh.name=(pine?'Pines_':'Rocks_')+item.nodeId;mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.node=item.nodeId;
          item.points.forEach((p,i)=>{dummy.position.set(p.x,p.y+part.height*p.scale*scale,p.z);dummy.rotation.set(0,p.angle,0);dummy.scale.set(p.scale*scale,p.scale*scale*(pine?1:.72),p.scale*scale*(pine?1:.82));dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();parent.add(mesh);}
      }else if(item.kind==='text'){
        const font=fontAssets.fonts.get(String(item.params.font))!,fontData=font.data;const fontError=fontAssets.errors.get(String(item.params.font));if(fontError)stats.diagnostics[item.nodeId]=fontError;const missing=[...new Set(Array.from(String(item.params.text)).filter(c=>!fontData.glyphs[c]))];if(missing.length)stats.diagnostics[item.nodeId]='This font is missing: '+missing.join(' ')+' · showing ? placeholders.';
        const group=new THREE.Group();group.name='Text_'+item.nodeId;group.position.set(Number(item.params.x),Number(item.params.y),Number(item.params.z));parent.add(group);
        const size=Number(item.params.size),tracking=Number(item.params.tracking),chars=Array.from(String(item.params.text)),glyphs:{mesh:THREE.Mesh;x:number;index:number}[]=[];let cursor=0;const mat=material(String(item.params.color));
        chars.forEach((char,index)=>{const glyph=fontData.glyphs[char as keyof typeof fontData.glyphs]||fontData.glyphs['?'];const advance=glyph.ha/fontData.resolution*size;
          if(char!==' '){const geo=new TextGeometry(fontData.glyphs[char as keyof typeof fontData.glyphs]?char:'?',{font,size,depth:Number(item.params.depth),curveSegments:5,bevelEnabled:true,bevelThickness:.015,bevelSize:.012,bevelSegments:1});geo.computeBoundingBox();const mesh=new THREE.Mesh(geo,mat);mesh.castShadow=true;mesh.userData.node=item.nodeId;mesh.name='Glyph_'+index;glyphs.push({mesh,x:cursor,index});group.add(mesh);stats.triangles+=(geo.index?geo.index.count:geo.getAttribute('position').count)/3;}cursor+=advance+tracking;
        });
        bindStyle(group,item.styleId,item.params,item.nodeId);stats.glyphs+=glyphs.length;const width=cursor-tracking;h.updates.push(t=>{for(const g of glyphs){const poses=(item.animations||[]).map(a=>glyphPose(g.index,t,a));g.mesh.position.set(g.x-width/2,poses.reduce((sum,p)=>sum+p.y,0)-size*.4,poses.reduce((sum,p)=>sum+p.z,0));g.mesh.rotation.z=poses.reduce((sum,p)=>sum+p.rotation,0);g.mesh.scale.setScalar(poses.reduce((scale,p)=>scale*p.scale,1));}});
      }else if(item.kind==='particles'){
        const tornado=item.motion?.mode==='tornado'&&item.motion.tornadoRender!=='particles';if(tornado){const view=createTornadoView(item,t=>styleAt(item.styleId||item.nodeId,item.params,t));parent.add(view.group);h.updates.push(view.update);deviceNotes.push('Tornado shading uses a GPU density volume with procedural motion; it is not a weather simulation.');}
        const count=Number(item.params.count),mesh=new THREE.InstancedMesh(item.motion?.mode==='confetti'?new THREE.BoxGeometry(1,.12,.55):item.motion?.mode==='debris'?new THREE.DodecahedronGeometry(1):new THREE.IcosahedronGeometry(1,0),new THREE.MeshBasicMaterial({color:'#ffffff',wireframe:wire}),count),alpha=enableParticleAlpha(mesh),color=new THREE.Color();mesh.visible=!tornado;mesh.userData.exportParticles=tornado;mesh.name='Particles_'+item.nodeId;mesh.userData.node=item.nodeId;mesh.frustumCulled=false;parent.add(mesh);stats.particles+=count;
        h.updates.push(t=>{const params=styleAt(item.styleId||item.nodeId,item.params,t);for(let i=0;i<count;i++){const p=particlePose(i,t,{...item,params}),look=particleLook(params,p.progress,String(params.color),Number(params.opacity??1));dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(p.rotation,p.rotation*.6,p.rotation*.3);dummy.scale.set(p.scale*look.size,p.scale*look.size*(item.motion?.mode==='rain'?9:1),p.scale*look.size);if(item.motion?.mode==='rain')dummy.rotation.set(0,0,-.08);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);color.set(look.color);if(!params.lifeTransition){if(['confetti','fireworks'].includes(String(item.motion?.mode)))color.multiply(new THREE.Color().setHSL((i*.618)%1,.7,.65));else if(['fire','explosion'].includes(String(item.motion?.mode)))color.multiply(new THREE.Color().setHSL(.02+p.progress*.1,.9,.7-p.progress*.48));}mesh.setColorAt(i,color);alpha.setX(i,look.opacity);}mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;alpha.needsUpdate=true;mesh.boundingBox=null;mesh.boundingSphere=null;});
      }else if(item.kind==='fx'){const view=createFxView(item,wire);parent.add(view.group);h.updates.push(view.update);bindStyle(view.group,item.nodeId,item.params);
      }else if(item.kind==='simulation'){let source;try{source=item.source?buildEmissionSource(item.source,item.source.kind==='text'?fontAssets.fonts.get(String(item.source.params.font)):undefined,String(item.params.emissionRegion||'surface')):undefined;}catch(e){stats.diagnostics[item.nodeId]=(e as Error).message;return;}const config={source,colliders:item.colliders,tracks:project.animations,origin:{nodeId:item.nodeId,params:item.params},workerURL},view=item.simulation==='paint'?createPaintView(item,h.renderer,t=>styleAt(item.nodeId,item.params,t)):item.simulation==='particle'?createParticleSimulationView(item,wire,config,t=>styleAt(item.nodeId,item.params,t),h.camera,h.renderer):createSimulationView(item,wire,config,h.renderer);if(item.simulation!=='particle')view.group.userData.transformNode=item.nodeId;parent.add(view.group);if(view.group.userData.gpuDensity)deviceNotes.push('Cloud density is calculated on the GPU; parcel motion uses the CPU.');if(view.group.userData.gpuFallback)deviceNotes.push(view.group.userData.gpuFallback);h.simulations.push(view.client);h.cleanups.push(view.dispose);h.updates.push(t=>{view.client.request(t);if('update' in view&&typeof view.update==='function')view.update(t);});const basin=(view as {basin?:THREE.Group}).basin;if(basin){h.updates.push(t=>{basin.visible=styleAt(item.nodeId,item.params,t).showBasin!==false;});}if(!['particle','paint'].includes(item.simulation))bindStyle(view.group,item.nodeId,item.params);stats.particles+=item.simulation==='paint'?0:item.simulation==='cloth'?(Number(item.params.resolution)+1)**2:Number(item.params.count);
      }else if(item.kind==='group'){const group=new THREE.Group();group.name='Transform_'+item.nodeId;group.userData.node=item.nodeId;group.position.set(Number(item.params.x),Number(item.params.y),Number(item.params.z));group.rotation.y=Number(item.params.rotateY)*Math.PI/180;group.scale.setScalar(Number(item.params.scale));parent.add(group);item.items.forEach(child=>add(child,group));bindStyle(group,item.nodeId,item.params);}
    }
    evaluation.items.forEach(item=>add(item,h.group));h.defaultLights.visible=customLights===0;
    const motion=stats.particles>0||stats.glyphs>0||project.graph.nodes.some(n=>['studioImage','fx','paint','primitive','camera','light'].includes(n.type));
    return {stats,deviceNotes,motion,simulationKind:findSimulation(evaluation.items)};
}
export function updateStage(h:SceneStage,time:number){for(const update of h.updates)update(time);}
/** Take the view of a camera in the scene. Returns false if it is missing or hidden. */
export function aimAtSceneCamera(h:SceneStage,id:string){const shot=h.cameras.get(id);if(!shot||!visibleInScene(shot))return false;h.group.updateMatrixWorld(true);shot.getWorldPosition(h.camera.position);shot.getWorldQuaternion(h.camera.quaternion);h.camera.fov=shot.fov;h.camera.updateProjectionMatrix();return true;}
/** Draw the scene as a layer, over the picture or transparent. */
export function drawLayer(h:SceneStage,output:'picture'|'transparent',textures:PictureTextures={},picture?:PictureSettings,overlays:THREE.Object3D[]=[]){keepLightTransparent(h.group);h.compositor.render(h.scene,h.camera,output,textures,picture,overlays);}
export type PictureSettings=Pick<Picture,'subject'|'near'|'far'|'whiteIsNear'>;
