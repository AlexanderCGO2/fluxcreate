import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {MousePointerClick,Brush,Plus,Minus,Undo2,X,Check,UserRound,Feather} from 'lucide-react';
import {ai,ModelCard,useModels} from './ai-tools.jsx';
import {photoCanvas} from './renderer.mjs';
import {rasterSelection,renderSelection} from './selection-raster.mjs';
import {anySelected,emptyStep,invertMatrix,layerMatrix,mapPoint,objectAlpha,planBox,planClick,STEP_LIMIT} from './smart-select.mjs';

let pictures=0;
const SIZES=['Smaller','Medium','Larger'];
function brushOver(alpha,strokes,w,h){
  if(!strokes.length)return alpha;const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});
  if(alpha){const d=x.createImageData(w,h);for(let i=0;i<alpha.length;i++)d.data[i*4+3]=alpha[i];x.putImageData(d,0,0);}
  x.lineCap=x.lineJoin='round';for(const s of strokes){x.globalCompositeOperation=s.keep?'source-over':'destination-out';x.lineWidth=s.size;x.beginPath();x.moveTo(...s.points[0]);for(const p of s.points.slice(1))x.lineTo(...p);if(s.points.length===1)x.lineTo(s.points[0][0]+.01,s.points[0][1]);x.stroke();}
  const {data}=x.getImageData(0,0,w,h),out=new Uint8Array(w*h);for(let i=0;i<out.length;i++)out[i]=data[i*4+3];c.width=c.height=1;return out;
}
// The model proposes an area. The person clicks, sizes, brushes and decides.
export function SmartSelect({layer,scale,toCanvas,selection,brushSize,barPlace,onBrushSize,startWith='click',onSelection,onDone,onError}){
  const photo=layer?.type==='image'&&!!layer.src,models=useModels(onError);
  const [how,setHow]=useState(startWith),[keep,setKeep]=useState(true),[busy,setBusy]=useState(''),[steps,setSteps]=useState([emptyStep()]),[drag,setDrag]=useState(null);
  const held=useRef(null),token=useRef(0),stepsRef=useRef(steps),dragRef=useRef(null);const step=steps.at(-1);
  const show=list=>{stepsRef.current=list;setSteps(list);};
  const matrix=useMemo(()=>held.current&&layer?layerMatrix(layer,held.current.width,held.current.height):null,[layer,steps]);
  const emit=(alpha,h=held.current)=>onSelection(anySelected(alpha)?rasterSelection({width:h.width,height:h.height,alpha,matrix:layerMatrix(layer,h.width,h.height)}):null);
  // Opens the photo for this session. A selection made with another tool becomes the starting point.
  function picture(){
    if(held.current)return held.current;const canvas=photoCanvas(layer),h=held.current={canvas,width:canvas.width,height:canvas.height,key:++pictures,look:null};
    if(selection){try{const c=renderSelection(h.width,h.height,selection,{matrix:invertMatrix(layerMatrix(layer,h.width,h.height))}),{data}=c.getContext('2d').getImageData(0,0,h.width,h.height),alpha=new Uint8Array(h.width*h.height);for(let i=0;i<alpha.length;i++)alpha[i]=data[i*4+3];c.width=c.height=1;show([emptyStep(alpha)]);}catch{/* Start fresh when it cannot be carried over. */}}
    return h;
  }
  const look=async h=>h.look??=createImageBitmap(h.canvas).then(bitmap=>ai.ask('look',{key:h.key,bitmap},{transfer:[bitmap]})).catch(e=>{h.look=null;throw e;});
  const work=async(label,run)=>{const mine=++token.current;setBusy(label);try{const h=picture();await run(h,()=>mine===token.current&&held.current===h);}catch(e){if(mine===token.current&&!e.cancelled)onError(e.message);}finally{if(mine===token.current)setBusy('');}};
  const push=(next,h)=>{const settled=objectAlpha(next,h.width,h.height),alpha=brushOver(settled,next.strokes,h.width,h.height),done={...next,settled,alpha};show([...stepsRef.current.slice(1-STEP_LIMIT),done]);emit(alpha,h);};
  useEffect(()=>{token.current++;setBusy('');if(held.current){held.current.canvas.width=held.current.canvas.height=1;held.current=null;}show([emptyStep()]);if(!photo)return;
    try{picture();}catch(e){onError(e.message);return;}
    if(how!=='brush')models.withModel('select',()=>work('Studying the photo…',look));
    return()=>{token.current++;};
  },[layer?.id,layer?.src,layer?.paint,layer?.levels,layer?.curves,layer?.repairs,layer?.width,layer?.height]);

  const choose=plan=>{if(!plan){onError('Click what you want to keep first.');return;}
    models.withModel('select',()=>work('Selecting…',async(h,current)=>{await look(h);const {previous,...rest}=plan,found=await ai.ask('select',{key:h.key,points:plan.points,box:plan.box,previous});if(!current())return;push({...rest,guesses:found.guesses,guess:found.best,scores:found.guesses[found.best],strokes:stepsRef.current.at(-1).strokes},h);}));};
  const resize=i=>push({...step,guess:i,scores:step.guesses[i]},held.current);
  const matte=whole=>models.withModel('cutout',()=>work(whole?'Finding the main subject…':'Cleaning the edges…',async(h,current)=>{const bitmap=await createImageBitmap(h.canvas),found=await ai.ask('cutout',{bitmap,alpha:whole?null:step.alpha},{transfer:[bitmap]});if(!current())return;const alpha=Uint8Array.from(found.alpha);if(!anySelected(alpha)){onError(whole?'No clear subject was found. Click it, or brush over it.':'The edge could not be cleaned. Your selection is unchanged.');return;}push({...emptyStep(alpha),strokes:whole?[]:step.strokes},h);}));
  const back=()=>{if(steps.length<2)return;token.current++;setBusy('');const list=steps.slice(0,-1);show(list);emit(list.at(-1).alpha);};

  const at=e=>{const p=toCanvas(e),h=held.current;return mapPoint(invertMatrix(layerMatrix(layer,h.width,h.height)),p.x,p.y);};
  const down=e=>{e.stopPropagation();if(e.button!==0||!photo||busy==='Selecting…')return;try{picture();}catch(error){onError(error.message);return;}e.currentTarget.setPointerCapture(e.pointerId);const p=at(e);dragRef.current={how,keep:e.altKey?!keep:keep,points:[p],from:[e.clientX,e.clientY],moved:false};setDrag({...dragRef.current});};
  const move=e=>{const d=dragRef.current;if(!d)return;const p=at(e);d.moved||=Math.hypot(e.clientX-d.from[0],e.clientY-d.from[1])>6;d.points=d.how==='brush'?[...d.points,p]:[d.points[0],p];setDrag({...d});};
  const cancel=()=>{dragRef.current=null;setDrag(null);};
  const up=()=>{const d=dragRef.current,h=held.current;cancel();if(!d||!h)return;const share=([x,y])=>[Math.max(0,Math.min(1,x/h.width)),Math.max(0,Math.min(1,y/h.height))],inside=([x,y])=>x>=0&&y>=0&&x<=h.width&&y<=h.height;
    if(d.how==='brush'){const current=stepsRef.current.at(-1);push({...current,strokes:[...current.strokes,{keep:d.keep,size:brushSize*h.width/layer.width,points:d.points}]},h);return;}
    if(d.moved){const [a,b]=d.points.map(share),box=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];if(box[2]-box[0]>.005&&box[3]-box[1]>.005)choose(planBox(stepsRef.current.at(-1),box,d.keep));return;}
    if(!inside(d.points[0])){onError('Click inside the selected photo.');return;}choose(planClick(stepsRef.current.at(-1),...share(d.points[0]),d.keep));};
  const onScreen=p=>{const [x,y]=mapPoint(matrix,...p);return[x*scale,y*scale];},h=held.current;
  const hint=!photo?'Choose a photo layer to select inside it.':busy||(how==='brush'?`Brush ${startWith==='brush'?(keep?'over what should go':'away what should stay'):keep?'over what belongs in':'away what does not belong'}.`:step.alpha?'Click to add or leave out more, or drag a box.':'Click the thing you want, or drag a box around it.');
  return <><div className={`smart-surface ${how}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}>
      {matrix&&h&&<svg aria-hidden="true">{drag&&(drag.how==='brush'?<polyline className={drag.keep?'keep':'leave'} points={drag.points.map(p=>onScreen(p).join(',')).join(' ')} strokeWidth={brushSize*scale}/>:drag.moved&&<polygon points={[[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>onScreen([drag.points[i][0],drag.points[j][1]]).join(',')).join(' ')}/>)}
        {step.points.map(([u,v,k],i)=>{const [x,y]=onScreen([u*h.width,v*h.height]),plus=step.add&&k;return <g key={i} transform={`translate(${x} ${y})`} className={plus?'keep':'leave'}><circle r="8"/><path d={plus?'M-4 0H4M0-4V4':'M-4 0H4'}/></g>;})}</svg>}</div>
    {barPlace&&createPortal(<div className="smart-bar" onPointerDown={e=>e.stopPropagation()}>
      <ModelCard models={models} otherwise="Prefer not to? The brush works without it."/>
      <p role="status" className={busy?'busy':''}>{hint}</p>
      <div className="smart-tools"><div role="group" aria-label="How to select"><button type="button" aria-pressed={how==='click'} disabled={!photo} onClick={()=>{setHow('click');models.withModel('select',()=>{});}}><MousePointerClick size={15}/>Click</button><button type="button" aria-pressed={how==='brush'} disabled={!photo} onClick={()=>setHow('brush')}><Brush size={15}/>Brush</button></div>
        <div role="group" aria-label="Add or remove"><button type="button" aria-pressed={keep} disabled={!photo} title="Hold Alt to switch for one click" onClick={()=>setKeep(true)}><Plus size={15}/>Add</button><button type="button" aria-pressed={!keep} disabled={!photo} title="Hold Alt to switch for one click" onClick={()=>setKeep(false)}><Minus size={15}/>Leave out</button></div>
        {how==='brush'&&<label>Size<input type="range" aria-label="Selection brush size" min="2" max="300" value={brushSize} onChange={e=>onBrushSize(e.target.valueAsNumber)}/></label>}
        {how==='click'&&step.guesses.length>1&&<div role="group" aria-label="How much to select">{SIZES.map((name,i)=><button type="button" key={name} aria-pressed={step.guess===i} disabled={!!busy} onClick={()=>resize(i)}>{name}</button>)}</div>}</div>
      <div className="smart-tools"><button type="button" disabled={!photo||!!busy} onClick={()=>matte(true)}><UserRound size={15}/>Main subject</button><button type="button" disabled={!!busy||!anySelected(step.alpha)} onClick={()=>matte(false)}><Feather size={15}/>Clean edges</button><button type="button" disabled={steps.length<2} onClick={back}><Undo2 size={15}/>Step back</button><button type="button" disabled={!selection} onClick={()=>{token.current++;setBusy('');if(held.current)show([...stepsRef.current.slice(1-STEP_LIMIT),emptyStep()]);onSelection(null);}}><X size={15}/>Clear</button><button type="button" className="smart-done" disabled={!selection} onClick={onDone}><Check size={15}/>Use selection</button></div></div>,barPlace)}</>;
}
