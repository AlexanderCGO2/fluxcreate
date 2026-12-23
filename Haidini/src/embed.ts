// Draws FluxEffects scenes inside other apps. See docs/EMBEDDING.md.
import {FontLoader,type Font} from 'three/addons/loaders/FontLoader.js';
import helvetiker from './assets/helvetiker_bold.typeface.json';
import {aimAtSceneCamera,buildStage,createStage,drawLayer,homeView,sceneKey,updateStage} from './components/sceneStage.ts';
import {pictureTexture,type PictureTextures} from './components/pictureCompositor.ts';
import {readCutout} from './components/pictureMedia.ts';
import {GraphEvaluator} from './engine/evaluator.ts';
import {pictureDefaults,type Picture} from './engine/picture.ts';
import {parseProject,type Project} from './engine/project.ts';
import {abortable} from './engine/renderExport.ts';

export const MAX_RENDER_SIDE=3840;
export type FontData=Font['data'];
export type SceneRendererOptions={
 /** Where the app serves the bundled `src/engine/simulation.worker.ts`. */
 workerURL:string|URL;
 /** Returns the data of a font that was imported into FluxEffects. Built-in fonts do not need it. */
 loadFont?:(id:string)=>Promise<FontData>};
export type SceneImage=HTMLCanvasElement|ImageBitmap;
export type SceneFrame={
 /** Seconds from the start of the scene. */
 time:number;width:number;height:number;
 /** Without it, the scene's own camera is used, or the default view if it has none. */
 camera?:{position:[number,number,number];target:[number,number,number];fov?:number};
 /**
  * What hides the scene. Distances are metres from the camera. The picture itself is not drawn, except
  * inside water: pass it as `source` to see it bent and mirrored there.
  */
 picture?:{source?:SceneImage;mask?:SceneImage;depth?:SceneImage}&Partial<Pick<Picture,'subject'|'near'|'far'|'whiteIsNear'>>;
 signal?:AbortSignal};
export type SceneRenderer={
 /** Resolves once fonts are loaded and the scene is built. Styling changes keep running simulations. */
 setProject:(project:unknown)=>Promise<{project:Project;warnings:string[]}>;
 /** Resolves with the finished frame. The canvas is reused, so copy it before the next render. */
 render:(frame:SceneFrame)=>Promise<HTMLCanvasElement>;
 /** Frees the graphics context. */
 dispose:()=>void};

/** Throws when WebGL is unavailable. */
export function createSceneRenderer({workerURL,loadFont}:SceneRendererOptions):SceneRenderer{
 const stage=createStage(),evaluator=new GraphEvaluator(),{renderer,camera}=stage;renderer.setPixelRatio(1);
 const fallback=new FontLoader().parse(helvetiker),fonts=new Map<string,Font>([['helvetiker_bold',fallback]]);
 let project:Project|undefined,built='',home=homeView('',true,1),error='',disposed=false,warnings:string[]=[],tail:Promise<unknown>=Promise.resolve();
 // Calls run one after another, because they share one canvas and one set of simulations.
 function queue<T>(job:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
  const turn=tail.then(()=>{if(disposed)throw new Error('This scene renderer was closed.');signal?.throwIfAborted();return job();});
  tail=turn.catch(()=>{});return signal?abortable(turn,signal):turn;
 }
 async function sceneFonts(next:Project){
  const found=new Map<string,Font>(),errors=new Map<string,string>();
  for(const id of new Set(next.graph.nodes.filter(n=>n.type==='text').map(n=>String(n.params.font)))){
   if(!fonts.has(id))try{const {BUILTIN_FONTS}=await import('./engine/builtinFonts.ts'),data=(BUILTIN_FONTS as unknown as Record<string,FontData>)[id]??await loadFont?.(id);if(data)fonts.set(id,new FontLoader().parse(data));}catch{/* The warning below covers it. */}
   if(!fonts.has(id))errors.set(id,'Missing font. Showing Helvetiker Bold.');found.set(id,fonts.get(id)??fallback);
  }
  return {fonts:found,errors};
 }
 // One texture per role. An ImageBitmap cannot change, so it is uploaded once; a canvas is read every time.
 const loaded:{[role in 'source'|'mask'|'depth']?:{image:SceneImage;texture:ReturnType<typeof pictureTexture>}}={};
 function texture(role:'source'|'mask'|'depth',image?:SceneImage){
  const old=loaded[role];if(old&&old.image===image&&image instanceof ImageBitmap)return old.texture;
  old?.texture.dispose();delete loaded[role];if(!image)return undefined;
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const context=canvas.getContext('2d',{willReadFrequently:role==='mask'})!;context.drawImage(image,0,0);if(role==='mask')readCutout(canvas,context);
  const next=pictureTexture(canvas);loaded[role]={image,texture:next};return next;
 }
 return {
  setProject:input=>queue(async()=>{
   const next=parseProject(input),key=sceneKey(next);
   if(key!==built){
    const fontAssets=await sceneFonts(next);if(disposed)throw new Error('This scene renderer was closed.');
    project=next;built='';error='';
    const result=buildStage(stage,next,evaluator.evaluate(next.graph),{fontAssets,viewed:()=>project!,workerURL,onError:message=>{error=message;}});
    home=homeView(result.simulationKind,result.motion,1);warnings=Object.values(result.stats.diagnostics);built=key;
   }
   project=next;return {project:next,warnings};
  }),
  render:({time,width,height,camera:view,picture,signal})=>queue(async()=>{
   if(!project||!built)throw new Error('Set a scene first.');
   if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=MAX_RENDER_SIDE))throw new Error('Choose whole pixel sizes up to '+MAX_RENDER_SIDE+'.');
   if(!Number.isFinite(time)||time<0)throw new Error('Choose a time from 0 seconds.');
   if(renderer.getContext().isContextLost())throw new Error('The graphics context was lost. Create a new scene renderer.');
   if(renderer.domElement.width!==width||renderer.domElement.height!==height)renderer.setSize(width,height,false);
   camera.aspect=width/height;
   const aim=()=>{const id=[...stage.cameras.keys()].find(id=>!view&&aimAtSceneCamera(stage,id));if(id)return;
    const {position,target}=view??home;camera.position.set(...position);camera.up.set(0,1,0);camera.lookAt(...target);camera.fov=view?.fov??38;camera.updateProjectionMatrix();camera.updateMatrixWorld();};
   aim();updateStage(stage,time);
   const ready=Promise.all([...stage.loading,...stage.simulations.map(s=>s.ready(time))]);await (signal?abortable(ready,signal):ready);
   if(error)throw new Error(error);
   // Sprites face the camera, and the camera may itself be animated.
   updateStage(stage,time);aim();updateStage(stage,time);
   const textures:PictureTextures={source:texture('source',picture?.source),mask:texture('mask',picture?.mask),depth:texture('depth',picture?.depth)};
   const {position,target}=view??home,distance=view||!stage.cameras.size?Math.hypot(...position.map((v,i)=>v-target[i])):25;
   const settings=picture&&{...pictureDefaults(distance),...Object.fromEntries(Object.entries(picture).filter(([,v])=>v!==undefined))};
   drawLayer(stage,'transparent',textures,settings);
   return renderer.domElement;
  },signal),
  dispose(){if(disposed)return;disposed=true;texture('source');texture('mask');texture('depth');stage.dispose();renderer.forceContextLoss();}
 };
}
