import React,{useEffect,useRef,useState} from 'react';
import {Download} from 'lucide-react';
import {createModelClient} from '../../FluxFX/ai/client.mjs';
import {megabytes} from '../../FluxFX/ai/models.mjs';
import {createAISwitch} from '../../FluxCreate/shared/ai-switch.mjs';
const aiSwitch=createAISwitch({app:'fluxoto'});
export const ai=createModelClient({allowed:aiSwitch.require});
// Turning AI off in General settings also ends work that is already running on this device.
aiSwitch.whenOff(()=>ai.stop());

// Asks before the first download, then runs the work. `need` describes the open question, if there is one.
export function useModels(onError){
  const [need,setNeed]=useState(null),[progress,setProgress]=useState(null),control=useRef(null),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;control.current?.abort();};},[]);
  const withModel=async(job,run)=>{try{const status=await ai.status(job);if(!alive.current)return;if(status.ready){setNeed(null);await run(status);}else setNeed({job,status,run});}catch(e){if(alive.current&&!e.cancelled)onError(e.message);}};
  const download=async()=>{const asked=need;control.current=new AbortController();setProgress(0);try{await ai.load(asked.job,{signal:control.current.signal,onProgress:v=>alive.current&&setProgress(v)});if(!alive.current)return;setNeed(null);setProgress(null);await asked.run({...asked.status,ready:true});}catch(e){if(alive.current&&!e.cancelled)onError(e.message);}finally{if(alive.current)setProgress(null);}};
  return{need,progress,withModel,download,cancel:()=>control.current?.abort(),dismiss:()=>{control.current?.abort();setNeed(null);}};
}
const PURPOSE={select:'Selecting by click',cutout:'Finding subjects and clean edges',depth:'Finding depth'};
export function ModelCard({models,otherwise}){
  const {need,progress}=models;if(!need)return null;const {status,job}=need;
  return <div className="ai-card" role="group" aria-label="AI model download"><p><strong>{PURPOSE[job]} needs a one-time download of {megabytes(status.bytes)} MB.</strong> It stays on this device and then works without a connection. Your photo is never uploaded.{status.device==='cpu'?' This browser offers no graphics card for AI, so each photo can take a minute.':''}</p>
    {progress===null?<div className="ai-card-actions"><button type="button" className="ai-main" onClick={models.download}><Download size={14}/>Download</button><button type="button" onClick={models.dismiss}>Not now</button></div>:<div className="ai-card-actions"><progress aria-label="Download progress" max="1" value={progress}/><span>{progress<1?`${Math.round(progress*100)}%`:'Starting…'}</span><button type="button" onClick={models.cancel}>Cancel</button></div>}
    <small>{status.name} by {status.by}, {status.licence} license.{otherwise?' '+otherwise:''}</small></div>;
}
