// Paid requests this browser has started and not yet resolved. Written before sending,
// so a reopened page can fetch the finished result instead of generating again.
const KEY='fluxlab-requests-v1',ARRIVAL=30000;
const browser=()=>{try{return globalThis.localStorage;}catch{return undefined;}};
const valid=item=>item&&typeof item.id==='string'&&/^[a-f0-9-]{36}$/i.test(item.id)&&Number.isFinite(Date.parse(item.createdAt))&&item.recipe&&typeof item.recipe==='object';
export function pendingRequests(storage=browser()){try{const list=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(list)?list.filter(valid):[];}catch{return[];}}
const write=(list,storage)=>{try{storage.setItem(KEY,JSON.stringify(list));}catch{/* The server still holds the record under Spending. */}};
export function rememberRequest(item,storage=browser()){write([...pendingRequests(storage),item].slice(-20),storage);}
export function forgetRequest(id,storage=browser()){write(pendingRequests(storage).filter(item=>item.id!==id),storage);}

/** Without a clear answer from FluxCreate the provider may have been paid, so look the request up. */
export const answerIsUnknown=error=>error.outcome==='uncertain'||error.outcome!=='rejected'&&!(error.status>=400&&error.status<500);
const pauseFor=(ms,signal)=>new Promise((resolve,reject)=>{const stop=()=>{clearTimeout(timer);reject(new DOMException('Checking stopped.','AbortError'));},timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);signal?.addEventListener('abort',stop,{once:true});});
const UNCERTAIN='There was no clear answer from the provider, so this request may have been charged. It will not be sent again. It is listed under Spending.';

/** Follow one request to its end by reading its record. This never starts a generation. */
export async function awaitRequest({id,createdAt},{ask,signal,now=Date.now,pause=pauseFor,onWaiting=()=>{}}){
 for(;;){
  if(signal?.aborted)throw new DOMException('Checking stopped.','AbortError');
  let found;try{found=await ask('/jobs/status',{id},{signal});}catch(error){if(error.name==='AbortError')throw error;if(error.status>=400&&error.status<500)return{state:'uncertain',unavailable:true,message:UNCERTAIN};}
  const state=found?.job?.state;
  if(found?.result&&['completed','running'].includes(state))return{state,result:found.result};
  if(state==='rejected')return{state,message:found.job.error||'The provider refused this request. It was not charged.'};
  if(state&&state!=='submitted')return{state:'uncertain',message:state==='completed'?'This request finished, but its stored result is no longer available. It will not be sent again.':(found.job.error?found.job.error+' ':'')+UNCERTAIN};
  if(found&&!found.job&&now()-Date.parse(createdAt)>ARRIVAL)return found.durable===false?{state:'uncertain',message:UNCERTAIN}:{state:'unsent',message:'This request did not reach the provider. Nothing was sent, so you can generate again.'};
  onWaiting();await pause(3000,signal);
 }
}
/** One tab at a time follows a request. A closed tab gives its hold up automatically. */
export function holdRequest(id,work){
 if(!globalThis.navigator?.locks)return work();
 return navigator.locks.request('fluxlab-request-'+id,{ifAvailable:true},lock=>lock?work():undefined);
}
