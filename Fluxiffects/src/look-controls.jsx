import React,{useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Diamond} from 'lucide-react';
import {EASINGS} from '../../FluxFX/format.mjs';
import {CURVE_NAMES,curveAt} from '../../FluxFX/curves.mjs';

// The same controls as the effect panel of FluxVideo (Fluximiere/src/ClipEffects.jsx).
const EASE={linear:'Steady',smooth:'Smooth',hold:'Hold, then jump'};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

/** One number, with its keyframes. `keys` is null where nothing can be animated. */
export function Dial({name,spec,value,disabled:locked,onEdit,onSettle,keys}){
  const disabled=locked||!!(keys?.animated&&keys.outside);
  const [text,setText]=useState(null),digits=spec.step<.1?2:spec.step<1?1:0,shown=text??String(Number(value.toFixed(digits))),what=`${name} ${spec.label.toLowerCase()}`;
  // Between two keyframes a slider cannot sit on its steps, so an animated one moves freely.
  return <div className={`fx-dial ${keys?'with-keys':''}`}><label><span>{spec.label}</span><input type="range" aria-label={what} disabled={disabled} min={spec.min} max={spec.max} step={keys?.animated?'any':spec.step} value={value} onChange={e=>onEdit(keys?.animated?clamp(Math.round(e.target.valueAsNumber/spec.step)*spec.step,spec.min,spec.max):e.target.valueAsNumber)} onPointerUp={onSettle} onKeyUp={onSettle} onBlur={onSettle} onDoubleClick={()=>{onEdit(spec.neutral);onSettle();}}/></label>
    <input type="number" aria-label={`${what} number`} disabled={disabled} min={spec.min} max={spec.max} step={spec.step} value={shown} onChange={e=>{setText(e.target.value);const v=e.target.valueAsNumber;if(Number.isFinite(v))onEdit(clamp(v,spec.min,spec.max));}} onBlur={()=>{setText(null);onSettle();}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
    {keys&&<button type="button" className="fx-key" aria-pressed={!!keys.here} aria-label={`${keys.here?'Remove':'Add'} keyframe for ${what}`} title={keys.outside?'Move the playhead onto this layer to add a keyframe':keys.here?'Remove this keyframe':keys.animated?'Add a keyframe here':'Animate: add a keyframe here'} disabled={disabled||keys.outside} onClick={keys.toggle}><Diamond size={13} fill={keys.here?'currentColor':'none'}/></button>}
    {keys?.animated&&<div className="fx-keys"><button type="button" aria-label={`Previous keyframe for ${what}`} disabled={!keys.previous} onClick={()=>keys.go(keys.previous)}><ChevronLeft size={14}/></button><button type="button" aria-label={`Next keyframe for ${what}`} disabled={!keys.next} onClick={()=>keys.go(keys.next)}><ChevronRight size={14}/></button>
      {keys.here?<select aria-label={`Movement after this keyframe for ${what}`} disabled={disabled} value={keys.here.ease} onChange={e=>keys.ease(e.target.value)}>{EASINGS.map(k=><option key={k} value={k}>{EASE[k]}</option>)}</select>:<span>{keys.outside?'Move the playhead onto this layer to change it.':`${keys.count} keyframe${keys.count===1?'':'s'}. Changing the value adds one here.`}</span>}</div>}</div>;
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
