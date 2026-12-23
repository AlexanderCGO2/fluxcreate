import React,{useCallback,useEffect,useRef,useState} from 'react';
import {canCopy,footageKey,makeCopy,readCopy,removeCopy,saveCopy} from './preview-copies.mjs';
import {mediaSource} from './local-media.mjs';

/** Finds stored preview copies for the footage in use, and makes new ones on request, one at a time. */
export function usePreviewCopies(assets,notify){
  const [ready,setReady]=useState(()=>new Map()),[job,setJob]=useState(null),known=useRef(new Map()),abort=useRef(null),current=useRef(assets);current.current=assets;
  const show=useCallback((id,source,blob)=>{
    // The footage may have been relinked or removed while a copy was read or made.
    const asset=current.current.find(a=>a.id===id);if(!asset||mediaSource(asset)!==source)return false;
    setReady(old=>{const next=new Map(old);blob?next.set(id,blob):next.delete(id);return next;});return true;
  },[]);
  useEffect(()=>{
    for(const id of [...known.current.keys()])if(!assets.some(a=>a.id===id)){known.current.delete(id);setReady(old=>{const next=new Map(old);next.delete(id);return next;});}
    for(const asset of assets){const source=mediaSource(asset);if(known.current.get(asset.id)===source)continue;const relinked=known.current.has(asset.id);known.current.set(asset.id,source);if(relinked)show(asset.id,source,null);
      if(canCopy(asset))footageKey(asset).then(readCopy).then(blob=>{if(blob)show(asset.id,source,blob);}).catch(()=>{});}
  },[assets,show]);
  useEffect(()=>()=>abort.current?.abort(),[]);
  const make=async asset=>{
    if(abort.current)return;const controller=abort.current=new AbortController(),source=mediaSource(asset);setJob({id:asset.id,progress:0});
    try{
      const [key,blob]=await Promise.all([footageKey(asset),makeCopy(asset,progress=>setJob(old=>old&&{...old,progress}),controller.signal)]);
      const kept=await saveCopy(key,blob);if(show(asset.id,source,blob))notify(kept?'Preview copy ready. Playback uses it; pauses and exports use your original.':'Preview copy ready until you close this page. There was no room to store it.');
    }catch(error){if(error.name!=='AbortError')notify(`${error.message} Playback keeps using the original.`);}
    finally{abort.current=null;setJob(null);}
  };
  const remove=async asset=>{show(asset.id,mediaSource(asset),null);try{await removeCopy(await footageKey(asset));}catch{}};
  return {ready,job,make,remove,cancel:()=>abort.current?.abort()};
}
export function CopyState({asset,copies}){
  if(!canCopy(asset))return null;const {ready,job}=copies;
  if(job?.id===asset.id)return <span className="copy-state"><progress aria-label={`Preview copy of ${asset.name}`} max="1" value={job.progress}/><button type="button" onClick={copies.cancel}>Cancel</button></span>;
  if(ready.has(asset.id))return <span className="copy-state">Preview copy ready. <button type="button" aria-label={`Remove preview copy of ${asset.name}`} style={{marginLeft:0}} onClick={()=>copies.remove(asset)}>Remove</button></span>;
  return <span className="copy-state"><button type="button" aria-label={`Make preview copy of ${asset.name}`} title="Makes a smaller copy on this device for smoother playback. Exports still use the original." disabled={!!job} onClick={()=>copies.make(asset)}>Make preview copy</button></span>;
}
