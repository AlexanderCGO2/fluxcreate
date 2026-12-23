import {apiURL} from './hosting.mjs';
// One unanswered paid request per app route. Only a fingerprint of the request is kept, never its content.
const KEY='fluxcreate-ai-open',KEEP=24*60*60*1000;
const browser=()=>{try{return globalThis.localStorage;}catch{return undefined;}};
const read=storage=>{try{const value=JSON.parse(storage.getItem(KEY)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return{};}};
function keep(route,entry,storage){try{const rest=Object.fromEntries(Object.entries(read(storage)).filter(([key,value])=>key!==route&&Date.now()-value?.at<KEEP));storage.setItem(KEY,JSON.stringify(entry?{...rest,[route]:entry}:rest));}catch{/* The server still records and limits the request. */}}
const fingerprint=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('');

/**
 * Send one paid planning request under its own ID. When no clear answer arrives, asking for exactly
 * the same thing again reuses that ID, so the server returns the first result instead of paying twice.
 * Aborting the signal is the person's Cancel: it also stops the job on the server.
 */
export async function sendAI(app,path,body,{signal,storage=browser(),now=Date.now,fetchImpl=(...args)=>fetch(...args)}={}){
 const route=app+path,text=JSON.stringify(body),hash=await fingerprint(text),open=read(storage)[route];
 const id=open?.hash===hash&&typeof open.id==='string'&&now()-open.at<KEEP?open.id:crypto.randomUUID();
 signal?.throwIfAborted();keep(route,{id,hash,at:now()},storage);
 const headers={'Content-Type':'application/json'};
 const stop=()=>{keep(route,null,storage);Promise.resolve(fetchImpl(apiURL(app,'/jobs/cancel'),{method:'POST',headers,body:JSON.stringify({id})})).catch(()=>{});};
 signal?.addEventListener('abort',stop,{once:true});
 try{
  let response,result;
  try{response=await fetchImpl(apiURL(app,path),{method:'POST',headers,signal,body:JSON.stringify({...body,job:{id,approvedAt:new Date().toISOString()}})});result=await response.json();}
  catch(error){if(signal?.aborted)throw error;throw Error('The connection was lost before an answer arrived. Ask again without changing anything to get the same answer. It will not be sent to the provider twice.',{cause:error});}
  if(result?.pending!==true)keep(route,null,storage);
  return{response,result};
 }finally{signal?.removeEventListener('abort',stop);}
}
