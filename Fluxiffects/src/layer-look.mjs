import {definition,normalizeStack} from '../../FluxFX/format.mjs';

// A look on a layer is a FluxFX stack, the same one FluxFoto and FluxVideo use. See docs/LOOKS.md.
// Its keyframe times count from the layer's first picture. `fxOffset` is how much of that has been trimmed away.
const EPSILON=1e-6,LIMIT=172800;
/** Depth belongs to one still picture, so these effects have nothing to work with here. */
export const needsDepth=name=>definition(name)?.needs==='depth';
export const canHaveLook=layer=>!!layer&&layer.type!=='audio'&&layer.type!=='null';

/** Keyframe times cannot be negative, so a layer extended to before its first picture counts from its new start. */
function place(fx,offset){
  if(offset>EPSILON)return {fx,fxOffset:offset};
  if(offset>=-EPSILON)return {fx};
  return {fx:{...fx,effects:fx.effects.map(e=>({...e,keyframes:Object.fromEntries(Object.entries(e.keyframes).map(([key,list])=>[key,list.map(k=>({...k,time:k.time-offset}))]))}))}};
}
export function normalizeLayerLook(raw,type){
  if(raw.fx==null)return {};
  const fx=normalizeStack(raw.fx);if(!fx)return {};
  if(!canHaveLook({type}))throw Error('A look belongs on a layer with a picture.');
  // Drawing a limited effect over the whole layer would be a wrong result, not a simplified one.
  if(fx.effects.some(e=>e.mask)||raw.fx.effects.some(e=>e.area))throw Error('FluxMotion cannot show effects limited to an area yet. Remove the area in the app that made it, or update FluxCreate.');
  if(fx.depth||fx.effects.some(e=>needsDepth(e.effect)))throw Error('FluxMotion cannot show depth effects yet. Remove them in FluxFoto, or update FluxCreate.');
  const offset=raw.fxOffset??0;if(typeof offset!=='number'||!Number.isFinite(offset)||Math.abs(offset)>LIMIT)throw Error('Invalid effect timing.');
  return place(fx,offset);
}
/** What changes in a layer's look when its first picture moves while its keyframes stay where they are in the composition. */
export const lookFrom=(layer,start)=>layer.fx?{fxOffset:undefined,...place(layer.fx,(layer.fxOffset??0)+start-layer.start)}:{};
export function withLook(layer,fx,fresh=false){
  const {fx:old,fxOffset,...rest}=layer;
  return fx?.effects.length?{...rest,fx,...(!fresh&&fxOffset?{fxOffset}:{})}:rest;
}

/** Older releases drop fields they do not know. A project with a look has version 2, so they refuse it instead. */
export const projectVersion=project=>project.compositions.some(c=>c.layers.some(l=>l.fx))?2:1;
export const stampVersion=project=>project.version===projectVersion(project)?project:{...project,version:projectVersion(project)};
