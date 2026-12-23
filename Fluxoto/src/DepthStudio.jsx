import React,{useEffect,useRef,useState} from 'react';
import {Eye,Sparkles,Image,Mountain,Trash2,FlipVertical2,Aperture,CloudFog,Lightbulb} from 'lucide-react';
import {ai,ModelCard,useModels} from './ai-tools.jsx';
import {depthFromFile,findDepth,simpleGround} from './depth-tools.mjs';
import {depthCanvas} from './renderer.mjs';

// AI may estimate the distances. The person decides what is in focus, where mist gathers and where the light stands.
export function DepthStudio({layer,disabled,showing,onShow,onDepth,onAdd,onError}){
  const depth=layer.fx?.depth??null,models=useModels(onError),[busy,setBusy]=useState(''),file=useRef(),latest=useRef(layer);latest.current=layer;
  const make=async(label,run)=>{const before=layer.src;setBusy(label);try{const made=await run();if(latest.current.src!==before)throw Error('The photo changed. Find its depth again.');onDepth(made);}catch(e){if(!e.cancelled)onError(e.message);}finally{setBusy('');}};
  const find=()=>models.withModel('depth',status=>make(status.device==='cpu'?'Finding depth. This can take a minute…':'Finding depth…',()=>findDepth(ai,layer))),off=disabled||!!busy;
  return <section className="depth" aria-label="Depth">
    <header><h3>Depth</h3>{depth&&<button type="button" aria-pressed={showing} onClick={()=>onShow(!showing)}><Eye size={15}/>{showing?'Hide map':'Show map'}</button>}</header>
    {!depth?<><p>Depth tells near from far, so you can focus, add mist, light the scene and put things behind other things.</p>
      <div className="depth-row"><button type="button" className="ai-main" disabled={off} onClick={find}><Sparkles size={14}/>Find depth</button></div>
      <div className="depth-row"><button type="button" disabled={off} onClick={()=>file.current.click()}><Image size={14}/>Use a depth picture</button><button type="button" disabled={off} onClick={()=>make('Preparing…',async()=>simpleGround(layer))}><Mountain size={14}/>Simple ground</button></div></>
    :<><p>{depth.author==='ai'?`AI estimate by ${depth.note}. White is near. Check it before you rely on it.`:`${depth.note||'Your depth picture'}. White is near.`}</p>
      <div className="depth-row"><button type="button" disabled={off} onClick={()=>onAdd('depth-blur')}><Aperture size={14}/>Focus</button><button type="button" disabled={off} onClick={()=>onAdd('depth-haze')}><CloudFog size={14}/>Mist</button><button type="button" disabled={off} onClick={()=>onAdd('living-light')}><Lightbulb size={14}/>Light</button></div>
      <div className="depth-row"><button type="button" disabled={off} onClick={()=>onDepth({...depth,flip:!depth.flip})}><FlipVertical2 size={14}/>Swap near and far</button><button type="button" disabled={off} onClick={()=>{onShow(false);onDepth(null);}}><Trash2 size={14}/>Remove</button></div>
      <details><summary>About the AI tools</summary><p>AI models run on this device. Photos are not uploaded.</p><button type="button" disabled={off} onClick={()=>ai.forget().then(()=>onError('Downloaded AI models removed from this device.')).catch(e=>onError(e.message))}>Remove downloaded models</button></details></>}
    <input ref={file} type="file" hidden aria-label="Depth picture file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];e.target.value='';if(f)make('Opening…',()=>depthFromFile(f,layer));}}/>
    {busy&&<p role="status">{busy}</p>}<ModelCard models={models} otherwise="A depth picture or the simple ground works without it."/>
  </section>;
}
const placed=(layer,scale)=>({left:layer.x*scale,top:layer.y*scale,width:layer.width*scale,height:layer.height*scale,transform:`rotate(${layer.rotation}deg)`});
export function DepthView({layer,scale,onError}){
  const ref=useRef();
  useEffect(()=>{let live=true;const draw=()=>{if(!live||!ref.current)return;try{const map=depthCanvas(layer,{edge:1400,onLoad:draw});if(!map)return;ref.current.width=map.width;ref.current.height=map.height;ref.current.getContext('2d').drawImage(map,0,0);map.width=map.height=1;}catch(e){onError(e.message);}};draw();return()=>{live=false;};},[layer.fx?.depth,layer.src,layer.paint,layer.levels,layer.curves,layer.width,layer.height]);
  return <canvas ref={ref} className="depth-view" role="img" aria-label="Depth map. White is near." style={placed(layer,scale)}/>;
}
export function DepthPlacement({photo,disabled,onPlace}){
  const [distance,setDistance]=useState(50),latest=useRef(50),dirty=useRef(false),set=v=>{latest.current=v;dirty.current=true;setDistance(v);},settle=()=>{if(dirty.current){dirty.current=false;onPlace(latest.current);}};
  return <section className="depth"><header><h3>Place in the photo</h3></header><p>Things in {photo.name} that are nearer than this distance will cover the layer.</p><label className="depth-distance"><span>Near</span><input type="range" min="0" max="100" value={distance} disabled={disabled} aria-label="Distance in the photo" onChange={e=>set(e.target.valueAsNumber)} onPointerUp={settle} onKeyUp={settle} onBlur={settle}/><span>Far</span></label><p>This sets the layer mask. After moving the layer, set the distance again.</p></section>;
}
// A lamp that stands on the picture. Dragging it moves the light, and the arrow keys do the same.
export function LightHandle({layer,effect,scale,toCanvas,onDraft,onCommit}){
  const {x,y,hue,color,brightness}=effect.settings,dragging=useRef(false),limit=v=>Math.round(Math.max(-50,Math.min(150,v))*2)/2,change=(nx,ny)=>onDraft({x:limit(nx),y:limit(ny)});
  const follow=e=>{const p=toCanvas(e),a=-layer.rotation*Math.PI/180,dx=p.x-layer.x-layer.width/2,dy=p.y-layer.y-layer.height/2;change(((dx*Math.cos(a)-dy*Math.sin(a))/layer.width+.5)*100,((dx*Math.sin(a)+dy*Math.cos(a))/layer.height+.5)*100);};
  const end=()=>{if(dragging.current){dragging.current=false;onCommit();}};
  return <div className="light-frame" style={placed(layer,scale)}><button type="button" className="light-handle" aria-label={`Light position: ${Math.round(x)}% across, ${Math.round(y)}% down. Drag it, or use the arrow keys.`} style={{left:`${x}%`,top:`${y}%`,'--lamp':`hsl(${hue} ${color}% ${55+Math.min(35,brightness/5)}%)`}}
    onPointerDown={e=>{e.stopPropagation();if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);dragging.current=true;}} onPointerMove={e=>{if(dragging.current){e.stopPropagation();follow(e);}}} onPointerUp={e=>{e.stopPropagation();end();}} onPointerCancel={end}
    onKeyDown={e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;e.preventDefault();e.stopPropagation();const n=e.shiftKey?10:1;change(x+d[0]*n,y+d[1]*n);}} onKeyUp={e=>{if(e.key.startsWith('Arrow'))onCommit();}}><Lightbulb size={16}/></button></div>;
}
