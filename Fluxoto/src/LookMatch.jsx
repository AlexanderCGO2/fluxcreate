import React,{useEffect,useRef,useState} from 'react';
import {Check,Image,X} from 'lucide-react';
import {hasGrain,measureGrain,proposeMatch,samplePixels} from '../../FluxFX/match.mjs';
import {normalizeStack} from '../../FluxFX/format.mjs';
import {readPhotoSource} from './photo-source.mjs';
import {finishedCanvas} from './renderer.mjs';

const PARTS=[['light','Light and contrast'],['color','Color'],['grain','Grain']];
function measure(canvas){const {width,height}=canvas,{data}=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height);return{pixels:samplePixels(data),grain:measureGrain(data,width,height)};}
function thumbnail(canvas){const f=Math.min(1,240/Math.max(canvas.width,canvas.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(canvas.width*f));c.height=Math.max(1,Math.round(canvas.height*f));c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);const src=c.toDataURL('image/jpeg',.8);c.width=c.height=1;return src;}
async function openPicture(file){
  const {src,width,height}=await readPhotoSource(file),image=new window.Image();image.src=src;await image.decode();
  const f=Math.min(1,2048/Math.max(width,height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(width*f));c.height=Math.max(1,Math.round(height*f));c.getContext('2d').drawImage(image,0,0,c.width,c.height);return c;
}

// The person brings a reference and says what to borrow. The result is ordinary effects, measured on this device without AI.
export function LookMatch({layer,others,disabled,onDraft,onCommit,onError}){
  const [match,setMatch]=useState(null),[parts,setParts]=useState(['light','color']),[strength,setStrength]=useState(70),[busy,setBusy]=useState(false),file=useRef(),latest=useRef(layer),turn=useRef(0);latest.current=layer;
  const about=[layer.fx,layer.src,layer.repairs,layer.paint,layer.levels,layer.curves,layer.mask,layer.brightness,layer.contrast,layer.saturation,layer.blur],known=useRef(about);
  // Any other change to the photo ends the preview, because the measurements no longer fit.
  useEffect(()=>{if(known.current.every((v,i)=>v===about[i]))return;known.current=about;turn.current++;setBusy(false);if(match){setMatch(null);onDraft(null);}},about);
  useEffect(()=>()=>{turn.current++;},[]);
  const build=(m,p,s)=>{const {fx}=latest.current,added=proposeMatch(m.from,m.to,{parts:p,strength:s,name:m.name});return{added,fx:added.length?normalizeStack({version:1,...fx,effects:[...(fx?.effects??[]),...added]}):fx??null};};
  const show=(m,p,s)=>{try{const {added,fx}=build(m,p,s);setMatch({...m,fx,added});onDraft(added.length?fx:null);}catch(e){onError(e.message);}};
  const start=async(name,open)=>{
    const mine=++turn.current;setBusy(true);let picture,now;
    try{picture=await open();const to=measure(picture),thumb=thumbnail(picture);now=await finishedCanvas(latest.current);if(mine!==turn.current)return;show({name,thumb,to,from:measure(now)},parts,strength);}
    catch(e){if(mine===turn.current)onError(e.message);}
    finally{for(const c of [picture,now])if(c)c.width=c.height=1;if(mine===turn.current)setBusy(false);}
  };
  const close=()=>{turn.current++;setMatch(null);onDraft(null);},off=disabled||busy;
  return <section className="depth look-match" aria-label="Look Match">
    <header><h3>Look Match</h3></header>
    <input ref={file} type="file" hidden aria-label="Reference picture file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files[0];e.target.value='';if(f)start(f.name,()=>openPicture(f));}}/>
    {!match?<><p>Borrow the light, color or grain of a picture you like.</p>
      <div className="depth-row"><button type="button" disabled={off} onClick={()=>file.current.click()}><Image size={14}/>Choose a reference</button></div>
      {others.length>0&&<label className="match-layer"><span>Or a photo on this canvas</span><select aria-label="Reference photo layer" disabled={off} value="" onChange={e=>{const l=others.find(x=>x.id===e.target.value);if(l)start(l.name,()=>finishedCanvas(l));}}><option value="">Choose a photo</option>{others.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}</>
    :<><div className="match-reference"><img src={match.thumb} alt={`Reference: ${match.name}`}/><fieldset disabled={off}><legend>What to borrow</legend>{PARTS.map(([key,label])=><label key={key}><input type="checkbox" checked={parts.includes(key)} onChange={()=>{const next=parts.includes(key)?parts.filter(p=>p!==key):[...parts,key];setParts(next);show(match,next,strength);}}/>{label}</label>)}</fieldset></div>
      <label className="depth-distance"><span>Strength</span><input type="range" min="0" max="100" value={strength} disabled={off} aria-label="Match strength" onChange={e=>{const v=e.target.valueAsNumber;setStrength(v);show(match,parts,v);}}/><output>{strength}%</output></label>
      <p role="status">{match.added.length?`Adds ${match.added.map(e=>({curves:'Curves','color-wheels':'Color wheels',grain:'Grain'})[e.effect]).join(', ').replace(/, ([^,]*)$/,' and $1')}. You can change every setting afterwards.`:parts.length&&strength?'Nothing to add: the photo already matches in this.':'Choose what to borrow.'}{parts.includes('grain')&&!hasGrain(match.to.grain)?' No clear grain was found in the reference.':''}</p>
      <div className="depth-row"><button type="button" disabled={off} onClick={close}><X size={14}/>Cancel</button><button type="button" className="ai-main" disabled={off||!match.added.length} onClick={()=>{const {fx}=match;turn.current++;if(onCommit(fx)!==false)setMatch(null);}}><Check size={14}/>Keep</button></div></>}
    {busy&&<p role="status">Measuring both pictures…</p>}
  </section>;
}
