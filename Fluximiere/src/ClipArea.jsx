import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Plus,Minus,Undo2,X,Check,ChevronsRight,ChevronsLeft,MousePointerClick,FlipHorizontal2} from 'lucide-react';
import {ai,ModelCard,useModels} from '../../Fluxoto/src/ai-tools.jsx';
import {AREA_NUMBERS,areaAt,decodeLoops,footageFrame,lastMoment,newArea,outlineIndex,outlineText} from './areas.mjs';
import {editSetting} from './effects.mjs';
import {clipSourceTime} from './frame-time.mjs';
import {graphicSize} from './renderer.mjs';
import {follow,outlineOf,pictures,scoresFrom} from './follow.mjs';
import '../../Fluxoto/src/depth.css';
import './area.css';

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const uid=()=>crypto.randomUUID();
/** Where the picture of a clip lies in the sequence: its middle, size and turn. Areas are shares of this. */
export function pictureFrame(project,clip){
  if(clip.type==='adjustment')return {x:project.width/2,y:project.height/2,w:project.width,h:project.height,turn:0};
  const base={x:clip.x,y:clip.y,turn:clip.rotation};
  if(clip.type==='video'||clip.type==='image')return footageFrame(clip,project.assets.find(a=>a.id===clip.assetId));
  const [w,h]=graphicSize(clip);return {...base,w,h};
}
/** Pointer position as shares of the clip's picture. */
export function shareAt(event,surface,project,frame){
  const r=surface.getBoundingClientRect(),dx=(event.clientX-r.left)/r.width*project.width-frame.x,dy=(event.clientY-r.top)/r.height*project.height-frame.y,a=-frame.turn*Math.PI/180;
  return [(dx*Math.cos(a)-dy*Math.sin(a))/frame.w+.5,(dx*Math.sin(a)+dy*Math.cos(a))/frame.h+.5];
}
const loopPath=(loops,w,h)=>loops.map(l=>{let d='';for(let i=0;i<l.length;i+=2)d+=`${i?'L':'M'}${((l[i]-.5)*w).toFixed(1)} ${((l[i+1]-.5)*h).toFixed(1)}`;return d+'Z';}).join('');
export function Surface({monitor,project,frame,children,className='',svg,...events}){
  return monitor?createPortal(<svg ref={svg} className={`area-surface ${className}`} viewBox={`0 0 ${project.width} ${project.height}`} aria-hidden="true" {...events}><g transform={`translate(${frame.x} ${frame.y}) rotate(${frame.turn})`}>{children}</g></svg>,monitor):null;
}

/** Handles on the monitor for an ellipse or rectangle. Every value can also be typed in the panel. */
function ShapeHandles({monitor,project,clip,area,at,fps,disabled,onEdit,onSettle}){
  const svg=useRef(),drag=useRef(null),frame=pictureFrame(project,clip),v=areaAt(area,at),cx=(v.x/100-.5)*frame.w,cy=(v.y/100-.5)*frame.h,w=v.width/200*frame.w,h=v.height/200*frame.h,turn=v.rotation*Math.PI/180,unit=project.width/(monitor?.clientWidth||project.width);
  const local=e=>{const [a,b]=shareAt(e,svg.current,project,frame);return [(a-.5)*frame.w,(b-.5)*frame.h];};
  const down=kind=>e=>{if(disabled||e.button)return;e.preventDefault();e.stopPropagation();svg.current.setPointerCapture(e.pointerId);drag.current={kind,from:local(e),v,cx,cy};};
  const move=e=>{const d=drag.current;if(!d)return;const [x,y]=local(e),tidy=(k,n)=>clamp(Math.round(n*10)/10,AREA_NUMBERS[k].min,AREA_NUMBERS[k].max);
    if(d.kind==='move')return onEdit({x:tidy('x',d.v.x+(x-d.from[0])/frame.w*100),y:tidy('y',d.v.y+(y-d.from[1])/frame.h*100)});
    const dx=x-d.cx,dy=y-d.cy;
    if(d.kind==='turn'){let a=Math.atan2(dx,-dy)*180/Math.PI;if(e.shiftKey)a=Math.round(a/15)*15;return onEdit({rotation:tidy('rotation',a)});}
    const a=-d.v.rotation*Math.PI/180,u=Math.abs(dx*Math.cos(a)-dy*Math.sin(a)),t=Math.abs(dx*Math.sin(a)+dy*Math.cos(a)),next={};
    if(d.kind!=='tall')next.width=tidy('width',u/frame.w*200);if(d.kind!=='wide')next.height=tidy('height',t/frame.h*200);onEdit(next);};
  const up=()=>{if(!drag.current)return;drag.current=null;onSettle();};
  const r=6*unit,stem=22*unit;
  return <Surface svg={svg} monitor={monitor} project={project} frame={frame} className={disabled?'locked':''} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
    <g transform={`translate(${cx} ${cy}) rotate(${v.rotation})`}>
      {area.shape==='ellipse'?<ellipse className="area-shape" rx={w} ry={h} onPointerDown={down('move')}/>:<rect className="area-shape" x={-w} y={-h} width={w*2} height={h*2} onPointerDown={down('move')}/>}
      <line className="area-stem" y1={-h} y2={-h-stem}/><circle className="area-handle turn" cy={-h-stem} r={r} onPointerDown={down('turn')}/>
      <circle className="area-handle wide" cx={w} r={r} onPointerDown={down('wide')}/><circle className="area-handle tall" cy={h} r={r} onPointerDown={down('tall')}/><circle className="area-handle both" cx={area.shape==='ellipse'?w*Math.SQRT1_2:w} cy={area.shape==='ellipse'?h*Math.SQRT1_2:h} r={r} onPointerDown={down('both')}/></g></Surface>;
}

let looks=0;
/** Choosing something on one picture by clicking it. `start` holds an outline to correct. */
function Picker({monitor,bar,project,clip,asset,index,fps,start,onUse,onCancel,onError}){
  const svg=useRef(),frame=pictureFrame(project,clip),models=useModels(onError),held=useRef(null),alive=useRef(true),drag=useRef(null);
  const first={points:[],guesses:[],guess:0,scores:start,box:null},[steps,setSteps]=useState([first]),[keep,setKeep]=useState(true),[busy,setBusy]=useState(''),[studying,setStudying]=useState(false),[box,setBox]=useState(null),step=steps.at(-1);
  const work=async(set,on,off,run)=>{set(on);try{return await run();}catch(e){if(alive.current&&!e.cancelled&&e.name!=='AbortError')onError(e.message);}finally{if(alive.current)set(off);}};
  const look=()=>held.current??=(async()=>{const key=`video-${++looks}`;for await(const {bitmap}of pictures(asset,[index],fps)){await ai.ask('look',{key,bitmap},{transfer:[bitmap]});return key;}throw Error('This picture could not be read.');})().catch(e=>{held.current=null;throw e;});
  useEffect(()=>{alive.current=true;models.withModel('select',()=>work(setStudying,true,false,look));return()=>{alive.current=false;};},[]);
  const choose=(points,area)=>models.withModel('select',()=>work(setBusy,'Selecting…','',async()=>{
    const key=await look(),previous=area?null:step.scores,found=await ai.ask('select',{key,points,box:area,previous});if(!alive.current)return;
    setSteps(old=>[...old.slice(-11),{points,guesses:found.guesses,guess:found.best,scores:found.guesses[found.best],box:area}]);}));
  const down=e=>{if(e.button||busy)return;e.preventDefault();svg.current.setPointerCapture(e.pointerId);drag.current={at:shareAt(e,svg.current,project,frame),from:[e.clientX,e.clientY],keep:e.altKey?!keep:keep,moved:false};};
  const move=e=>{const d=drag.current;if(!d)return;d.moved||=Math.hypot(e.clientX-d.from[0],e.clientY-d.from[1])>6;if(d.moved&&d.keep){const p=shareAt(e,svg.current,project,frame);setBox([Math.min(d.at[0],p[0]),Math.min(d.at[1],p[1]),Math.max(d.at[0],p[0]),Math.max(d.at[1],p[1])].map(v=>clamp(v,0,1)));}};
  const up=()=>{const d=drag.current;drag.current=null;const area=box;setBox(null);if(!d)return;if(area&&area[2]-area[0]>.01&&area[3]-area[1]>.01)return choose([],area);
    if(d.moved)return;const [x,y]=d.at;if(x<0||y<0||x>1||y>1)return onError('Click inside the picture of this clip.');if(!d.keep&&!step.scores)return onError('Click what you want first.');choose([...step.points,[x,y,d.keep?1:0]],null);};
  const shown=step.scores?.some(v=>v>0)?loopPath(decodeLoops(outlineOf(step.scores)),frame.w,frame.h):'',unit=project.width/(monitor?.clientWidth||project.width);
  return <><Surface svg={svg} monitor={monitor} project={project} frame={frame} className="picking" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{drag.current=null;setBox(null);}}>
      <rect className="area-catch" x={-frame.w/2} y={-frame.h/2} width={frame.w} height={frame.h}/><path className="area-found" fillRule="evenodd" d={shown}/>
      {box&&<rect className="area-box" x={(box[0]-.5)*frame.w} y={(box[1]-.5)*frame.h} width={(box[2]-box[0])*frame.w} height={(box[3]-box[1])*frame.h}/>}
      {step.points.map(([x,y,k],i)=><g key={i} className={`area-click ${k?'keep':'leave'}`} transform={`translate(${(x-.5)*frame.w} ${(y-.5)*frame.h}) scale(${unit})`}><circle r="8"/><path d={k?'M-4 0H4M0-4V4':'M-4 0H4'}/></g>)}</Surface>
    {bar&&createPortal(<div className="smart-bar area-bar" role="group" aria-label="Select on the monitor">
      <ModelCard models={models} otherwise="Prefer not to? An ellipse or rectangle works without it."/>
      <p role="status">{busy||(step.scores?'Click to add or leave out more. Drag a box to start over.':studying?'Studying the picture. You can already click the thing you want.':'Click the thing you want, or drag a box around it.')}</p>
      <div className="smart-tools"><div role="group" aria-label="Add or leave out"><button type="button" aria-pressed={keep} onClick={()=>setKeep(true)}><Plus size={15}/>Add</button><button type="button" aria-pressed={!keep} title="Hold Alt to switch for one click" onClick={()=>setKeep(false)}><Minus size={15}/>Leave out</button></div>
        {step.guesses.length>1&&<div role="group" aria-label="How much to select">{['Smaller','Medium','Larger'].map((name,i)=><button type="button" key={name} aria-pressed={step.guess===i} disabled={!!busy} onClick={()=>setSteps(old=>[...old.slice(0,-1),{...step,guess:i,scores:step.guesses[i]}])}>{name}</button>)}</div>}</div>
      <div className="smart-tools"><button type="button" disabled={steps.length<2||!!busy} onClick={()=>setSteps(steps.slice(0,-1))}><Undo2 size={15}/>Step back</button><button type="button" onClick={onCancel}><X size={15}/>Cancel</button><button type="button" className="smart-done" disabled={!!busy||!shown||steps.length<2} onClick={()=>onUse(outlineOf(step.scores))}><Check size={15}/>Use selection</button></div></div>,bar)}</>;
}

export const clock=(seconds)=>seconds<90?`about ${Math.max(5,Math.round(seconds/5)*5)} seconds left`:`about ${Math.round(seconds/60)} minutes left`;
/** Selecting something in the footage and following it, for whatever uses the outline. `clip` is the footage.
 *  from and to limit the following to the part of the clip that is needed. `picking` is {fix} while someone selects. */
export function OutlineTools({clip,outline,project,monitor,bar,time,fps,disabled,outside,from=clip.start,to=lastMoment(clip,fps),picking,setPicking,onMade,onFrames,onSeek,onBusy,onError}){
  const asset=project.assets.find(a=>a.id===clip.assetId),[run,setRun]=useState(null),models=useModels(onError),control=useRef(null),rate=outline?.fps??(asset?.fps||project.fps);
  useEffect(()=>()=>control.current?.abort(),[]);
  useEffect(()=>{onBusy?.(!!run);},[!!run]);
  // Selecting belongs to one picture, so it ends when playback starts or the playhead leaves the clip.
  useEffect(()=>{if(!monitor||outside)setPicking(null);},[monitor,outside]);
  const indexAt=t=>clip.type==='image'?0:outlineIndex({fps:rate},clipSourceTime(clip,t)),here=indexAt(clamp(time,from,to)),start=indexAt(from),end=indexAt(to),last=outline?outline.first+outline.frames.length-1:0;
  const use=text=>{const fix=picking.fix;setPicking(null);
    if(fix)return onFrames(outline.id,here,[text]);onMade({id:uid(),name:`Selection ${(project.outlines?.length??0)+1}`,assetId:clip.assetId,fps:rate,first:here,frames:[text]});};
  const secondsOf=index=>clip.start+(index/rate-clip.sourceIn)/clip.playbackRate;
  const carry=direction=>models.withModel('select',async()=>{
    const indexes=[];for(let i=here+direction;direction>0?i<=end:i>=start;i+=direction)indexes.push(i);if(!indexes.length)return;
    control.current=new AbortController();const {signal}=control.current,frames=[],began=performance.now();setRun({done:0,total:indexes.length,left:null});let stopped='';
    try{
      const text=outlineText(outline,here/rate+1e-4);if(!text)throw Error('Nothing is selected on this picture. Fix it here first.');
      stopped=await follow({ai,asset,fps:rate,from:here,indexes,scores:scoresFrom(text),signal,onFrame:(index,next)=>{frames.push(next);const done=frames.length;setRun({done,total:indexes.length,text:next,left:done>2?(performance.now()-began)/done*(indexes.length-done)/1000:null});onSeek(clamp(secondsOf(index),from,to));}});
    }catch(e){if(!signal.aborted)onError(e.cancelled?'AI was turned off, so following stopped. The pictures up to there are kept.':e.message);}
    finally{control.current=null;setRun(null);}
    if(frames.length){const list=direction>0?frames:[...frames].reverse();onFrames(outline.id,direction>0?here+1:here-frames.length,list);}
    if(stopped)onError(stopped);
  });
  const frame=pictureFrame(project,clip),text=run?run.text:outline&&!picking?outlineText(outline,clip.type==='image'?0:clipSourceTime(clip,clamp(time,from,to))):'',stored=picking?.fix?outlineText(outline,here/rate+1e-4):'';
  return <>
    {picking&&<Picker key={here} monitor={monitor} bar={bar} project={project} clip={clip} asset={asset} index={here} fps={rate} start={stored?scoresFrom(stored):null} onUse={use} onCancel={()=>setPicking(null)} onError={onError}/>}
    {outline&&!picking&&<div className="fx-follow"><ModelCard models={models}/>
      {clip.type==='video'&&<p role="status">{run?`Following: ${run.done} of ${run.total} pictures${run.left===null?'':`, ${clock(run.left)}`}`:outline.first<=start&&last>=end?'Outlined for the whole clip.':`Outlined on ${outline.frames.length===1?'one picture':`${outline.frames.length} pictures`}. Elsewhere the outline stands still.`}</p>}
      {run?<div className="fx-follow-buttons"><progress aria-label="Following" max={run.total} value={run.done}/><button type="button" onClick={()=>control.current?.abort()}>Stop and keep</button></div>:<div className="fx-follow-buttons">
        <button type="button" disabled={disabled||outside} onClick={()=>setPicking({fix:true})}><MousePointerClick size={14}/>Fix here</button>
        {clip.type==='video'&&<><button type="button" disabled={disabled||outside||here>=end} title="From this picture to the end of the clip. Replaces what was there." onClick={()=>carry(1)}><ChevronsRight size={14}/>Follow to the end</button><button type="button" disabled={disabled||outside||here<=start} title="From this picture back to the start of the clip. Replaces what was there." onClick={()=>carry(-1)}><ChevronsLeft size={14}/>Follow to the start</button></>}</div>}
      {!outside&&text&&<Surface monitor={monitor} project={project} frame={frame} className="passive"><path className="area-found" fillRule="evenodd" d={loopPath(decodeLoops(text),frame.w,frame.h)}/></Surface>}</div>}
  </>;
}
/** Where one effect applies. */
export function AreaControls({name,entry,clip,project,monitor,bar,at,time,fps,disabled,outside,Dial,keysFor,onEdit,onSettle,onArea,onFrames,onSeek,onError}){
  const area=entry.area??null,footage=clip.type==='video'||clip.type==='image',outlines=(project.outlines??[]).filter(o=>o.assetId===clip.assetId),outline=area?.shape==='outline'?outlines.find(o=>o.id===area.outline):null;
  const [picking,setPicking]=useState(null),[working,setWorking]=useState(false);
  const edit=values=>onEdit(e=>({...e,area:Object.entries(values).reduce((a,[key,value])=>editSetting(a,key,value,at,fps),e.area)}));
  const setShape=value=>{
    if(value==='select')return setPicking({fix:false});if(!value)return onArea(null);
    if(value.startsWith('outline:'))return onArea(newArea('outline',{outline:value.slice(8),invert:area?.invert??false}));
    onArea(newArea(value,{invert:area?.invert??false,...(area&&area.shape!=='outline'?{settings:area.settings,keyframes:area.keyframes,feather:area.feather}:{})}));};
  const value=!area?'':area.shape==='outline'?`outline:${area.outline}`:area.shape,locked=disabled||working;
  return <div className="fx-area"><label className="fx-blend"><span>Where</span><select aria-label={`Where ${name} applies`} disabled={locked||!!picking} value={value} onChange={e=>setShape(e.target.value)}>
      <option value="">Whole picture</option><option value="ellipse">Ellipse</option><option value="box">Rectangle</option>{outlines.map(o=><option key={o.id} value={`outline:${o.id}`}>{o.name}</option>)}{footage&&<option value="select" disabled={outside}>Select something…</option>}</select></label>
    {area&&<><button type="button" className="fx-invert" aria-pressed={area.invert} disabled={locked} onClick={()=>onArea({...area,invert:!area.invert})}><FlipHorizontal2 size={14}/>{area.invert?'Outside the area':'Inside the area'}</button>
      <Dial name={`${name} area`} spec={{label:'Soft edge',min:0,max:100,neutral:0,step:1}} value={area.feather} disabled={locked} onEdit={feather=>onEdit(e=>({...e,area:{...e.area,feather}}))} onSettle={onSettle}/></>}
    {area&&area.shape!=='outline'&&<>{Object.entries(AREA_NUMBERS).map(([key,spec])=><Dial key={key} name={`${name} area`} spec={spec} value={areaAt(area,at)[key]} disabled={disabled} onEdit={v=>edit({[key]:v})} onSettle={onSettle} keys={keysFor(key)}/>)}
      {!outside&&!picking&&<ShapeHandles monitor={monitor} project={project} clip={clip} area={area} at={at} fps={fps} disabled={disabled} onEdit={edit} onSettle={onSettle}/>}</>}
    {footage&&<OutlineTools {...{clip,outline,project,monitor,bar,time,fps,disabled,outside,picking,setPicking,onFrames,onSeek,onError}} onMade={made=>onArea(newArea('outline',{outline:made.id,invert:area?.invert??false}),made)} onBusy={setWorking}/>}
  </div>;
}
