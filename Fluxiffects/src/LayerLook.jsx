import React,{useEffect,useRef,useState} from 'react';
import {Eye,EyeOff,ChevronUp,ChevronDown,Diamond,Trash2,Plus,GripVertical,Bookmark,Download,FolderOpen,X} from 'lucide-react';
import {EFFECT_GROUPS,EFFECT_NAMES,FX_BLENDS,definition,newEffect} from '../../FluxFX/format.mjs';
import {parseCube} from '../../FluxFX/lut.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {lookFromStack,readLooks,stackFromLook,writeLooks} from '../../Fluxoto/src/looks.mjs';
import {effectTime,editSetting,keyframeAt,setKeyframe,removeKeyframe,stepKeyframe,valueAt,encodeLook,readLookFile} from '../../Fluximiere/src/effects.mjs';
import {effectsSupport} from '../../Fluximiere/src/effect-renderer.mjs';
import {needsDepth} from './layer-look.mjs';
import {Curves,Dial,Wheels} from './look-controls.jsx';
import '../../Fluxoto/src/effects.css';
import './layer-look.css';

const AUTHOR={you:'You',ai:'AI suggested','ai-pixels':'AI pixels'};
const blendName=b=>b[0].toUpperCase()+b.slice(1).replace('-',' ');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

/** The effects of a saved look that a layer can show. `left` says that some were left out. */
export function layerLook(look){
  const all=stackFromLook(look).effects,effects=all.filter(e=>!needsDepth(e.effect));
  if(!effects.length)throw Error('This look only has depth effects, which FluxMotion cannot show yet.');
  return {fx:{version:1,effects},left:effects.length<all.length};
}

/** The look of one layer. `time` is the playhead in composition seconds. */
export function LayerLook({layer,time,fps,disabled,problem,onDraft,onCommit,onSeek,onEditStart,onSaveFile,onError}){
  const [draft,setDraft]=useState(null),[open,setOpen]=useState(null),[adding,setAdding]=useState(false),[looks,setLooks]=useState(readLooks),[lookName,setLookName]=useState(null),[over,setOver]=useState(null),clip={...layer,duration:layer.end-layer.start};
  const pending=useRef(null),dragged=useRef(null),menu=useRef(),addButton=useRef(),lookFile=useRef(),stored=clip.fx??null,fx=draft??stored,effects=fx?.effects??[];
  const outside=time<clip.start-1e-6||time>=clip.start+clip.duration-1e-6,at=effectTime(clip,Math.min(Math.max(time,clip.start),clip.start+clip.duration-1/fps));
  // A finished edit, an undo or another layer ends the draft.
  useEffect(()=>{pending.current=null;setDraft(null);onDraft(undefined);},[layer.fx,layer.id]);
  useEffect(()=>()=>onDraft(undefined),[]);
  useEffect(()=>{if(adding)menu.current?.querySelector('button')?.focus();},[adding]);
  const wrap=list=>list.length?{version:1,effects:list}:null;
  const edit=(id,change)=>{if(!pending.current)onEditStart();const list=(pending.current??fx).effects.map(e=>e.id===id?change(e):e);pending.current=wrap(list);setDraft(pending.current);onDraft(pending.current);};
  const editNumbers=(id,values)=>edit(id,e=>Object.entries(values).reduce((entry,[key,value])=>editSetting(entry,key,value,at,fps),e));
  const settle=()=>{if(!pending.current)return;const next=pending.current;pending.current=null;setDraft(null);onDraft(undefined);onCommit(next);};
  const change=(list,fresh)=>{pending.current=null;setDraft(null);onDraft(undefined);onCommit(wrap(list),fresh);};
  const swap=(id,update)=>change(effects.map(e=>e.id===id?update(e):e));
  const add=name=>{const entry=newEffect(name);change([...effects,entry]);setOpen(entry.id);setAdding(false);addButton.current?.focus();};
  const shift=(from,to)=>{if(to<0||to>=effects.length||from===to)return;const list=[...effects],[entry]=list.splice(from,1);list.splice(to,0,entry);change(list);};
  const applyLook=look=>{try{const {fx:next,left}=layerLook(look);setOpen(null);change(next.effects,true);if(left)onError('Depth effects were left out, because FluxMotion cannot show them yet.');}catch(e){onError(e.message);}};
  const keepLooks=next=>{try{writeLooks(next);setLooks(next);return true;}catch(e){onError(e.message);return false;}};
  const support=effects.length||adding?effectsSupport():{supported:true};
  const saveLook=()=>{const name=lookName.trim();if(!name)return;if(keepLooks([lookFromStack(name,fx),...looks.filter(l=>l.name!==name)]))setLookName(null);};
  const openLooks=async file=>{if(!file)return;try{if(file.size>60*1024*1024)throw Error('This file is too large to be a look.');const found=readLookFile(await file.text(),file.name),names=new Set(found.looks.map(l=>l.name));
    if(!keepLooks([...found.looks,...looks.filter(l=>!names.has(l.name))]))return;if(found.looks.length===1)applyLook(found.looks[0]);
    if(found.masked||found.looks.length>1)onError([found.looks.length>1?`${found.looks.length} looks added. Choose one from the list.`:'',found.masked?'Painted areas stay in FluxFoto, so these effects cover the whole layer.':''].filter(Boolean).join(' '));}catch(e){onError(e.message);}};
  const loadCube=async(id,file)=>{if(!file)return;try{const lut=parseCube(await file.text(),file.name.replace(/\.cube$/i,''));swap(id,e=>({...e,settings:{...e.settings,lut}}));}catch(e){onError(e.message);}};
  const keysFor=entry=>key=>{const list=entry.keyframes[key]??[],here=outside?null:keyframeAt(entry,key,at,fps);return {animated:list.length>0,count:list.length,here,outside,previous:stepKeyframe(entry,key,at,fps,-1),next:stepKeyframe(entry,key,at,fps,1),
    toggle:()=>swap(entry.id,e=>here?removeKeyframe(e,key,at,fps):setKeyframe(e,key,at,fps)),ease:ease=>swap(entry.id,e=>setKeyframe(e,key,at,fps,{ease})),go:k=>onSeek(clamp(clip.start+k.time-(clip.fxOffset??0),clip.start,clip.start+clip.duration-1/fps))};};
  const visible=effects.some(e=>e.enabled),original=on=>onDraft(on?null:undefined);
  return <section className="inspector-section fx layer-look" aria-label="Look">
    <header><h3>Look</h3>{effects.length>0&&<div className="fx-tools"><button type="button" className="fx-hold" disabled={!visible} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);original(true);}} onPointerUp={()=>original(false)} onPointerCancel={()=>original(false)} onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)original(true);}}} onKeyUp={()=>original(false)} onBlur={()=>original(false)} title="Hold to see the layer without its look">Original</button></div>}</header>
    {!support.supported&&<p className="fx-problem" role="status">{support.reason} Your looks are kept in the project, but layers are shown without them and cannot be exported here. Update your browser, or open the project on another computer.</p>}
    {support.supported&&problem&&<p className="fx-problem" role="status">{problem}</p>}
    {!effects.length&&<p className="fx-empty">Light, color, lens and film effects, shared with FluxFoto and FluxVideo. The layer itself never changes.</p>}
    <ol className="fx-stack">{effects.map((e,i)=>{const def=definition(e.effect,e.version),expanded=open===e.id,name=def.label,keys=keysFor(e),settings={...e.settings,...Object.fromEntries(Object.keys(e.keyframes).filter(k=>k!=='opacity').map(k=>[k,valueAt(e,k,at)]))},animated=Object.keys(e.keyframes).length>0;
      return <li key={e.id} className={`${e.enabled?'':'off'} ${over===i?'over':''}`} onDragOver={ev=>{if(dragged.current!==null){ev.preventDefault();setOver(i);}}} onDragLeave={()=>setOver(null)} onDrop={ev=>{ev.preventDefault();ev.stopPropagation();setOver(null);if(dragged.current!==null)shift(dragged.current,i);dragged.current=null;}}>
        <div className="fx-row"><span className="fx-grip" aria-hidden="true" draggable={!disabled} onDragStart={ev=>{dragged.current=i;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',name);}} onDragEnd={()=>{dragged.current=null;setOver(null);}}><GripVertical size={14}/></span>
          <button type="button" className="fx-name" aria-expanded={expanded} onClick={()=>setOpen(expanded?null:e.id)}><strong>{name}{animated&&<Diamond size={9} fill="currentColor" aria-label="Animated"/>}</strong><span>{def.say(roundAll(def,settings))}</span></button>
          <button type="button" className="fx-eye" aria-label={`${e.enabled?'Turn off':'Turn on'} ${name}`} disabled={disabled} onClick={()=>swap(e.id,x=>({...x,enabled:!x.enabled}))}>{e.enabled?<Eye size={16}/>:<EyeOff size={16}/>}</button></div>
        {expanded&&<div className="fx-body">
          {def.special==='curves'&&<Curves curves={e.settings.curves} disabled={disabled} onEdit={curves=>edit(e.id,x=>({...x,settings:{...x.settings,curves}}))} onSettle={settle}/>}
          {def.special==='wheels'&&<Wheels settings={settings} def={def} disabled={disabled} onEdit={values=>editNumbers(e.id,values)} onSettle={settle} keysFor={keys}/>}
          {def.special==='lut'&&<label className="fx-file">{e.settings.lut?`${e.settings.lut.name}, ${e.settings.lut.size} points per side`:'No table yet'}<input type="file" accept=".cube" aria-label="Choose a .cube file" disabled={disabled} onChange={ev=>{loadCube(e.id,ev.target.files[0]);ev.target.value='';}}/></label>}
          {def.special!=='wheels'&&Object.entries(def.numbers).map(([k,spec])=><Dial key={k} name={name} spec={spec} value={settings[k]} disabled={disabled} onEdit={v=>editNumbers(e.id,{[k]:v})} onSettle={settle} keys={keys(k)}/>)}
          <div className="fx-mix"><Dial name={name} spec={{label:'Strength',min:0,max:100,neutral:100,step:1}} value={valueAt(e,'opacity',at)*100} disabled={disabled} onEdit={v=>editNumbers(e.id,{opacity:v/100})} onSettle={settle} keys={keys('opacity')}/>
            <label className="fx-blend"><span>Blend</span><select aria-label={`${name} blend`} disabled={disabled} value={e.blend} onChange={ev=>{const blend=ev.target.value;swap(e.id,x=>({...x,blend}));}}>{FX_BLENDS.map(b=><option key={b} value={b}>{blendName(b)}</option>)}</select></label></div>
          {e.note&&<p className="fx-note">{e.note}</p>}
          <footer><span>{AUTHOR[e.author]}</span><div><button type="button" aria-label={`Move ${name} earlier`} disabled={disabled||!i} onClick={()=>shift(i,i-1)}><ChevronUp size={16}/></button><button type="button" aria-label={`Move ${name} later`} disabled={disabled||i===effects.length-1} onClick={()=>shift(i,i+1)}><ChevronDown size={16}/></button><button type="button" aria-label={`Remove ${name}`} disabled={disabled} onClick={()=>change(effects.filter(x=>x.id!==e.id))}><Trash2 size={15}/></button></div></footer>
        </div>}
        {!expanded&&e.author!=='you'&&<small className="fx-author">{AUTHOR[e.author]}</small>}
      </li>;})}</ol>
    {effects.length>1&&<p className="fx-order">Applied from top to bottom, before the basic effects.</p>}
    <button ref={addButton} type="button" className="fx-add" disabled={disabled} aria-expanded={adding} onClick={()=>setAdding(!adding)}>{adding?<X size={15}/>:<Plus size={15}/>}{adding?'Close':'Add effect'}</button>
    {adding&&<div className="fx-menu" ref={menu} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setAdding(false);addButton.current?.focus();}}}>{EFFECT_GROUPS.map(g=><div key={g} role="group" aria-label={g}><span>{g}</span>{EFFECT_NAMES.filter(n=>definition(n).group===g&&!needsDepth(n)).map(n=><button type="button" key={n} onClick={()=>add(n)}>{definition(n).label}</button>)}</div>)}</div>}
    <details className="fx-looks" open={effects.length?undefined:true}><summary>Looks</summary><p>A look replaces the stack. Undo brings yours back.</p>
      <div className="fx-look-list">{looks.map(l=><span key={'mine-'+l.name} className="fx-mine"><button type="button" disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button><button type="button" aria-label={`Forget look ${l.name}`} onClick={()=>keepLooks(looks.filter(x=>x!==l))}><X size={13}/></button></span>)}{STARTER_LOOKS.map(l=><button type="button" key={l.name} disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button>)}</div>
      <div className="fx-look-files"><button type="button" disabled={disabled} onClick={()=>lookFile.current.click()} title="Open a look file, or take the looks from a FluxFoto project"><FolderOpen size={14}/>Open a look or FluxFoto project</button><input ref={lookFile} hidden type="file" accept=".fluxlook,.fluxoto,.json" aria-label="Open look file" onChange={e=>{openLooks(e.target.files[0]);e.target.value='';}}/>
      {effects.length>0&&(lookName===null?<button type="button" onClick={()=>setLookName('')}><Bookmark size={14}/>Save this stack as a look</button>:<form className="fx-save-form" onSubmit={e=>{e.preventDefault();saveLook();}}><input autoFocus aria-label="Look name" maxLength={60} placeholder="Name your look" value={lookName} onChange={e=>setLookName(e.target.value)}/><button type="submit" disabled={!lookName.trim()}>Save</button></form>)}
      {effects.length>0&&<button type="button" onClick={()=>onSaveFile(encodeLook(lookFromStack(layer.name||'Look',fx)),layer.name)}><Download size={14}/>Download as a look file</button>}</div></details>
  </section>;
}
// Animated values fall between steps; a summary with nine decimals helps nobody.
const roundAll=(def,settings)=>({...settings,...Object.fromEntries(Object.entries(def.numbers).map(([k,s])=>[k,s.step<1?Math.round(settings[k]*100)/100:Math.round(settings[k])]))});
