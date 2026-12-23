import React,{useEffect,useRef,useState} from 'react';
import {Crosshair,Sparkles,Trash2} from 'lucide-react';
import {ai,ModelCard,useModels} from '../../Fluxoto/src/ai-tools.jsx';
import {depthAt} from '../../FluxFX/depth.mjs';
import {lastMoment,outlineIndex} from './areas.mjs';
import {clipSourceTime} from './frame-time.mjs';
import {Surface,clock,pictureFrame,shareAt} from './ClipArea.jsx';
import {DEPTH_LIMITS,DepthBuilder,decodeDepth,depthPicture,depthSize,missingDepth} from './depths.mjs';
import {measureDepth} from './depth-run.mjs';

function DepthMap({picture}){
  const ref=useRef();
  useEffect(()=>{const {width,height}=picture,c=ref.current,px=new ImageData(width,height);let values;try{values=decodeDepth(picture);}catch{return;}
    for(let i=0;i<values.length;i++){px.data[i*4]=px.data[i*4+1]=px.data[i*4+2]=values[i]*255;px.data[i*4+3]=255;}c.width=width;c.height=height;c.getContext('2d').putImageData(px,0,0);},[picture.text,picture.offset,picture.scale]);
  return <canvas ref={ref} className="fx-depth-map" role="img" aria-label="Depth map. White is near."/>;
}
/** Finding the depth of a clip's footage. AI estimates the distances, the person decides what is sharp. onFocus is given where a distance can be picked. */
export function DepthTools({clip,project,monitor,time,fps,disabled,outside,onDepth,onFocus,onError}){
  const asset=project.assets.find(a=>a.id===clip.assetId),record=project.depths?.find(d=>d.assetId===clip.assetId)??null,still=clip.type==='image',models=useModels(onError),control=useRef(null),[run,setRun]=useState(null),[picking,setPicking]=useState(false),svg=useRef();
  useEffect(()=>()=>control.current?.abort(),[]);
  useEffect(()=>{if(!monitor||outside)setPicking(false);},[monitor,outside]);
  const rate=record?.fps??(still?1:asset?.fps||project.fps),indexAt=t=>still?0:outlineIndex({fps:rate},clipSourceTime(clip,t)),end=lastMoment(clip,fps),first=indexAt(clip.start),last=indexAt(end),total=last-first+1,missing=missingDepth(record,first,last).length;
  const picture=run?run.picture:record&&depthPicture(record,indexAt(Math.min(Math.max(time,clip.start),end)));
  const find=()=>models.withModel('depth',async()=>{
    control.current=new AbortController();const {signal}=control.current,builder=new DepthBuilder(record,{assetId:clip.assetId,fps:rate,type:clip.type}),began=performance.now(),had=builder.characters;setRun({done:0,total:missing,left:null,picture:null});let stopped='';
    const others=[...(project.depths??[]).filter(d=>d!==record).map(depthSize),...(project.outlines??[]).map(o=>o.frames.reduce((n,f)=>n+f.length,0))].reduce((a,b)=>a+b,0);
    // A little room stays free, so the last picture always fits.
    try{stopped=await measureDepth({ai,asset,builder,fps:rate,start:first,end:last,room:DEPTH_LIMITS.characters-others-4*1024*1024,signal,onPicture:({done,total,picture})=>setRun({done,total,picture,left:done>2?(performance.now()-began)/done*(total-done)/1000:null})});}
    catch(e){if(!signal.aborted)onError(e.message);}
    finally{control.current=null;setRun(null);}
    if(builder.characters>had)onDepth(clip.assetId,builder.record);if(stopped)onError(stopped);
  });
  const pick=e=>{if(e.button)return;e.preventDefault();const [u,v]=shareAt(e,svg.current,project,pictureFrame(project,clip));if(u<0||v<0||u>1||v>1)return onError('Click inside the picture of this clip.');
    setPicking(false);try{onFocus(Math.round((1-depthAt(decodeDepth(picture),picture.width,picture.height,u,v))*100));}catch(e){onError(e.message);}};
  const frame=pictureFrame(project,clip);
  return <div className="fx-area fx-follow" role="group" aria-label="Depth">
    <p role="status">{run?still?'Finding depth…':`Finding depth: ${run.done} of ${run.total} pictures${run.left===null?'':`, ${clock(run.left)}`}`:!record||missing===total?'Depth tells near from far. An AI model on this device estimates it from the picture.':missing?`Depth found for ${total-missing} of ${total} pictures. Elsewhere it stands still.`:`Depth found${still?'':' for the whole clip'}. White is near. Check it before you rely on it.`}</p>
    {picture&&<DepthMap picture={picture}/>}
    <ModelCard models={models}/>
    <div className="fx-follow-buttons">{run?<><progress aria-label="Finding depth" max={run.total} value={run.done}/><button type="button" onClick={()=>control.current?.abort()}>Stop and keep</button></>:<>
      {missing>0&&<button type="button" className="ai-main" disabled={disabled} onClick={find}><Sparkles size={14}/>{missing<total?'Find the rest':'Find depth'}</button>}
      {record&&onFocus&&<button type="button" aria-pressed={picking} disabled={disabled||outside||!monitor} onClick={()=>setPicking(!picking)}><Crosshair size={14}/>{picking?'Click what is sharp':'Choose what is sharp'}</button>}
      {record&&<button type="button" disabled={disabled} title="Removes the depth of this source from every clip that uses it" onClick={()=>onDepth(clip.assetId,null)}><Trash2 size={14}/>Remove depth</button>}</>}</div>
    {picking&&<Surface svg={svg} monitor={monitor} project={project} frame={frame} className="picking" onPointerDown={pick}><rect className="area-catch" x={-frame.w/2} y={-frame.h/2} width={frame.w} height={frame.h}/></Surface>}
  </div>;
}
