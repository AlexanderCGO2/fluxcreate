import React,{useEffect,useRef,useState} from 'react';
import {Cloud,Droplets,Flame,Move,Shuffle,Type} from 'lucide-react';
import {PLACEMENT,SCENES,newScene} from '../../FluxFX/scenes.mjs';
import {editSetting,keyframeAt,removeKeyframe,setKeyframe,stepKeyframe,valueAt} from './effects.mjs';
import {clipSourceTime} from './frame-time.mjs';
import {isStill,movable,movingPart,startRunningAt,startsRunning,withMovingPart} from './simulations.mjs';
import {footageOf} from './scene-stage.mjs';
import {lastMoment} from './areas.mjs';
import {Dial} from './ClipEffects.jsx';
import {OutlineTools,Surface,pictureFrame,shareAt} from './ClipArea.jsx';
import './scene.css';

export const SCENE_ICONS={smoke:Cloud,sparks:Flame,water:Droplets,type:Type};
const HINTS={smoke:'Rises, drifts and swirls',sparks:'Fly, fall and burn out',water:'A wave or a falling drop',type:'Solid letters you can turn'};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
/** What a new simulation clip starts with. */
export const sceneClip=kind=>({name:SCENES[kind].label,sourceIn:startsRunning(kind),scene:newScene(kind,kind==='type'?{place:{y:50}}:{})});

export function SceneAdd({disabled,onAdd}){
  return <div className="title-presets scene-presets">{Object.entries(SCENES).map(([kind,{label}])=>{const Icon=SCENE_ICONS[kind];return <button type="button" key={kind} disabled={disabled} onClick={()=>onAdd(kind)}><Icon size={26}/><b>{label}</b><small>{HINTS[kind]}</small></button>;})}<p>Calculated on this computer, without AI. Each one becomes a clip above your footage.</p></div>;
}

// Text may be empty while someone types, but not in the simulation.
function TextSetting({spec,value,disabled,onEdit,onSettle}){
  const [text,setText]=useState(value);useEffect(()=>setText(value),[value]);
  return <label className="fx-blend"><span>{spec.label}</span><input type="text" aria-label={spec.label} maxLength={spec.max} disabled={disabled} value={text} onChange={e=>{setText(e.target.value);if(e.target.value.trim())onEdit(e.target.value);}} onBlur={()=>{setText(value);onSettle();}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>;
}

/** Everything about the simulation of one clip. `time` is the playhead in sequence seconds. */
export function ClipScene({clip,project,monitor,bar,time,fps,disabled,problem,onDraft,onCommit,onFrames,onSeek,onEditStart,onError}){
  const [draft,setDraft]=useState(null),pending=useRef(null),[picking,setPicking]=useState(null),[following,setFollowing]=useState(false);
  const now=draft??clip,scene=now.scene,{label,controls,anchor}=SCENES[scene.kind],specs=movable(scene.kind),ending=lastMoment(clip,fps),outside=time<clip.start-1e-6||time>ending+1e-6;
  // Keyframes count in the running time of the simulation, which a changed speed stretches.
  const at=clipSourceTime(now,clamp(time,clip.start,ending)),grid=fps/clip.playbackRate,part=movingPart(scene);
  const clear=()=>{pending.current=null;setDraft(null);onDraft(null);};
  useEffect(clear,[clip.scene,clip.sourceIn,clip.id]);
  useEffect(()=>()=>onDraft(null),[]);
  const edit=change=>{const base=pending.current;if(!base)onEditStart();const from=base??{scene:clip.scene,sourceIn:clip.sourceIn};pending.current={...from,...change(from)};setDraft({...clip,...pending.current});onDraft(pending.current);};
  const settle=()=>{const next=pending.current;if(!next)return;clear();onCommit(next);};
  const set=values=>edit(({scene})=>({scene:{...scene,settings:{...scene.settings,...values}}}));
  const move=values=>edit(({scene})=>({scene:withMovingPart(scene,Object.entries(values).reduce((entry,[key,value])=>editSetting(entry,key,value,at,grid),movingPart(scene)))}));
  const put=update=>{clear();onCommit({scene:withMovingPart(clip.scene,update(movingPart(clip.scene)))});};
  const keys=key=>{const list=part.keyframes[key]??[],here=outside?null:keyframeAt(part,key,at,grid);return {animated:list.length>0,count:list.length,here,outside,previous:stepKeyframe(part,key,at,grid,-1),next:stepKeyframe(part,key,at,grid,1),
    toggle:()=>put(p=>here?removeKeyframe(p,key,at,grid):setKeyframe(p,key,at,grid)),ease:ease=>put(p=>setKeyframe(p,key,at,grid,{ease})),go:k=>onSeek(clamp(clip.start+(k.time-clip.sourceIn)/clip.playbackRate,clip.start,ending))};};
  const dial=(key,spec)=><Dial key={key} name={label} spec={{neutral:spec.value,...spec}} value={valueAt(part,key,at)} disabled={disabled} onEdit={v=>move({[key]:v})} onSettle={settle} keys={keys(key)}/>;
  const setting=([key,spec])=>{const value=scene.settings[key];
    if(spec.kind==='number')return <Dial key={key} name={label} spec={{neutral:spec.value,...spec}} value={value} disabled={disabled} onEdit={v=>set({[key]:v})} onSettle={settle}/>;
    if(spec.kind==='color')return <label key={key} className="fx-blend"><span>{spec.label}</span><input type="color" aria-label={`${label} color`} disabled={disabled} value={value} onChange={e=>set({[key]:e.target.value})} onBlur={settle}/></label>;
    if(spec.kind==='choice')return <label key={key} className="fx-blend"><span>{spec.label}</span><select aria-label={spec.label} disabled={disabled} value={value} onChange={e=>{set({[key]:e.target.value});settle();}}>{spec.options.map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>;
    return <TextSetting key={key} spec={spec} value={value} disabled={disabled} onEdit={v=>set({[key]:v})} onSettle={settle}/>;};
  // What it goes behind: something outlined in the footage that shows at the playhead.
  const outlines=project.outlines??[],outline=outlines.find(o=>o.id===scene.behind),shown=outside?null:footageOf(project,outline&&!(picking&&!picking.fix)?outline.assetId:undefined,time),from=shown?Math.max(clip.start,shown.start):0,to=shown?Math.min(ending,lastMoment(shown,fps)):0;
  const setBehind=(id,made)=>{const {behind,...rest}=clip.scene;clear();onCommit({scene:id?{...rest,behind:id}:rest},made);};
  const nameOf=o=>{const asset=project.assets.find(a=>a.id===o.assetId);return outlines.filter(x=>x.name===o.name).length>1&&asset?`${o.name}, ${asset.name}`:o.name;};
  const running=controls.moment;
  return <section className="fx clip-fx clip-scene" aria-label={label}>
    <header><h3>{label}</h3>{controls.seed&&scene.kind!=='water'&&<div className="fx-tools"><button type="button" disabled={disabled} title="The same settings, with a different course" onClick={()=>{set({seed:1+Math.floor(Math.random()*9999)});settle();}}><Shuffle size={14}/>Another variation</button></div>}</header>
    {problem&&<p className="fx-problem" role="status">{problem}</p>}
    <p className="fx-empty"><Move size={12}/> {outside?'Move the playhead onto this clip to place it on the picture.':'Drag the round handle on the picture to move it.'}</p>
    <div role="group" aria-label="Where it is">{Object.entries(specs).map(([key,spec])=>dial(key,spec))}</div>
    <div className="fx-area"><label className="fx-blend"><span>Behind</span><select aria-label="What it goes behind" disabled={disabled||!!picking||following} value={scene.behind??''} onChange={e=>e.target.value==='select'?setPicking({fix:false}):setBehind(e.target.value)}>
        <option value="">Nothing (in front)</option>{outlines.map(o=><option key={o.id} value={o.id}>{nameOf(o)}</option>)}<option value="select" disabled={!footageOf(project,undefined,time)||outside}>Select something…</option></select></label>
      {scene.behind&&!shown&&!outside&&<p className="fx-empty">The footage with this selection does not show here, so the simulation is in front.</p>}
      {shown&&(outline||picking)&&<OutlineTools clip={shown} outline={picking&&!picking.fix?null:outline} {...{project,monitor,bar,time,fps,disabled,outside,from,to,picking,setPicking,onFrames,onSeek,onError}} onBusy={setFollowing} onMade={made=>setBehind(made.id,made)}/>}</div>
    <div className="fx-area" role="group" aria-label="How it looks">
      {running&&<Dial name={label} spec={{label:'Running for',min:0,max:running.max,neutral:startsRunning(scene.kind),step:.1}} value={now.sourceIn} disabled={disabled} onEdit={v=>edit(from=>startRunningAt({...clip,...from},v))} onSettle={settle}/>}
      {Object.entries(controls).filter(([key])=>key!=='seed'&&key!=='moment'&&!specs[key]).map(setting)}</div>
    {!outside&&!picking&&!following&&<PlaceHandle {...{monitor,project,clip,anchor,disabled}} x={valueAt(part,'x',at)} y={valueAt(part,'y',at)} onMove={move} onSettle={settle}/>}
  </section>;
}

/** Stands where the simulation starts. The same numbers can be typed in the panel. */
function PlaceHandle({monitor,project,clip,anchor,disabled,x,y,onMove,onSettle}){
  const svg=useRef(),drag=useRef(null),frame=pictureFrame(project,clip),unit=project.width/(monitor?.clientWidth||project.width);
  const down=e=>{if(disabled||e.button)return;e.preventDefault();e.stopPropagation();svg.current.setPointerCapture(e.pointerId);const p=shareAt(e,svg.current,project,frame);drag.current=[x-p[0]*100,y-p[1]*100];};
  const tidy=(v,{min,max,step})=>clamp(Math.round(v/step)*step,min,max);
  const moveTo=e=>{if(!drag.current)return;const p=shareAt(e,svg.current,project,frame);onMove({x:tidy(p[0]*100+drag.current[0],PLACEMENT.x),y:tidy(p[1]*100+drag.current[1],PLACEMENT.y)});};
  const up=()=>{if(!drag.current)return;drag.current=null;onSettle();};
  return <Surface svg={svg} monitor={monitor} project={project} frame={frame} className={disabled?'locked':''} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
    <g className="scene-anchor" transform={`translate(${(x/100-.5)*frame.w} ${(y/100-.5)*frame.h}) scale(${unit})`} onPointerDown={down}><title>{anchor}</title><circle r="13"/><path d="M-6 0H6M0-6V6"/></g></Surface>;
}
