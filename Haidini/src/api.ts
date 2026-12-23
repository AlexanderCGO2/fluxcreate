import {isHosted} from '../../FluxCreate/shared/hosting.mjs';
import {sendAI} from '../../FluxCreate/shared/ai-request.mjs';
import {hostedAPI} from './hosted/api.mjs';
type Session={app:string;protocolVersion:number;token:string;model:{available:boolean;provider:string;model:string}};
let token='',connection:Promise<Session>|null=null;
export function connect():Promise<Session>{
 if(isHosted())return hostedAPI.connect();
 if(connection)return connection;
 connection=(async()=>{const response=await fetch('/api/session',{cache:'no-store'});if(!response.ok)throw new Error('Could not connect to the local workbench.');const data=await response.json() as Session;if(data.app!=='fluxini'||data.protocolVersion!==1||typeof data.token!=='string'||!data.token)throw new Error('The local workbench returned an invalid session.');token=data.token;return data;})().finally(()=>{connection=null;});
 return connection;
}
/** Only retry authentication failures rejected before the server executes the operation. */
async function send(url:string,init:RequestInit={}):Promise<Response>{
 for(let attempt=0;attempt<2;attempt++){
  const sentToken=token,response=await fetch(url,{...init,headers:{'Content-Type':'application/json','x-fluxini-token':sentToken}});
  if(response.status!==403||attempt>0)return response;
  const data=await response.clone().json(),expired=data.code==='SESSION_EXPIRED'||data.error==='Session expired. Reload the workbench.';
  if(!expired)return response;
  if(token===sentToken)await connect();
 }
 throw new Error('Could not reconnect to the local workbench.');
}
export async function api<T>(url:string,body?:unknown):Promise<T>{
 if(isHosted())return hostedAPI.api(url,body) as Promise<T>;
 let response:Response,data;
 if(/^\/projects\/[^/]+\/plan$/.test(url))({response,result:data}=await sendAI('fluxini',url,body,{fetchImpl:send}));
 else{response=await send('/api'+url,body===undefined?{method:'GET'}:{method:'POST',body:JSON.stringify(body)});data=await response.json();}
 if(!response.ok)throw new Error(data.error||'The operation failed.');return data as T;
}
