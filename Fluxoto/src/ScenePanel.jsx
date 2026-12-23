import React,{useEffect,useRef,useState} from 'react';
import {Cloud,Droplets,Flame,Move,RefreshCw,Shuffle,Type} from 'lucide-react';
import {PLACEMENT,SCENES,normalizeScene} from '../../FluxFX/scenes.mjs';
import {holdImage} from './renderer.mjs';
import {PREVIEW_EDGE,choosePhoto,drawScene,frameOf,insertScene,isPhoto,photoLook,sceneLayer,scenePhoto,scenePicture,showsPhoto,staleWater} from './scene-object.mjs';
import './scene.css';

const ICONS={smoke:Cloud,sparks:Flame,water:Droplets,type:Type};
let previews=0;
// The person places the simulation and sets its wind, time and color. Physics draws it, without AI.
// While something moves the scene is drawn small. It is saved at full detail once the hand is still.
const drawnOver=(scene,photo)=>photo&&showsPhoto({scene})?{...scene,over:photoLook(photo)}:scene;
export function useScenes({project,projectRef,commit,amend,select,notice}){
  const [draft,setDraft]=useState(null),[busy,setBusy]=useState(''),live=useRef(null),task=useRef(null),key=useRef('');
  const show=next=>{live.current=next;setDraft(next);if(!next&&key.current){holdImage(key.current,null);key.current='';}};
  const stop=()=>{task.current?.abort();task.current=null;setBusy('');show(null);};
  useEffect(()=>()=>task.current?.abort(),[]);
  const find=id=>projectRef.current.layers.find(l=>l.id===id&&l.scene),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const run=async(label,job)=>{task.current?.abort();const mine=new AbortController();task.current=mine;setBusy(label);
    try{await job(mine.signal);}catch(e){if(task.current===mine&&!mine.signal.aborted){notice(e.message);show(null);}}finally{if(task.current===mine){task.current=null;setBusy('');}}};
  async function preview(){
    const now=live.current;if(!now||now.drawing)return;now.drawing=true;
    try{while(live.current===now&&now.drawn!==now.scene){
      const scene=now.scene,layer=find(now.id);if(!layer)return stop();
      const canvas=await drawScene({...layer,scene},scenePhoto(projectRef.current,layer),{edge:PREVIEW_EDGE});if(live.current!==now||now.saving)return;
      const name='scene-preview:'+ ++previews;holdImage(name,canvas);const old=key.current;key.current=name;now.drawn=scene;now.src=name;setDraft({...now});if(old)holdImage(old,null);
    }}catch(e){if(live.current===now){notice(e.message);show(null);}}finally{now.drawing=false;}
  }
  // Starts from the newest settings, which may be ahead of what the screen shows when keys repeat quickly.
  const change=({id},update)=>{
    const base=live.current?.id===id?live.current:null,layer=find(id);if(!layer)return false;const from=base?.scene??layer.scene;let scene;
    try{const edit=typeof update==='function'?update(from):update;scene=normalizeScene({...from,...edit,place:{...from.place,...edit.place},settings:{...from.settings,...edit.settings}});}catch(e){notice(e.message);return false;}
    task.current?.abort();if(base){base.scene=scene;base.saving=false;setDraft({...base});}else show({id:layer.id,scene,before:layer.scene,src:null,drawn:null});preview();return true;
  };
  const settle=()=>{
    const now=live.current;if(!now||now.saving)return;const layer=find(now.id);if(!layer)return stop();if(same(now.scene,layer.scene)&&!now.again)return stop();
    now.saving=true;run('Drawing at full detail…',async signal=>{
      const photo=scenePhoto(projectRef.current,layer),frame=photo?frameOf(photo):{},scene=drawnOver(now.scene,photo);
      const src=scenePicture(await drawScene({...layer,...frame,scene},photo,{signal}));signal.throwIfAborted();
      const current=find(now.id);if(live.current!==now)return;if(!current||current.locked||!same(current.scene,now.before)){show(null);return;}
      const image=new window.Image();image.src=src;await image.decode();signal.throwIfAborted();
      commit(p=>({...p,layers:p.layers.map(l=>l.id===now.id?{...l,...frame,src,scene}:l)}));show(null);
    });
  };
  const again=layer=>{show({id:layer.id,scene:layer.scene,before:layer.scene,src:null,drawn:layer.scene,again:true});settle();};
  const add=(kind,selected)=>{
    show(null);run(`Preparing ${SCENES[kind].label.toLowerCase()}…`,async signal=>{
      const photo=choosePhoto(projectRef.current,selected),layer=sceneLayer(projectRef.current,kind,photo),src=scenePicture(await drawScene(layer,photo,{signal}));signal.throwIfAborted();
      if(photo&&!projectRef.current.layers.some(l=>l.id===photo.id))throw Error('The photo was removed. Add the simulation again.');
      if(commit(p=>insertScene(p,{...layer,src,scene:drawnOver(layer.scene,photo)})))select(layer.id);
    });
  };
  // Keeps water in step with its photo. The redraw belongs to the photo's change, so it is not an undo step of its own.
  const refused=useRef('');
  useEffect(()=>{
    if(draft||busy)return;const layer=staleWater(project)[0];if(!layer)return;const photo=scenePhoto(project,layer),state=layer.id+photoLook(photo)+JSON.stringify([frameOf(photo),layer.scene]);if(refused.current===state)return;
    const timer=setTimeout(()=>run('Updating the water…',async signal=>{
      try{
        const scene=drawnOver(layer.scene,photo),frame=frameOf(photo),src=scenePicture(await drawScene({...layer,...frame,scene},photo,{signal}));signal.throwIfAborted();
        const image=new window.Image();image.src=src;await image.decode();signal.throwIfAborted();const now=find(layer.id);
        if(now&&same(now.scene,layer.scene))amend(p=>({...p,layers:p.layers.map(l=>l.id===layer.id?{...l,...frame,src,scene}:l)}));
      }catch(e){if(!signal.aborted)refused.current=state;throw e;}
    }),400);
    return()=>clearTimeout(timer);
  },[project,draft,busy]);
  const apply=p=>{const d=live.current;return d?.src?{...p,layers:p.layers.map(l=>l.id===d.id?{...l,src:d.src}:l)}:p;};
  return{draft,busy,change,settle,again,add,stop,apply};
}

export function SceneAdd({scenes,disabled,selected}){
  return <section className="depth scene-add" aria-label="Add a simulation"><header><h3>Add to the photo</h3></header><div className="scene-kinds">{Object.entries(SCENES).map(([kind,{label}])=>{const Icon=ICONS[kind];return <button key={kind} type="button" disabled={disabled||!!scenes.busy} onClick={()=>scenes.add(kind,selected)}><Icon size={17}/>{label}</button>;})}</div>{scenes.busy&&<p role="status">{scenes.busy}</p>}</section>;
}

function Control({name,spec,value,disabled,onChange,onSettle}){
  const settle={onPointerUp:onSettle,onKeyUp:onSettle,onBlur:onSettle};
  if(spec.kind==='number')return <label className="scene-control"><span>{spec.label}</span><input type="range" min={spec.min} max={spec.max} step={spec.step} value={value} disabled={disabled} aria-label={spec.label} onChange={e=>onChange({[name]:e.target.valueAsNumber})} {...settle}/><output>{Math.round(value*10)/10}{spec.unit}</output></label>;
  if(spec.kind==='color')return <label className="scene-control"><span>{spec.label}</span><input type="color" value={value} disabled={disabled} aria-label={spec.label} onChange={e=>onChange({[name]:e.target.value})} onBlur={onSettle}/></label>;
  if(spec.kind==='choice')return <label className="scene-control"><span>{spec.label}</span><select value={value} disabled={disabled} aria-label={spec.label} onChange={e=>{onChange({[name]:e.target.value});onSettle();}}>{spec.options.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>;
  return <TextControl {...{name,spec,value,disabled,onChange,onSettle}}/>;
}
// An empty field is allowed while typing, but not in the scene.
function TextControl({name,spec,value,disabled,onChange,onSettle}){
  const [text,setText]=useState(value);useEffect(()=>setText(value),[value]);
  return <label className="scene-control"><span>{spec.label}</span><input type="text" maxLength={spec.max} value={text} disabled={disabled} aria-label={spec.label} onChange={e=>{setText(e.target.value);if(e.target.value.trim())onChange({[name]:e.target.value});}} onKeyDown={e=>{if(e.key==='Enter')onSettle();}} onBlur={()=>{setText(value);onSettle();}}/></label>;
}

export function ScenePanel({layer,project,scenes,disabled,hasSelection,makeMask,onError}){
  const live=scenes.draft?.id===layer.id?scenes.draft.scene:layer.scene,photo=scenePhoto(project,layer),{label,controls}=SCENES[live.kind],off=disabled;
  const set=settings=>scenes.change(layer,{settings}),place=values=>scenes.change(layer,{place:values}),order=async value=>{
    try{const edit={order:value};if(value==='subject'&&hasSelection)edit.subject=await makeMask(photo);if(scenes.change(layer,edit))scenes.settle();}catch(e){onError(e.message);}};
  const depth=!!photo?.fx?.depth,subject=!!live.subject||hasSelection&&!!photo;
  return <section className="depth scene" aria-label={label}>
    <header><h3>{label}</h3><button type="button" disabled={off||!!scenes.busy} title="Draw it again, for example after moving the photo or changing its depth" onClick={()=>scenes.again(layer)}><RefreshCw size={14}/>Redraw</button></header>
    <p><Move size={13}/> Drag the round handle on the canvas to move it.</p>
    <fieldset disabled={off}><legend>Where it goes</legend>
      <div className="scene-order" role="radiogroup" aria-label="Where it goes">{[['front','In front',true],['depth','In the scene',depth],['subject','Behind',subject]].map(([id,text,can])=><button key={id} type="button" role="radio" aria-checked={live.order===id} disabled={!can} onClick={()=>order(id)}>{text}</button>)}</div>
      {live.order==='subject'&&hasSelection&&photo&&<button type="button" onClick={()=>order('subject')}>Use the current selection as the subject</button>}
      {(!depth||!subject)&&<p>{[!depth&&'Find depth on the photo to weave it into the scene.',!subject&&'Select the subject with Smart Select to put it behind.'].filter(Boolean).join(' ')}</p>}
      {live.order==='depth'&&depth&&<Control name="distance" spec={PLACEMENT.distance} value={live.place.distance} onChange={place} onSettle={scenes.settle}/>}
      <Control name="size" spec={PLACEMENT.size} value={live.place.size} onChange={place} onSettle={scenes.settle}/></fieldset>
    <fieldset disabled={off}><legend>How it looks</legend>{Object.entries(controls).filter(([name])=>name!=='seed').map(([name,spec])=><Control key={name} name={name} spec={spec} value={live.settings[name]} onChange={set} onSettle={scenes.settle}/>)}
      {controls.seed&&live.kind!=='water'&&<button type="button" onClick={()=>{if(set({seed:1+Math.floor(Math.random()*9999)}))scenes.settle();}}><Shuffle size={14}/>Another variation</button>}</fieldset>
    <p role="status">{scenes.busy}</p>
  </section>;
}

// Stands where the simulation starts. Drag it, or use the arrow keys.
export function SceneHandle({layer,scenes,scale,toCanvas}){
  const live=scenes.draft?.id===layer.id?scenes.draft.scene:layer.scene,{x,y}=live.place,dragging=useRef(false),limit=v=>Math.round(Math.max(-50,Math.min(150,v))*2)/2,move=(nx,ny)=>scenes.change(layer,{place:{x:limit(nx),y:limit(ny)}}),nudge=(dx,dy)=>scenes.change(layer,({place})=>({place:{x:limit(place.x+dx),y:limit(place.y+dy)}}));
  const follow=e=>{const p=toCanvas(e),a=-layer.rotation*Math.PI/180,dx=p.x-layer.x-layer.width/2,dy=p.y-layer.y-layer.height/2;move(((dx*Math.cos(a)-dy*Math.sin(a))/layer.width+.5)*100,((dx*Math.sin(a)+dy*Math.cos(a))/layer.height+.5)*100);},end=()=>{if(dragging.current){dragging.current=false;scenes.settle();}};
  return <div className="light-frame" style={{left:layer.x*scale,top:layer.y*scale,width:layer.width*scale,height:layer.height*scale,transform:`rotate(${layer.rotation}deg)`}}><button type="button" className="light-handle scene-handle" aria-label={`${SCENES[live.kind].anchor}: ${Math.round(x)}% across, ${Math.round(y)}% down. Drag it, or use the arrow keys.`} style={{left:`${x}%`,top:`${y}%`}}
    onPointerDown={e=>{e.stopPropagation();if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);dragging.current=true;}} onPointerMove={e=>{if(dragging.current){e.stopPropagation();follow(e);}}} onPointerUp={e=>{e.stopPropagation();end();}} onPointerCancel={end}
    onKeyDown={e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;e.preventDefault();e.stopPropagation();const n=e.shiftKey?10:1;nudge(d[0]*n,d[1]*n);}} onKeyUp={e=>{if(e.key.startsWith('Arrow'))scenes.settle();}}><Move size={16}/></button></div>;
}
export {isPhoto};
