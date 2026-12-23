import React,{useEffect,useRef,useState} from 'react';
import {Eye,EyeOff,ChevronUp,ChevronDown,ChevronLeft,ChevronRight,Diamond,Trash2,Plus,GripVertical,Bookmark,Download,FolderOpen,X} from 'lucide-react';
import {EASINGS,EFFECT_GROUPS,EFFECT_NAMES,FX_BLENDS,definition,newEffect} from '../../FluxFX/format.mjs';
import {CURVE_NAMES,curveAt} from '../../FluxFX/curves.mjs';
import {parseCube} from '../../FluxFX/lut.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {lookFromStack,readLooks,stackFromLook,writeLooks} from '../../Fluxoto/src/looks.mjs';
import {effectTime,editSetting,keyframeAt,setKeyframe,removeKeyframe,stepKeyframe,valueAt,encodeLook,readLookFile,needsDepth,canHaveDepth} from './effects.mjs';
import {AreaControls} from './ClipArea.jsx';
import {DepthTools} from './ClipDepth.jsx';
import '../../Fluxoto/src/effects.css';
import './effects.css';

const AUTHOR={you:'You',ai:'AI suggested','ai-pixels':'AI pixels'};
const EASE={linear:'Steady',smooth:'Smooth',hold:'Hold, then jump'};
const blendName=b=>b[0].toUpperCase()+b.slice(1).replace('-',' ');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

/** One number, with its keyframes. `keys` is null where nothing can be animated. */
export function Dial({name,spec,value,disabled:locked,onEdit,onSettle,keys}){
  const disabled=locked||!!(keys?.animated&&keys.outside);
  const [text,setText]=useState(null),digits=spec.step<.1?2:spec.step<1?1:0,shown=text??String(Number(value.toFixed(digits))),what=`${name} ${spec.label.toLowerCase()}`;
  // Between two keyframes a slider cannot sit on its steps, so an animated one moves freely.
  return <div className={`fx-dial ${keys?'with-keys':''}`}><label><span>{spec.label}</span><input type="range" aria-label={what} disabled={disabled} min={spec.min} max={spec.max} step={keys?.animated?'any':spec.step} value={value} onChange={e=>onEdit(keys?.animated?clamp(Math.round(e.target.valueAsNumber/spec.step)*spec.step,spec.min,spec.max):e.target.valueAsNumber)} onPointerUp={onSettle} onKeyUp={onSettle} onBlur={onSettle} onDoubleClick={()=>{onEdit(spec.neutral);onSettle();}}/></label>
    <input type="number" aria-label={`${what} number`} disabled={disabled} min={spec.min} max={spec.max} step={spec.step} value={shown} onChange={e=>{setText(e.target.value);const v=e.target.valueAsNumber;if(Number.isFinite(v))onEdit(clamp(v,spec.min,spec.max));}} onBlur={()=>{setText(null);onSettle();}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
    {keys&&<button type="button" className="fx-key" aria-pressed={!!keys.here} aria-label={`${keys.here?'Remove':'Add'} keyframe for ${what}`} title={keys.outside?'Move the playhead onto this clip to add a keyframe':keys.here?'Remove this keyframe':keys.animated?'Add a keyframe here':'Animate: add a keyframe here'} disabled={disabled||keys.outside} onClick={keys.toggle}><Diamond size={13} fill={keys.here?'currentColor':'none'}/></button>}
    {keys?.animated&&<div className="fx-keys"><button type="button" aria-label={`Previous keyframe for ${what}`} disabled={!keys.previous} onClick={()=>keys.go(keys.previous)}><ChevronLeft size={14}/></button><button type="button" aria-label={`Next keyframe for ${what}`} disabled={!keys.next} onClick={()=>keys.go(keys.next)}><ChevronRight size={14}/></button>
      {keys.here?<select aria-label={`Movement after this keyframe for ${what}`} disabled={disabled} value={keys.here.ease} onChange={e=>keys.ease(e.target.value)}>{EASINGS.map(k=><option key={k} value={k}>{EASE[k]}</option>)}</select>:<span>{keys.outside?'Move the playhead onto this clip to change it.':`${keys.count} keyframe${keys.count===1?'':'s'}. Changing the value adds one here.`}</span>}</div>}</div>;
}

export function Curves({curves,disabled,onEdit,onSettle}){
  const [channel,setChannel]=useState('rgb'),[picked,setPicked]=useState(null),svg=useRef(),drag=useRef(null),points=curves[channel];
  const at=e=>{const r=svg.current.getBoundingClientRect();return[clamp((e.clientX-r.left)/r.width,0,1),clamp(1-(e.clientY-r.top)/r.height,0,1)];};
  const change=next=>onEdit({...curves,[channel]:next});
  const place=(i,[x,y])=>{const last=points.length-1,left=i?points[i-1][0]+.01:0,right=i<last?points[i+1][0]-.01:1;change(points.map((p,k)=>k===i?[i===0?0:i===last?1:clamp(x,left,right),y]:p));};
  const removePoint=i=>{if(i>0&&i<points.length-1){change(points.filter((_,k)=>k!==i));setPicked(null);onSettle();}};
  const line=curveAt(points,Array.from({length:65},(_,i)=>i/64)).map((y,i)=>`${i/64*100},${100-y*100}`).join(' ');
  const down=e=>{if(disabled)return;const p=at(e);let i=points.findIndex(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<.06);
    if(i<0){if(points.length>=16)return;i=points.findIndex(q=>q[0]>p[0]);if(i<1||p[0]-points[i-1][0]<.01||points[i][0]-p[0]<.01)return;change([...points.slice(0,i),p,...points.slice(i)]);}
    drag.current=i;setPicked(i);svg.current.setPointerCapture(e.pointerId);};
  return <div className="fx-curves"><div className="fx-segments" role="group" aria-label="Curve">{CURVE_NAMES.map(k=><button key={k} type="button" aria-pressed={channel===k} onClick={()=>{setChannel(k);setPicked(null);}}>{k==='rgb'?'All':k[0].toUpperCase()+k.slice(1)}</button>)}</div>
    <svg ref={svg} className={channel} viewBox="0 0 100 100" role="group" aria-label="Tone curve. Click to add a point, drag to shape it." onPointerDown={down} onPointerMove={e=>{if(drag.current!==null)place(drag.current,at(e));}} onPointerUp={()=>{if(drag.current!==null){drag.current=null;onSettle();}}} onPointerCancel={()=>{drag.current=null;onSettle();}}>
      <path d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100"/><line x1="0" y1="100" x2="100" y2="0"/><polyline points={line}/>
      {points.map(([x,y],i)=><circle key={i} className={picked===i?'picked':''} cx={x*100} cy={100-y*100} r="3" tabIndex={disabled?-1:0} role="button" aria-label={`Point ${i+1}: input ${Math.round(x*100)}, output ${Math.round(y*100)}. Arrow keys move it.`} onFocus={()=>setPicked(i)} onDoubleClick={()=>removePoint(i)} onKeyDown={e=>{const move={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,.01],ArrowDown:[0,-.01]}[e.key];if(move){e.preventDefault();e.stopPropagation();place(i,[x+move[0],clamp(y+move[1],0,1)]);}if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();removePoint(i);}}} onKeyUp={onSettle}/>)}
    </svg><p>Click to add a point. Double-click or press Delete to remove it.</p></div>;
}

export function Wheels({settings,def,disabled,onEdit,onSettle,keysFor}){
  return <div className="fx-wheels">{['shadows','midtones','highlights'].map(k=>{
    const hue=settings[k+'Hue'],amount=settings[k+'Amount'],a=hue*Math.PI/180,label=k[0].toUpperCase()+k.slice(1);
    const move=e=>{const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1;onEdit({[k+'Hue']:Math.round((Math.atan2(y,x)*180/Math.PI+360)%360),[k+'Amount']:Math.round(Math.min(1,Math.hypot(x,y))*100)});};
    return <div key={k}><div className="fx-wheel" aria-hidden="true" onPointerDown={e=>{if(disabled)return;e.currentTarget.setPointerCapture(e.pointerId);move(e);}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e);}} onPointerUp={onSettle} onPointerCancel={onSettle}><i style={{left:`${50+Math.cos(a)*amount/2}%`,top:`${50+Math.sin(a)*amount/2}%`}}/></div><span>{label}</span></div>;})}
    <details><summary>Exact values and keyframes</summary>{Object.entries(def.numbers).map(([key,spec])=><Dial key={key} name={def.label} spec={spec} value={settings[key]} disabled={disabled} onEdit={v=>onEdit({[key]:v})} onSettle={onSettle} keys={keysFor(key)}/>)}</details></div>;
}

/** The effect stack of one timeline clip. `time` is the playhead in sequence seconds. */
export function ClipEffects({clip,project,monitor,bar,time,fps,disabled,support,problem,onDraft,onCommit,onFrames,onDepth,onSeek,onEditStart,onSaveFile,onError}){
  const [draft,setDraft]=useState(null),[open,setOpen]=useState(null),[adding,setAdding]=useState(false),[looks,setLooks]=useState(readLooks),[lookName,setLookName]=useState(null),[over,setOver]=useState(null);
  const pending=useRef(null),dragged=useRef(null),menu=useRef(),addButton=useRef(),lookFile=useRef(),stored=clip.fx??null,fx=draft??stored,effects=fx?.effects??[];
  const outside=time<clip.start-1e-6||time>=clip.start+clip.duration-1e-6,at=effectTime(clip,Math.min(Math.max(time,clip.start),clip.start+clip.duration-1/fps));
  // A finished edit, an undo or another clip ends the draft.
  useEffect(()=>{pending.current=null;setDraft(null);onDraft(undefined);},[clip.fx,clip.id]);
  useEffect(()=>()=>onDraft(undefined),[]);
  useEffect(()=>{if(adding)menu.current?.querySelector('button')?.focus();},[adding]);
  const depthful=canHaveDepth(clip),measured=depthful&&!!project.depths?.some(d=>d.assetId===clip.assetId),offers=name=>depthful||!needsDepth(name);
  const wrap=list=>list.length?{version:1,effects:list}:null;
  const edit=(id,change)=>{if(!pending.current)onEditStart();const list=(pending.current??fx).effects.map(e=>e.id===id?change(e):e);pending.current=wrap(list);setDraft(pending.current);onDraft(pending.current);};
  const editNumbers=(id,values)=>edit(id,e=>Object.entries(values).reduce((entry,[key,value])=>editSetting(entry,key,value,at,fps),e));
  const settle=()=>{if(!pending.current)return;const next=pending.current;pending.current=null;setDraft(null);onDraft(undefined);onCommit(next);};
  const change=(list,fresh)=>{pending.current=null;setDraft(null);onDraft(undefined);onCommit(wrap(list),fresh);};
  const swap=(id,update)=>change(effects.map(e=>e.id===id?update(e):e));
  const add=name=>{const entry=newEffect(name);change([...effects,entry]);setOpen(entry.id);setAdding(false);addButton.current?.focus();};
  const shift=(from,to)=>{if(to<0||to>=effects.length||from===to)return;const list=[...effects],[entry]=list.splice(from,1);list.splice(to,0,entry);change(list);};
  const applyLook=look=>{try{const next=stackFromLook(look).effects,usable=next.filter(e=>offers(e.effect));if(!usable.length)throw Error('This look only has depth effects. They need footage or a photo.');setOpen(null);change(usable,true);if(usable.length<next.length)onError('Depth effects were left out, because they need footage or a photo.');}catch(e){onError(e.message);}};
  const keepLooks=next=>{try{writeLooks(next);setLooks(next);return true;}catch(e){onError(e.message);return false;}};
  // Areas stay with their clip.
  const plainLook=name=>lookFromStack(name,{effects:effects.map(({area,...e})=>e)});
  const saveLook=()=>{const name=lookName.trim();if(!name)return;if(keepLooks([plainLook(name),...looks.filter(l=>l.name!==name)]))setLookName(null);};
  const openLooks=async file=>{if(!file)return;try{if(file.size>60*1024*1024)throw Error('This file is too large to be a look.');const found=readLookFile(await file.text(),file.name),names=new Set(found.looks.map(l=>l.name));
    if(!keepLooks([...found.looks,...looks.filter(l=>!names.has(l.name))]))return;if(found.looks.length===1)applyLook(found.looks[0]);
    if(found.masked||found.looks.length>1)onError([found.looks.length>1?`${found.looks.length} looks added. Choose one from the list.`:'',found.masked?'Painted areas stay in FluxFoto, so these effects cover the whole picture.':''].filter(Boolean).join(' '));}catch(e){onError(e.message);}};
  const loadCube=async(id,file)=>{if(!file)return;try{const lut=parseCube(await file.text(),file.name.replace(/\.cube$/i,''));swap(id,e=>({...e,settings:{...e.settings,lut}}));}catch(e){onError(e.message);}};
  const keysFor=entry=>key=>{const list=entry.keyframes[key]??[],here=outside?null:keyframeAt(entry,key,at,fps);return {animated:list.length>0,count:list.length,here,outside,previous:stepKeyframe(entry,key,at,fps,-1),next:stepKeyframe(entry,key,at,fps,1),
    toggle:()=>swap(entry.id,e=>here?removeKeyframe(e,key,at,fps):setKeyframe(e,key,at,fps)),ease:ease=>swap(entry.id,e=>setKeyframe(e,key,at,fps,{ease})),go:k=>onSeek(clamp(clip.start+k.time-(clip.fxOffset??0),clip.start,clip.start+clip.duration-1/fps))};};
  // The numbers of an area are animated the same way as the settings of an effect.
  const areaKeys=entry=>key=>{const area=entry.area,list=area.keyframes[key]??[],here=outside?null:keyframeAt(area,key,at,fps),put=update=>swap(entry.id,e=>({...e,area:update(e.area)}));return {animated:list.length>0,count:list.length,here,outside,previous:stepKeyframe(area,key,at,fps,-1),next:stepKeyframe(area,key,at,fps,1),
    toggle:()=>put(a=>here?removeKeyframe(a,key,at,fps):setKeyframe(a,key,at,fps)),ease:ease=>put(a=>setKeyframe(a,key,at,fps,{ease})),go:k=>onSeek(clamp(clip.start+k.time-(clip.fxOffset??0),clip.start,clip.start+clip.duration-1/fps))};};
  const setArea=(id,area,outline)=>{pending.current=null;setDraft(null);onDraft(undefined);onCommit(wrap(effects.map(e=>{if(e.id!==id)return e;const {area:old,...rest}=e;return area?{...rest,area}:rest;})),false,outline);};
  const visible=effects.some(e=>e.enabled),original=on=>onDraft(on?null:undefined);
  return <section className="fx clip-fx" aria-label="Effects">
    <header><h3>Effects</h3>{effects.length>0&&<div className="fx-tools"><button type="button" className="fx-hold" disabled={!visible} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);original(true);}} onPointerUp={()=>original(false)} onPointerCancel={()=>original(false)} onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)original(true);}}} onKeyUp={()=>original(false)} onBlur={()=>original(false)} title="Hold to see the clip without effects">Original</button></div>}</header>
    {!support.supported&&<p className="fx-problem" role="status">{support.reason} Your effects are kept in the project, but clips are shown without them and cannot be exported here. Update your browser, or open the project on another computer.</p>}
    {support.supported&&problem&&<p className="fx-problem" role="status">{problem}</p>}
    {!effects.length&&<p className="fx-empty">{clip.type==='adjustment'?'Changes everything on the tracks below, for as long as this clip lasts.':'Build a look one step at a time. The footage never changes.'}</p>}
    <ol className="fx-stack">{effects.map((e,i)=>{const def=definition(e.effect,e.version),expanded=open===e.id,name=def.label,keys=keysFor(e),settings={...e.settings,...Object.fromEntries(Object.keys(e.keyframes).filter(k=>k!=='opacity').map(k=>[k,valueAt(e,k,at)]))},animated=Object.keys(e.keyframes).length>0||Object.keys(e.area?.keyframes??{}).length>0;
      return <li key={e.id} className={`${e.enabled?'':'off'} ${over===i?'over':''}`} onDragOver={ev=>{if(dragged.current!==null){ev.preventDefault();setOver(i);}}} onDragLeave={()=>setOver(null)} onDrop={ev=>{ev.preventDefault();ev.stopPropagation();setOver(null);if(dragged.current!==null)shift(dragged.current,i);dragged.current=null;}}>
        <div className="fx-row"><span className="fx-grip" aria-hidden="true" draggable={!disabled} onDragStart={ev=>{dragged.current=i;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',name);}} onDragEnd={()=>{dragged.current=null;setOver(null);}}><GripVertical size={14}/></span>
          <button type="button" className="fx-name" aria-expanded={expanded} onClick={()=>setOpen(expanded?null:e.id)}><strong>{name}{animated&&<Diamond size={9} fill="currentColor" aria-label="Animated"/>}</strong><span>{needsDepth(e.effect)&&!measured?'Needs the depth of the footage':def.say(roundAll(def,settings))}</span></button>
          <button type="button" className="fx-eye" aria-label={`${e.enabled?'Turn off':'Turn on'} ${name}`} disabled={disabled} onClick={()=>swap(e.id,x=>({...x,enabled:!x.enabled}))}>{e.enabled?<Eye size={16}/>:<EyeOff size={16}/>}</button></div>
        {expanded&&<div className="fx-body">
          {def.group==='Depth'&&depthful&&<DepthTools {...{clip,project,monitor,time,fps,disabled,outside,onDepth,onError}} onFocus={e.effect==='depth-blur'?focus=>{editNumbers(e.id,{focus});settle();}:null}/>}
          {def.special==='curves'&&<Curves curves={e.settings.curves} disabled={disabled} onEdit={curves=>edit(e.id,x=>({...x,settings:{...x.settings,curves}}))} onSettle={settle}/>}
          {def.special==='wheels'&&<Wheels settings={settings} def={def} disabled={disabled} onEdit={values=>editNumbers(e.id,values)} onSettle={settle} keysFor={keys}/>}
          {def.special==='lut'&&<label className="fx-file">{e.settings.lut?`${e.settings.lut.name}, ${e.settings.lut.size} points per side`:'No table yet'}<input type="file" accept=".cube" aria-label="Choose a .cube file" disabled={disabled} onChange={ev=>{loadCube(e.id,ev.target.files[0]);ev.target.value='';}}/></label>}
          {def.special!=='wheels'&&Object.entries(def.numbers).map(([k,spec])=><Dial key={k} name={name} spec={spec} value={settings[k]} disabled={disabled} onEdit={v=>editNumbers(e.id,{[k]:v})} onSettle={settle} keys={keys(k)}/>)}
          <div className="fx-mix"><Dial name={name} spec={{label:'Strength',min:0,max:100,neutral:100,step:1}} value={valueAt(e,'opacity',at)*100} disabled={disabled} onEdit={v=>editNumbers(e.id,{opacity:v/100})} onSettle={settle} keys={keys('opacity')}/>
            <label className="fx-blend"><span>Blend</span><select aria-label={`${name} blend`} disabled={disabled} value={e.blend} onChange={ev=>{const blend=ev.target.value;swap(e.id,x=>({...x,blend}));}}>{FX_BLENDS.map(b=><option key={b} value={b}>{blendName(b)}</option>)}</select></label></div>
          <AreaControls key={e.id} name={name} entry={e} clip={clip} project={project} monitor={monitor} bar={bar} at={at} time={time} fps={fps} disabled={disabled} outside={outside} Dial={Dial} keysFor={areaKeys(e)} onEdit={change=>edit(e.id,change)} onSettle={settle} onArea={(area,outline)=>setArea(e.id,area,outline)} onFrames={onFrames} onSeek={onSeek} onError={onError}/>
          {e.note&&<p className="fx-note">{e.note}</p>}
          <footer><span>{AUTHOR[e.author]}</span><div><button type="button" aria-label={`Move ${name} earlier`} disabled={disabled||!i} onClick={()=>shift(i,i-1)}><ChevronUp size={16}/></button><button type="button" aria-label={`Move ${name} later`} disabled={disabled||i===effects.length-1} onClick={()=>shift(i,i+1)}><ChevronDown size={16}/></button><button type="button" aria-label={`Remove ${name}`} disabled={disabled} onClick={()=>change(effects.filter(x=>x.id!==e.id))}><Trash2 size={15}/></button></div></footer>
        </div>}
        {!expanded&&e.author!=='you'&&<small className="fx-author">{AUTHOR[e.author]}</small>}
      </li>;})}</ol>
    {effects.length>1&&<p className="fx-order">Applied from top to bottom.</p>}
    <button ref={addButton} type="button" className="fx-add" disabled={disabled} aria-expanded={adding} onClick={()=>setAdding(!adding)}>{adding?<X size={15}/>:<Plus size={15}/>}{adding?'Close':'Add effect'}</button>
    {adding&&<div className="fx-menu" ref={menu} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setAdding(false);addButton.current?.focus();}}}>{EFFECT_GROUPS.map(g=><div key={g} role="group" aria-label={g}><span>{g}</span>{EFFECT_NAMES.filter(n=>definition(n).group===g&&offers(n)).map(n=><button type="button" key={n} onClick={()=>add(n)}>{definition(n).label}</button>)}</div>)}</div>}
    <details className="fx-looks" open={effects.length?undefined:true}><summary>Looks</summary><p>A look replaces the stack. Undo brings yours back.</p>
      <div className="fx-look-list">{looks.map(l=><span key={'mine-'+l.name} className="fx-mine"><button type="button" disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button><button type="button" aria-label={`Forget look ${l.name}`} onClick={()=>keepLooks(looks.filter(x=>x!==l))}><X size={13}/></button></span>)}{STARTER_LOOKS.map(l=><button type="button" key={l.name} disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button>)}</div>
      <div className="fx-look-files"><button type="button" disabled={disabled} onClick={()=>lookFile.current.click()} title="Open a look file, or take the looks from a FluxFoto project"><FolderOpen size={14}/>Open a look or FluxFoto project</button><input ref={lookFile} hidden type="file" accept=".fluxlook,.fluxoto,.json" aria-label="Open look file" onChange={e=>{openLooks(e.target.files[0]);e.target.value='';}}/>
      {effects.length>0&&(lookName===null?<button type="button" onClick={()=>setLookName('')}><Bookmark size={14}/>Save this stack as a look</button>:<form className="fx-save-form" onSubmit={e=>{e.preventDefault();saveLook();}}><input autoFocus aria-label="Look name" maxLength={60} placeholder="Name your look" value={lookName} onChange={e=>setLookName(e.target.value)}/><button type="submit" disabled={!lookName.trim()}>Save</button></form>)}
      {effects.length>0&&<button type="button" onClick={()=>onSaveFile(encodeLook(plainLook(clip.name||'Look')),clip.name)}><Download size={14}/>Download as a look file</button>}</div></details>
  </section>;
}
// Animated values fall between steps; a summary with nine decimals helps nobody.
const roundAll=(def,settings)=>({...settings,...Object.fromEntries(Object.entries(def.numbers).map(([k,s])=>[k,s.step<1?Math.round(settings[k]*100)/100:Math.round(settings[k])]))});
