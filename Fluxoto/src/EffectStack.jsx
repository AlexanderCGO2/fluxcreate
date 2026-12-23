import React,{useEffect,useRef,useState} from 'react';
import {Eye,EyeOff,ChevronUp,ChevronDown,Trash2,Plus,Brush,SplitSquareHorizontal,GripVertical,Bookmark,X,Crosshair} from 'lucide-react';
import {EFFECT_GROUPS,EFFECT_NAMES,FX_BLENDS,definition,describeEffect,newEffect} from '../../FluxFX/format.mjs';
import {CURVE_NAMES,curveAt} from '../../FluxFX/curves.mjs';
import {parseCube} from '../../FluxFX/lut.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {lookFromStack,readLooks,stackFromLook,writeLooks} from './looks.mjs';
import './effects.css';

const AUTHOR={you:'You',ai:'AI suggested','ai-pixels':'AI pixels'};
const blendName=b=>b[0].toUpperCase()+b.slice(1).replace('-',' ');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

function Dial({name,spec,value,disabled,onEdit,onSettle}){
  const [text,setText]=useState(null),digits=spec.step<.1?2:spec.step<1?1:0,shown=text??String(Number(value.toFixed(digits)));
  return <div className="fx-dial"><label><span>{spec.label}</span><input type="range" aria-label={`${name} ${spec.label.toLowerCase()}`} disabled={disabled} min={spec.min} max={spec.max} step={spec.step} value={value} onChange={e=>onEdit(e.target.valueAsNumber)} onPointerUp={onSettle} onKeyUp={onSettle} onBlur={onSettle} onDoubleClick={()=>{onEdit(spec.neutral);onSettle();}}/></label>
    <input type="number" aria-label={`${name} ${spec.label.toLowerCase()} number`} disabled={disabled} min={spec.min} max={spec.max} step={spec.step} value={shown} onChange={e=>{setText(e.target.value);const v=e.target.valueAsNumber;if(Number.isFinite(v))onEdit(clamp(v,spec.min,spec.max));}} onBlur={()=>{setText(null);onSettle();}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></div>;
}

function Curves({curves,disabled,onEdit,onSettle}){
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

function Wheels({settings,def,disabled,onEdit,onSettle}){
  return <div className="fx-wheels">{['shadows','midtones','highlights'].map(k=>{
    const hue=settings[k+'Hue'],amount=settings[k+'Amount'],a=hue*Math.PI/180,label=k[0].toUpperCase()+k.slice(1);
    const move=e=>{const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1;onEdit({[k+'Hue']:Math.round((Math.atan2(y,x)*180/Math.PI+360)%360),[k+'Amount']:Math.round(Math.min(1,Math.hypot(x,y))*100)});};
    return <div key={k}><div className="fx-wheel" aria-hidden="true" onPointerDown={e=>{if(disabled)return;e.currentTarget.setPointerCapture(e.pointerId);move(e);}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e);}} onPointerUp={onSettle} onPointerCancel={onSettle}><i style={{left:`${50+Math.cos(a)*amount/2}%`,top:`${50+Math.sin(a)*amount/2}%`}}/></div><span>{label}</span></div>;})}
    <details><summary>Exact values</summary>{Object.entries(def.numbers).map(([key,spec])=><Dial key={key} name={def.label} spec={spec} value={settings[key]} disabled={disabled} onEdit={v=>onEdit({[key]:v})} onSettle={onSettle}/>)}</details></div>;
}

export function EffectStack({layer,live,open,onOpen:setOpen,picking,onPick,disabled,support,problem,maskTarget,hasSelection,compare,onCompare,onOriginal,onDraft,onCommit,onMask,onError}){
  const [draft,setDraft]=useState(null),[adding,setAdding]=useState(false),[looks,setLooks]=useState(readLooks),[lookName,setLookName]=useState(null),[over,setOver]=useState(null);
  const pending=useRef(null),dragged=useRef(null),menu=useRef(),addButton=useRef(),fx=draft??live??layer.fx??null,effects=fx?.effects??[];
  useEffect(()=>{pending.current=null;setDraft(null);},[layer.fx]);
  useEffect(()=>{if(adding)menu.current?.querySelector('button')?.focus();},[adding]);
  // The depth map belongs to the photo, so it stays whatever happens to the effects.
  const depth=layer.fx?.depth,wrap=list=>list.length||depth?{version:1,effects:list,...(depth?{depth}:{})}:null;
  const edit=(id,values)=>{const list=(pending.current??fx).effects.map(e=>e.id===id?{...e,...values,settings:{...e.settings,...values.settings}}:e);pending.current=wrap(list);setDraft(pending.current);onDraft(pending.current);};
  const settle=()=>{if(!pending.current)return;const next=pending.current;pending.current=null;setDraft(null);onCommit(next);};
  const change=list=>{pending.current=null;setDraft(null);onCommit(wrap(list));};
  const add=name=>{const entry=newEffect(name);change([...effects,entry]);setOpen(entry.id);setAdding(false);addButton.current?.focus();};
  const shift=(from,to)=>{if(to<0||to>=effects.length||from===to)return;const list=[...effects],[entry]=list.splice(from,1);list.splice(to,0,entry);change(list);};
  const applyLook=look=>{try{const next=stackFromLook(look);setOpen(null);onCommit(wrap(next.effects));}catch(e){onError(e.message);}};
  const keepLooks=next=>{try{writeLooks(next);setLooks(next);return true;}catch(e){onError(e.message);return false;}};
  const saveLook=()=>{const name=lookName.trim();if(!name)return;if(keepLooks([lookFromStack(name,fx),...looks.filter(l=>l.name!==name)]))setLookName(null);};
  const loadCube=async(id,file)=>{if(!file)return;try{edit(id,{settings:{lut:parseCube(await file.text(),file.name.replace(/\.cube$/i,''))}});settle();}catch(e){onError(e.message);}};
  const visible=effects.some(e=>e.enabled);
  return <section className="fx" aria-label="Effects">
    <header><h3>Effects</h3>{effects.length>0&&<div className="fx-tools">
      <button type="button" className="fx-hold" disabled={!visible} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);onOriginal(true);}} onPointerUp={()=>onOriginal(false)} onPointerCancel={()=>onOriginal(false)} onKeyDown={e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat)onOriginal(true);}} onKeyUp={()=>onOriginal(false)} onBlur={()=>onOriginal(false)} title="Hold to see the original (\ key)">Original</button>
      <button type="button" aria-label="Split before and after" title="Split before and after" aria-pressed={compare} disabled={!visible} onClick={()=>onCompare(!compare)}><SplitSquareHorizontal size={16}/></button></div>}</header>
    {!support.supported&&<p className="fx-problem" role="status">{support.reason} Your effects are kept in the project, but this picture is shown without them. Update your browser, or open the project on another computer.</p>}
    {support.supported&&problem&&<p className="fx-problem" role="status">{problem}</p>}
    {!effects.length&&<p className="fx-empty">Build a look one step at a time. The original picture never changes.</p>}
    <ol className="fx-stack">{effects.map((e,i)=>{const def=definition(e.effect,e.version),expanded=open===e.id,name=def.label,setNumber=(k,v)=>edit(e.id,{settings:{[k]:v}});
      return <li key={e.id} className={`${e.enabled?'':'off'} ${over===i?'over':''}`} onDragOver={ev=>{if(dragged.current!==null){ev.preventDefault();setOver(i);}}} onDragLeave={()=>setOver(null)} onDrop={ev=>{ev.preventDefault();ev.stopPropagation();setOver(null);if(dragged.current!==null)shift(dragged.current,i);dragged.current=null;}}>
        <div className="fx-row"><span className="fx-grip" aria-hidden="true" draggable={!disabled} onDragStart={ev=>{dragged.current=i;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',name);}} onDragEnd={()=>{dragged.current=null;setOver(null);}}><GripVertical size={14}/></span>
          <button type="button" className="fx-name" aria-expanded={expanded} onClick={()=>setOpen(expanded?null:e.id)}><strong>{name}</strong><span>{describeEffect(e)}{e.mask?.enabled?', where painted':''}</span></button>
          <button type="button" className="fx-eye" aria-label={`${e.enabled?'Turn off':'Turn on'} ${name}`} disabled={disabled} onClick={()=>change(effects.map(x=>x.id===e.id?{...x,enabled:!x.enabled}:x))}>{e.enabled?<Eye size={16}/>:<EyeOff size={16}/>}</button></div>
        {expanded&&<div className="fx-body">
          {def.needs==='depth'&&!depth&&<p className="fx-problem" role="status">This needs depth. Choose Find depth above, or use a depth picture.</p>}
          {e.effect==='depth-blur'&&depth&&<div className="fx-pick"><button type="button" disabled={disabled} aria-pressed={picking} onClick={()=>onPick(!picking)}><Crosshair size={14}/>{picking?'Click what should be sharp':'Pick focus in the photo'}</button></div>}
          {def.special==='light'&&<p>Drag the lamp on the photo.{depth?'':' Find depth first if the light should follow shapes and cast shadows.'}</p>}
          {def.special==='curves'&&<Curves curves={e.settings.curves} disabled={disabled} onEdit={curves=>edit(e.id,{settings:{curves}})} onSettle={settle}/>}
          {def.special==='wheels'&&<Wheels settings={e.settings} def={def} disabled={disabled} onEdit={settings=>edit(e.id,{settings})} onSettle={settle}/>}
          {def.special==='lut'&&<label className="fx-file">{e.settings.lut?`${e.settings.lut.name}, ${e.settings.lut.size} points per side`:'No table yet'}<input type="file" accept=".cube" aria-label="Choose a .cube file" disabled={disabled} onChange={ev=>{loadCube(e.id,ev.target.files[0]);ev.target.value='';}}/></label>}
          {def.special!=='wheels'&&Object.entries(def.numbers).map(([k,spec])=><Dial key={k} name={name} spec={spec} value={e.settings[k]} disabled={disabled} onEdit={v=>setNumber(k,v)} onSettle={settle}/>)}
          <div className="fx-mix"><Dial name={name} spec={{label:'Strength',min:0,max:100,neutral:100,step:1}} value={e.opacity*100} disabled={disabled} onEdit={v=>edit(e.id,{opacity:v/100})} onSettle={settle}/>
            <label className="fx-blend"><span>Blend</span><select aria-label={`${name} blend`} disabled={disabled} value={e.blend} onChange={ev=>change(effects.map(x=>x.id===e.id?{...x,blend:ev.target.value}:x))}>{FX_BLENDS.map(b=><option key={b} value={b}>{blendName(b)}</option>)}</select></label></div>
          <div className="fx-mask"><span>Where</span>{!e.mask?<><button type="button" disabled={disabled} onClick={()=>onMask('paint',e.id)}><Brush size={14}/>Paint it in</button><button type="button" disabled={disabled||!hasSelection} title={hasSelection?'':'Draw a selection on the picture first'} onClick={()=>onMask('selection',e.id)}>Use selection</button></>:<>
            <button type="button" aria-pressed={maskTarget===e.id} disabled={disabled} onClick={()=>onMask(maskTarget===e.id?'done':'edit',e.id)}><Brush size={14}/>{maskTarget===e.id?'Done painting':'Paint'}</button>
            <button type="button" disabled={disabled} aria-pressed={e.mask.invert} onClick={()=>change(effects.map(x=>x.id===e.id?{...x,mask:{...x.mask,invert:!x.mask.invert}}:x))}>Swap sides</button>
            <button type="button" disabled={disabled} onClick={()=>onMask('remove',e.id)}>Everywhere</button>
            <Dial name={name} spec={{label:'Soft edge',min:0,max:100,neutral:0,step:1}} value={e.mask.feather} disabled={disabled} onEdit={feather=>edit(e.id,{mask:{...(pending.current??fx).effects[i].mask,feather}})} onSettle={settle}/></>}</div>
          {e.note&&<p className="fx-note">{e.note}</p>}
          <footer><span>{AUTHOR[e.author]}</span><div><button type="button" aria-label={`Move ${name} earlier`} disabled={disabled||!i} onClick={()=>shift(i,i-1)}><ChevronUp size={16}/></button><button type="button" aria-label={`Move ${name} later`} disabled={disabled||i===effects.length-1} onClick={()=>shift(i,i+1)}><ChevronDown size={16}/></button><button type="button" aria-label={`Remove ${name}`} disabled={disabled} onClick={()=>change(effects.filter(x=>x.id!==e.id))}><Trash2 size={15}/></button></div></footer>
        </div>}
        {!expanded&&e.author!=='you'&&<small className="fx-author">{AUTHOR[e.author]}</small>}
      </li>;})}</ol>
    {effects.length>1&&<p className="fx-order">Applied from top to bottom.</p>}
    <button ref={addButton} type="button" className="fx-add" disabled={disabled} aria-expanded={adding} onClick={()=>setAdding(!adding)}>{adding?<X size={15}/>:<Plus size={15}/>}{adding?'Close':'Add effect'}</button>
    {adding&&<div className="fx-menu" ref={menu} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setAdding(false);addButton.current?.focus();}}}>{EFFECT_GROUPS.map(g=><div key={g} role="group" aria-label={g}><span>{g}</span>{EFFECT_NAMES.filter(n=>definition(n).group===g).map(n=><button type="button" key={n} onClick={()=>add(n)}>{definition(n).label}</button>)}</div>)}</div>}
    <details className="fx-looks"><summary>Looks</summary><p>A look replaces the stack. Undo brings yours back.</p>
      <div className="fx-look-list">{looks.map(l=><span key={'mine-'+l.name} className="fx-mine"><button type="button" disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button><button type="button" aria-label={`Forget look ${l.name}`} onClick={()=>keepLooks(looks.filter(x=>x!==l))}><X size={13}/></button></span>)}{STARTER_LOOKS.map(l=><button type="button" key={l.name} disabled={disabled} onClick={()=>applyLook(l)}>{l.name}</button>)}</div>
      {effects.length>0&&(lookName===null?<button type="button" className="fx-save" onClick={()=>setLookName('')}><Bookmark size={14}/>Save this stack as a look</button>:<form className="fx-save-form" onSubmit={e=>{e.preventDefault();saveLook();}}><input autoFocus aria-label="Look name" maxLength={60} placeholder="Name your look" value={lookName} onChange={e=>setLookName(e.target.value)}/><button type="submit" disabled={!lookName.trim()}>Save</button></form>)}</details>
  </section>;
}

// Shows the untouched picture beside the edited one, on the canvas itself.
export function CompareLine({value,onChange}){return <div className="fx-compare"><i style={{left:`${value*100}%`}}/><b className="before">Before</b><b className="after">After</b><input type="range" aria-label="Before and after split" min="0" max="1" step=".005" value={value} onPointerDown={e=>e.stopPropagation()} onChange={e=>onChange(e.target.valueAsNumber)}/></div>;}
