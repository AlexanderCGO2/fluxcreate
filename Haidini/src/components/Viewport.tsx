import {continuousPreview,MAX_SCENE_DURATION} from '../engine/timing.ts';
import { ZipWriter, premultipliedRows } from '../engine/transparentExport.ts';
import { LookPass, showsLook } from './lookPass.ts';
import { pictureTexture, type PictureTextures } from './pictureCompositor.ts';
import { openMedia, MEDIA_STORED, type OpenMedia } from './pictureMedia.ts';
import type { PictureRole } from '../engine/picture.ts';
import { makeFinished } from '../../../FluxCreate/shared/finished.mjs';
import { encodeVideo, renderSchedule, abortable, type RenderOptions, type RenderBackground } from '../engine/renderExport.ts';
import { aimAtSceneCamera, buildStage, createStage, drawLayer, homeView, sceneKey, updateStage, visibleInScene, type SceneStage, type SceneStats } from './sceneStage.ts';
export { EMPTY_STATS, type SceneStats } from './sceneStage.ts';
import { SceneManipulator } from './SceneManipulator.ts';
import type { ManipulationMode } from '../engine/manipulation.ts';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { prepareParticleExport } from './particleAppearance.ts';
import { materializePaintExport } from './paintView.ts';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { useSceneFonts } from '../fonts';
import { Grid2X2, RotateCcw, Scan, Focus, Box, Film, Move, Rotate3D, Scaling } from 'lucide-react';
import { GraphEvaluator } from '../engine/evaluator.ts';
import { materializeGpuParticles } from './gpuParticleView.ts';
import type { Project, Command } from '../engine/project.ts';

export function download(data:Blob,name:string){const url=URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
export type CameraActions={frameSelection:()=>void;frameAll:()=>void;distance:()=>number};
type Handle=SceneStage&{controls:OrbitControls;grid:THREE.GridHelper;frame:number;recordTime:number|null;motion:boolean;simulationKind:string;gizmo?:SceneManipulator;picture:LoadedPicture|null;look:LookPass|null;lookFailed:string;fit:()=>void;viewed:()=>Project};
type LoadedPicture={open:Partial<Record<PictureRole,OpenMedia>>;textures:PictureTextures;error?:string};
function selectedInScene(object:THREE.Object3D,ids:Set<string>){for(let current:THREE.Object3D|null=object;current;current=current.parent)if(ids.has(current.userData.node)||(current.userData.visibilityIds as string[]|undefined)?.some(id=>ids.has(id)))return true;return false;}
function draw(h:Handle,output:'picture'|'transparent'){drawLayer(h,output,h.picture?.textures,h.viewed().picture,h.gizmo?[h.grid,h.gizmo.helper]:[h.grid]);}
function lookPass(h:Handle){if(!h.look){h.look=new LookPass();h.renderer.domElement.before(h.look.canvas);}const {style}=h.renderer.domElement;Object.assign(h.look.canvas.style,{width:style.width,height:style.height});return h.look;}
function dropLook(h:Handle){h.look?.dispose();h.look=null;h.renderer.domElement.style.opacity='';}
/** Draws what the editor shows. A look lies on its own canvas behind this one, which then only holds the handles, so they stay clear. */
function drawEditor(h:Handle,time:number){
  const project=h.viewed(),r=h.renderer,withPicture=!!h.picture?.textures.source,plain=()=>{if(withPicture)draw(h,'picture');else r.render(h.scene,h.camera);};
  if(!showsLook(project.look)){if(h.look)dropLook(h);h.lookFailed='';plain();return;}
  const handles=[...(h.gizmo?[h.gizmo.helper]:[]),...(withPicture?[h.grid]:[])],shown=handles.map(o=>o.visible);
  handles.forEach(o=>{o.visible=false;});try{plain();}finally{handles.forEach((o,i)=>{o.visible=shown[i];});}
  if(h.recordTime!==null)return;
  try{lookPass(h).draw(r.domElement,project.look,{time,fps:project.timeline.fps,opaque:true,exact:false});h.lookFailed='';}
  catch(e){dropLook(h);h.lookFailed='Shown without its look. '+((e as Error)?.message||'');plain();return;}
  const clear=r.getClearColor(new THREE.Color()),alpha=r.getClearAlpha();
  try{r.setClearColor(0,0);r.clear();r.autoClear=false;for(const o of handles)if(o.visible)r.render(o,h.camera);}finally{r.autoClear=true;r.setClearColor(clear,alpha);}
}
export default function Viewport({project,preview,time,onSelect,onStats,exportRef,recordRef,selected='',playing=false,imageRef,finishedRef,framesRef,cancelRecordRef,cameraRef,onAdd,onCommands,onInteractionStart,disabled=false}:{project:Project;preview:boolean;time:number;onSelect:(id:string)=>void;onStats:(s:SceneStats)=>void;exportRef:React.RefObject<(()=>Promise<void>)|null>;recordRef:React.RefObject<((options?:RenderOptions)=>Promise<void>)|null>;selected?:string;playing?:boolean;finishedRef?:React.RefObject<((options:RenderOptions,limit:number)=>Promise<unknown>)|null>;imageRef?:React.RefObject<((options?:RenderOptions)=>Promise<void>)|null>;framesRef?:React.RefObject<((options?:RenderOptions)=>Promise<void>)|null>;cancelRecordRef?:React.RefObject<(()=>void)|null>;cameraRef?:React.RefObject<CameraActions|null>;onAdd?:()=>void;onCommands?:(commands:Command[],summary:string)=>void;onInteractionStart?:()=>void;disabled?:boolean}){
  const host=useRef<HTMLDivElement>(null),sceneRef=useRef<Handle|null>(null),evaluator=useRef(new GraphEvaluator()),latest=useRef({time,playing,onSelect,onStats,project,selected,onCommands,onInteractionStart,disabled});latest.current={time,playing,onSelect,onStats,project,selected,onCommands,onInteractionStart,disabled};
  const renderKey=sceneKey(project),fontAssets=useSceneFonts(project);
  const cameraProject=useRef('');const [view,setView]=useState('editor');const [tool,setTool]=useState<ManipulationMode>('translate');const viewRef=useRef(view);viewRef.current=view;
  const [error,setError]=useState(''),[pictureNote,setPictureNote]=useState(''),[lookNote,setLookNote]=useState(''),[gridOn,setGridOn]=useState(false),[wire,setWire]=useState(false),[recording,setRecording]=useState(false),[renderProgress,setRenderProgress]=useState(''),[empty,setEmpty]=useState(false),[simStatus,setSimStatus]=useState(''),[simDevice,setSimDevice]=useState(''),[simDeviceHelp,setSimDeviceHelp]=useState(''),[simVolumeDevice,setSimVolumeDevice]=useState('');
  function saveCamera(){const h=sceneRef.current;if(h&&cameraProject.current&&!h.cameras.has(viewRef.current))try{localStorage.setItem('fluxini.camera.'+cameraProject.current,JSON.stringify({position:h.camera.position.toArray(),target:h.controls.target.toArray()}));}catch{}}
  function editorView(){const h=sceneRef.current;if(!h||h.recordTime!==null)return;setView("editor");viewRef.current="editor";h.camera.fov=38;h.camera.updateProjectionMatrix();h.controls.enabled=true;localStorage.setItem("fluxini.view."+latest.current.project.id,"editor");}
  function frameObjects(selection=false){const h=sceneRef.current;if(!h||h.recordTime!==null)return;editorView();const ids=new Set([latest.current.selected]);if(selection){let changed=true;while(changed){changed=false;for(const e of latest.current.project.graph.edges)if(ids.has(e.source)&&!ids.has(e.target)){ids.add(e.target);changed=true;}}}const bounds=new THREE.Box3();h.group.updateMatrixWorld(true);h.group.traverse(o=>{if(o instanceof THREE.Mesh&&visibleInScene(o)&&(!selection||selectedInScene(o,ids))){o.userData.prepareBounds?.();bounds.union(new THREE.Box3().setFromObject(o));}});if(bounds.isEmpty())return;const center=bounds.getCenter(new THREE.Vector3()),radius=bounds.getSize(new THREE.Vector3()).length()/2;const fov=Math.min(h.camera.fov*Math.PI/180,2*Math.atan(Math.tan(h.camera.fov*Math.PI/360)*h.camera.aspect));const distance=Math.min(150,Math.max(3,radius/Math.sin(fov/2)*1.1)),direction=h.camera.position.clone().sub(h.controls.target).normalize();h.controls.target.copy(center);h.camera.position.copy(center).addScaledVector(direction,distance);h.controls.update();saveCamera();}
  function home(){const h=sceneRef.current;if(h){const {position,target}=homeView(h.simulationKind,h.motion,h.camera.aspect);h.camera.position.set(...position);h.controls.target.set(...target);h.controls.update();}}
  useEffect(()=>{
    const el=host.current!;let stage:SceneStage;try{stage=createStage();}catch{setError('The 3D viewport could not start. Enable hardware acceleration and restart.');return;}
    const {renderer,scene,camera,group}=stage;renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));el.appendChild(renderer.domElement);
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*.6;controls.minDistance=3;controls.maxDistance=160;
    controls.addEventListener('end',saveCamera);renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Composition canvas');
    const grid=new THREE.GridHelper(120,30,'#42564e','#2a3738');grid.position.y=-2;grid.visible=false;scene.add(grid);
    const h:Handle=Object.assign(stage,{controls,grid,frame:0,recordTime:null,motion:true,simulationKind:'',picture:null,look:null,lookFailed:'',fit:()=>{},viewed:()=>latest.current.project});sceneRef.current=h;h.gizmo=new SceneManipulator(scene,camera,renderer.domElement,()=>({...latest.current,disabled:latest.current.disabled||h.recordTime!==null,onStart:()=>{controls.enabled=false;latest.current.onInteractionStart?.();}}));camera.position.set(3,3.4,25);controls.target.set(0,.8,0);
    // With a picture, the canvas takes the picture's shape so the preview has the export's framing.
    h.fit=()=>{const r=el.getBoundingClientRect();if(h.recordTime!==null||!r.width||!r.height)return;const source=latest.current.project.picture?.source,ratio=source?source.width/source.height:r.width/r.height,width=Math.min(r.width,r.height*ratio),height=source?width/ratio:r.height;renderer.setSize(width,height);camera.aspect=width/height;camera.updateProjectionMatrix();};
    const resize=new ResizeObserver(h.fit);resize.observe(el);
    const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let down={x:0,y:0};
    const onDown=(e:PointerEvent)=>{down={x:e.clientX,y:e.clientY};};const onUp=(e:PointerEvent)=>{if(h.gizmo?.control.axis||e.button!==0||Math.hypot(e.clientX-down.x,e.clientY-down.y)>4)return;const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera);const hit=ray.intersectObjects(group.children,true).find(h=>h.object.userData.node&&visibleInScene(h.object));if(hit)latest.current.onSelect(hit.object.userData.node);};
    renderer.domElement.addEventListener('pointerdown',onDown);renderer.domElement.addEventListener('pointerup',onUp);
    let lastStatus=0;
    function frame(){h.frame=requestAnimationFrame(frame);const t=h.recordTime??latest.current.time;updateStage(h,t);if(aimAtSceneCamera(h,viewRef.current))controls.enabled=false;else if(h.recordTime===null&&!h.gizmo?.dragging){controls.enabled=true;controls.update();}h.gizmo?.sync(group);if(h.picture?.textures.source){const fps=latest.current.project.timeline.fps;if(h.recordTime===null)for(const role of ['source','mask','depth'] as const)if(h.picture.open[role]?.follow(t,latest.current.playing,fps))h.picture.textures[role]!.needsUpdate=true;}drawEditor(h,t);if(performance.now()-lastStatus>250){lastStatus=performance.now();setLookNote(h.lookFailed);const failed=h.simulations.find(s=>s.error),lag=h.simulations.some(s=>Math.abs(s.time-t)>1/60+.001),calculated=Math.max(0,Math.min(...h.simulations.map(s=>s.time)));setSimStatus(failed?failed.error:h.simulations.length?(lag?'Calculating '+t.toFixed(2)+' s · showing '+calculated.toFixed(2)+' s':'Simulation ready · '+calculated.toFixed(2)+' s'):'');}}frame();
    if(cameraRef)cameraRef.current={frameSelection:()=>frameObjects(true),frameAll:()=>frameObjects(),distance:()=>camera.position.distanceTo(controls.target)};
    return()=>{cancelRecordRef?.current?.();cancelAnimationFrame(h.frame);resize.disconnect();h.gizmo?.dispose();h.look?.dispose();controls.dispose();grid.geometry.dispose();(grid.material as THREE.Material).dispose();stage.dispose();renderer.domElement.remove();sceneRef.current=null;exportRef.current=null;recordRef.current=null;if(imageRef)imageRef.current=null;if(finishedRef)finishedRef.current=null;if(framesRef)framesRef.current=null;if(cameraRef)cameraRef.current=null;};
  },[]);
  useEffect(()=>{sceneRef.current?.gizmo?.setMode(tool);},[tool]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.defaultPrevented||disabled||(e.target as HTMLElement)?.closest('input,textarea,select,button,a,[contenteditable=true],[role=dialog]'))return;if(e.key==='Escape'&&sceneRef.current?.gizmo?.dragging){e.preventDefault();sceneRef.current.gizmo.cancel();}const mode=({w:'translate',e:'rotate',r:'scale'} as const)[e.key.toLowerCase() as 'w'|'e'|'r'];if(mode&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();setTool(mode);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[disabled]);
  useEffect(()=>{
    if(!fontAssets.ready){const wait=async()=>{throw new Error('Wait for the scene fonts to load, then export again.');};exportRef.current=wait;recordRef.current=wait;if(imageRef)imageRef.current=wait;if(finishedRef)finishedRef.current=wait;if(framesRef)framesRef.current=wait;return;}
    const current=sceneRef.current;if(!current)return;const h:Handle=current;h.gizmo?.detach();const started=performance.now(),evaluation=evaluator.current.evaluate(project.graph),{stats,deviceNotes,motion,simulationKind}=buildStage(h,project,evaluation,{fontAssets,viewed:h.viewed,wire,draft:()=>h.gizmo?.draft,onError:setError});
    setSimDevice([...new Set(h.simulations.map(s=>s.backend))].join(' + '));let gpuDensity=false;h.group.traverse(o=>{if(o.userData.gpuDensity)gpuDensity=true;});setSimVolumeDevice(gpuDensity?'GPU':'');setSimDeviceHelp(deviceNotes.length?[...new Set(deviceNotes)].join(' '):'Particle simulations use the GPU when available. Choose Simulation device in Advanced controls.');setEmpty(evaluation.items.length===0);
    const switched=cameraProject.current!==project.id;
    if(switched||h.motion!==motion||h.simulationKind!==simulationKind){h.motion=motion;h.simulationKind=simulationKind;home();}
    const validView=(candidate:string|null)=>candidate&&(["editor","top","front","right"].includes(candidate)||h.cameras.has(candidate))?candidate:[...h.cameras.keys()][0]||"editor";
    if(!switched&&validView(viewRef.current)!==viewRef.current){const next=validView(null);viewRef.current=next;setView(next);}
    if(switched){cameraProject.current=project.id;setView(validView(localStorage.getItem('fluxini.view.'+project.id)));try{const saved=JSON.parse(localStorage.getItem('fluxini.camera.'+project.id)||'null');if(saved&&[...saved.position,...saved.target].length===6&&[...saved.position,...saved.target].every(Number.isFinite)){h.camera.position.fromArray(saved.position);h.controls.target.fromArray(saved.target);h.controls.update();}}catch{}}
    stats.ms=Math.round(performance.now()-started);latest.current.onStats(stats);
    const filename=()=>latest.current.project.name.replace(/[^a-z0-9-]+/gi,'-').toLowerCase();
    const capture=async(options:RenderOptions,job:(render:(time:number)=>Promise<void>,signal:AbortSignal,look:LookPass|null)=>Promise<void>,withLook=true)=>{
      if(h.recordTime!==null)throw new Error('An export is already running.');
      const controller=new AbortController(),r=h.renderer,oldSize=r.getSize(new THREE.Vector2()),oldRatio=r.getPixelRatio(),oldAspect=h.camera.aspect,oldGrid=h.grid.visible,oldEnabled=h.controls.enabled;
      const picture=latest.current.project.picture,background:RenderBackground=options.background??(picture?'picture':'scene');
      if(picture&&background!=='scene'){if(!h.picture)throw new Error('The picture is still loading. Try again in a moment.');if(h.picture.error)throw new Error(h.picture.error);}
      if(background==='picture'&&!picture)throw new Error('Add a photo or clip in Picture first.');
      const width=options.width??Math.round(oldSize.x*oldRatio),height=options.height??Math.round(oldSize.y*oldRatio);
      if(!Number.isInteger(width)||!Number.isInteger(height)||width<64||height<64||width>3840||height>3840)throw new Error('Choose a render size from 64 × 64 up to 3840 pixels on the longest side.');
      if(cancelRecordRef)cancelRecordRef.current=()=>controller.abort();
      h.recordTime=latest.current.time;h.gizmo?.detach();h.grid.visible=false;h.controls.enabled=false;setRecording(true);
      r.setPixelRatio(1);r.setSize(width,height,false);h.camera.aspect=width/height;h.camera.updateProjectionMatrix();
      const wanted=latest.current.project.look,look=withLook&&showsLook(wanted)?lookPass(h):null;if(look){look.resize(width,height);r.domElement.style.opacity='0';}
      const render=async(t:number)=>{h.recordTime=t;updateStage(h,t);await abortable(Promise.all([...h.loading,...h.simulations.map(s=>s.ready(t)),...(background==='scene'?[]:Object.values(h.picture?.open||{}).map(m=>m.seek(t,latest.current.project.timeline.fps)))]),controller.signal);
        updateStage(h,t);h.group.updateMatrixWorld(true);aimAtSceneCamera(h,viewRef.current);
        h.gizmo?.control.detach();
        if(background==='scene')r.render(h.scene,h.camera);
        else{for(const [role,media] of Object.entries(h.picture?.open||{}))if(media.image instanceof HTMLVideoElement)h.picture!.textures[role as PictureRole]!.needsUpdate=true;draw(h,background);}
        if(look)look.draw(r.domElement,wanted!,{time:t,fps:latest.current.project.timeline.fps,opaque:background!=='transparent',exact:true});
      };
      try{await job(render,controller.signal,look);}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))throw e;}
      finally{h.recordTime=null;r.domElement.style.opacity='';h.grid.visible=oldGrid;h.controls.enabled=oldEnabled;r.setPixelRatio(oldRatio);r.setSize(oldSize.x,oldSize.y,false);h.camera.aspect=oldAspect;h.camera.updateProjectionMatrix();h.fit();updateStage(h,latest.current.time);setRecording(false);setRenderProgress('');if(cancelRecordRef)cancelRecordRef.current=null;}
    };
    exportRef.current=()=>capture({},async(render,signal)=>{const t=latest.current.time;await render(t);const copy=h.group.clone(true);materializeGpuParticles(h.group,copy);const cleanupPaint=materializePaintExport(copy);copy.traverse(o=>{if(o.userData.volume)o.visible=false;if(o.userData.exportParticles)o.visible=true;});const cleanup=prepareParticleExport(copy);let data;try{data=await new GLTFExporter().parseAsync(copy,{binary:true});}finally{cleanup();cleanupPaint();}if(!(data instanceof ArrayBuffer))throw new Error('Could not encode this frame.');if(!signal.aborted)download(new Blob([data],{type:'model/gltf-binary'}),filename()+'-frame-'+Math.round(t*latest.current.project.timeline.fps)+'.glb');},false);
    const encoded=(look:LookPass|null,type:string)=>new Promise<Blob>((resolve,reject)=>(look?.canvas??h.renderer.domElement).toBlob(b=>b?resolve(b):reject(new Error('Could not encode this image.')),type,.92)),png=(look:LookPass|null)=>encoded(look,'image/png');
    const renderRange=(options:RenderOptions)=>{const project=latest.current.project;return renderSchedule(continuousPreview(project)?MAX_SCENE_DURATION:project.timeline.duration,project.timeline.fps,{start:0,end:project.timeline.duration,...options});};
    if(framesRef)framesRef.current=(options={})=>{const schedule=renderRange(options);return capture(options,async(render,signal,look)=>{const zip=new ZipWriter();
      for(let i=0;i<schedule.count;i++){await render(schedule.time(i));await zip.add('frame-'+String(i).padStart(5,'0')+'.png',await abortable(png(look),signal));setRenderProgress('Rendering frame '+(i+1)+' / '+schedule.count);}
      if(!signal.aborted)download(zip.finish(),filename()+'-frames.zip');});};
    if(imageRef)imageRef.current=(options={})=>capture(options,async(render,signal,look)=>{const t=latest.current.time;setRenderProgress('Rendering image…');await render(t);const blob=await png(look);if(!signal.aborted)download(blob,filename()+'-frame-'+Math.round(t*latest.current.project.timeline.fps)+'.png');});
    // Returns the picture for a saved copy, null when none fits in `limit` bytes, or 'cancelled'.
    if(finishedRef)finishedRef.current=async(options,limit)=>{let made:unknown='cancelled';await capture(options,async(render,signal,look)=>{const {time:t}=latest.current,canvas=look?.canvas??h.renderer.domElement;setRenderProgress('Adding the finished picture…');
      const picture=await makeFinished(async(type:string)=>{await render(t);return abortable(encoded(look,type),signal);},{width:canvas.width,height:canvas.height,time:t,limit} as {limit:number});if(!signal.aborted)made=picture;});return made;};
    recordRef.current=(options={})=>{const project=latest.current.project,schedule=renderRange(options);return capture(options,async(render,signal,look)=>{
      const blob=await encodeVideo(look?.canvas??h.renderer.domElement,project.timeline.fps,schedule,render,signal,(frame,total)=>setRenderProgress('Rendering frame '+frame+' / '+total),options.background==='transparent'?()=>{if(look)return premultipliedRows(look.pixels(),look.canvas.width,look.canvas.height);const gl=h.renderer.getContext(),pixels=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);h.renderer.setRenderTarget(null);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;}:undefined);
      if(!signal.aborted)download(blob,filename()+'.webm');
    });};
  },[renderKey,wire,fontAssets.fonts,fontAssets.ready]);
  const pictureKey=(['source','mask','depth'] as const).map(role=>project.picture?.[role]?.hash||'').join();
  useEffect(()=>{const h=sceneRef.current,picture=latest.current.project.picture;if(!h)return;h.fit();if(!picture)return;let active=true;
    const loaded:LoadedPicture={open:{},textures:{}},release=()=>{for(const media of Object.values(loaded.open))media.close();for(const texture of Object.values(loaded.textures))texture.dispose();loaded.open={};loaded.textures={};};
    const load=async()=>{const problems:string[]=[];await Promise.all((['source','mask','depth'] as const).map(async role=>{const media=picture[role];if(!media)return;try{const open=await openMedia(media,role);if(!active){open.close();return;}
        loaded.open[role]=open;loaded.textures[role]=pictureTexture(open.image);}catch(e){problems.push((e as Error)?.message||'A picture file could not be opened.');}}));
      if(!active)return;loaded.error=problems[0];h.picture=loaded;setPictureNote(problems[0]||'');};
    void load();const again=()=>{if(loaded.error){h.picture=null;release();void load();}};window.addEventListener(MEDIA_STORED,again);
    return()=>{active=false;window.removeEventListener(MEDIA_STORED,again);h.picture=null;setPictureNote('');release();};
  },[pictureKey]);
  return <div className={'viewport '+(preview?'is-preview':'')}><div ref={host} className="viewport-canvas" aria-label="Interactive 3D scene"/>{error&&<div className="viewport-error">{error}</div>}{pictureNote&&!error&&<div className="picture-note" role="status">{pictureNote}</div>}{lookNote&&!pictureNote&&!error&&<div className="picture-note" role="status">{lookNote}</div>}{!fontAssets.ready&&<div className="font-loading-note" role="status">Loading scene fonts…</div>}
    {empty&&!error&&<div className="empty-scene-note"><strong>Build your composition.</strong><span>Add an effect, then shape its look and motion.</span><button onClick={onAdd}>Add an effect</button></div>}
    <div className="viewport-top"><span className="view-label"><Box size={13}/><select aria-label="Viewport camera" disabled={recording} className="viewport-camera" value={view} onChange={e=>{const next=e.target.value,h=sceneRef.current;if(!h)return;setView(next);viewRef.current=next;localStorage.setItem('fluxini.view.'+project.id,next);if(!h.cameras.has(next)){h.camera.fov=38;h.camera.up.set(0,1,0);h.controls.target.set(0,0,0);h.camera.position.set(...(next==='top'?[0,24,.001]:next==='front'?[0,0,24]:next==='right'?[24,0,0]:[12,9,18]) as [number,number,number]);h.controls.enabled=true;h.controls.update();h.camera.updateProjectionMatrix();saveCamera();}}}><option value="editor">Perspective</option><option value="top">Top</option><option value="front">Front</option><option value="right">Right</option>{project.graph.nodes.filter(n=>n.type==='camera').map(n=><option key={n.id} value={n.id}>{n.label}</option>)}</select>{!simDevice&&simVolumeDevice&&<span className="simulation-device" data-volume-backend={simVolumeDevice} title={simDeviceHelp}> · GPU volume</span>}{simDevice&&<span className="simulation-device" data-simulation-backend={simDevice} title={simDeviceHelp}> · {simDevice} simulation{simVolumeDevice&&<span data-volume-backend={simVolumeDevice}> · GPU volume</span>}</span>}</span><span className={'simulation-status '+(preview?'amber':'')} role="status">{recording?renderProgress||'Rendering…':(preview?'Preview · ':'')+(simStatus||(playing?'Playing':'Paused'))}</span></div>
    <div className="viewport-tools"><button aria-label="Move object" title="Move · W" disabled={disabled||recording} aria-pressed={tool==='translate'} onClick={()=>setTool('translate')}><Move size={17}/></button><button aria-label="Rotate object" title="Rotate · E · geometry and Transform nodes" disabled={disabled||recording} aria-pressed={tool==='rotate'} onClick={()=>setTool('rotate')}><Rotate3D size={17}/></button><button aria-label="Scale object" title="Uniform scale · R" disabled={disabled||recording} aria-pressed={tool==='scale'} onClick={()=>setTool('scale')}><Scaling size={17}/></button><button title="Frame selection · F" aria-label="Frame selection" onClick={()=>frameObjects(true)}><Focus size={17}/></button><button title="Frame all · Home" aria-label="Frame all" onClick={()=>frameObjects()}><Scan size={17}/></button><button title="Reset camera" disabled={recording} onClick={()=>{editorView();home();saveCamera();}}><RotateCcw size={17}/></button><button title="Toggle grid" aria-pressed={gridOn} className={gridOn?'active':''} onClick={()=>{setGridOn(!gridOn);if(sceneRef.current)sceneRef.current.grid.visible=!gridOn;}}><Grid2X2 size={17}/></button><button title="Toggle wireframe" aria-pressed={wire} className={wire?'active':''} disabled={recording} onClick={()=>setWire(!wire)}><Box size={17}/></button></div>
    <div className="viewport-bottom"><span>{project.graph.nodes.some(n=>n.type==='camera'&&n.id===view)?'Saved camera view · choose Perspective to orbit':<>Drag to orbit <b>·</b> Right-drag to pan <b>·</b> Scroll to zoom</>}</span><span className="time-badge"><Film size={11}/>{time.toFixed(2)} s</span></div>
  </div>;
}
