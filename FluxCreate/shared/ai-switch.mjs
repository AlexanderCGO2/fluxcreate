import {apiURL,isPublicDemo} from './hosting.mjs';
import {subscribeConnectionChanges} from './connection-events.mjs';

const KNOWN='fluxcreate-ai-off',OFF='AI is turned off. Turn it on in General settings to use this. The other tools keep working.';
const local=()=>{try{return globalThis.localStorage;}catch{return undefined;}};

/** The browser side of the one AI switch. The server decides; the last answer counts while there is no connection. */
export function createAISwitch({app,storage=local(),fetchImpl=(...call)=>fetch(...call)}){
 const remember=state=>{try{storage?.setItem(KNOWN,state.on?'':'1');}catch{/* Private windows may refuse storage. */}return state;};
 const known=()=>{try{return{on:storage?.getItem(KNOWN)!=='1'};}catch{return{on:true};}};
 async function call(options){
  const response=await fetchImpl(apiURL(app,'/settings/ai'),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000),...options}),state=await response.json();
  if(!response.ok||typeof state?.on!=='boolean')throw Error(typeof state?.error==='string'?state.error:'The AI switch could not be read. Try again.');return remember(state);
 }
 const read=()=>call();
 return{
  read,
  set:on=>call({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({on})}),
  /** For tools that run a model on this device: refuse before anything starts. */
  async require(){if(isPublicDemo())return;/* The demo has no server and no switch. */if(!(await read().catch(known)).on)throw Error(OFF);},
  /** Calls back when someone turns AI off, here or in another tab or studio. */
  whenOff:stop=>subscribeConnectionChanges(async()=>{if(!(await read().catch(known)).on)stop();}),
 };
}
