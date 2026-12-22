import {validateAIRecord} from '../../shared/ai-record.mjs';
import {addLabel,hasCredentials,canLabel,digitalSourceType,LabelError} from './xmp.mjs';
import {readSigningConfig,signMedia} from './signer.mjs';

// Hosted JSON answers stop at 4 MiB. A stored result travels with its job details, so leave room for them.
const RESPONSE_BYTES=4*1024*1024-128*1024,VIDEO_BYTES=64*1024*1024;
const outcome=(status,reason,timestamped)=>({version:1,status,...(timestamped?{timestamped:true}:{}),...(reason?{reason}:{})});

/**
 * Mark AI media with a signed manifest and an IPTC label. Every ordinary problem
 * returns the untouched file and a reason, because the result is already paid for.
 */
export function createCredentialService({env=process.env,loadLibrary=()=>import('@contentauth/c2pa-node'),warn=message=>console.warn(message)}={}){
 let config,library;const warned=new Set(),warnOnce=message=>{if(!warned.has(message)){warned.add(message);warn(message);}};
 async function signing(){
  if(config===undefined)try{config=readSigningConfig(env);}catch{config=false;warnOnce('Content Credentials: the signing certificate or key could not be read.');}
  if(!config)return {reason:config===null?'not-configured':'signing-failed'};
  library??=loadLibrary().catch(()=>null);const loaded=await library;
  if(!loaded){warnOnce('Content Credentials: the signing library is not available on this computer.');return {reason:'signing-unavailable'};}
  return {config,library:loaded};
 }
 async function mark(source,mimeType,rawRecord){
  const bytes=Buffer.from(source.buffer??source,source.byteOffset??0,source.byteLength),record=validateAIRecord(rawRecord),keep=(status,reason)=>({bytes,credentials:outcome(status,reason)});
  if(!record)return keep('unmarked','no-record');if(!canLabel(mimeType))return keep('unmarked','format');
  const existing=hasCredentials(bytes),signer=await signing();
  let labelled=bytes,labelReason='';
  try{labelled=addLabel(bytes,mimeType,record);}catch(error){labelReason=error instanceof LabelError?error.reason:'format';}
  if(signer.config)try{const signed=await signMedia({bytes:labelled,original:existing?bytes:null,mimeType,record,...signer});return {bytes:signed.bytes,credentials:outcome('signed','',signed.timestamped)};}
  catch{warnOnce('Content Credentials: a file could not be signed.');signer.reason='signing-failed';}
  // Without a signature, any change would break the provider's own credentials.
  if(existing)return keep('provider',signer.reason);
  if(labelReason==='existing-metadata'&&bytes.includes(digitalSourceType(record)))return keep('labelled',signer.reason);
  return labelReason?keep('unmarked',labelReason):{bytes:labelled,credentials:outcome('labelled',signer.reason)};
 }
 async function markResult(result){
  if(!validateAIRecord(result?.aiRecord))return {...result,credentials:outcome('unmarked','no-record')};
  const field=result.kind==='image'?'images':result.kind==='audio'?'audios':null,items=field&&result[field];
  if(!items?.length)return {...result,credentials:outcome('unmarked',result.kind==='text'?'text':'format')};
  const marked=[],outcomes=[];
  for(const item of items){
   const prefix=`data:${item.mimeType};base64,`;if(typeof item.src!=='string'||!item.src.startsWith(prefix)){marked.push(item);outcomes.push(outcome('unmarked','format'));continue;}
   const done=await mark(Buffer.from(item.src.slice(prefix.length),'base64'),item.mimeType,result.aiRecord);marked.push({...item,src:prefix+done.bytes.toString('base64')});outcomes.push(done.credentials);
  }
  // Report the weakest file, so one missing label is never hidden by the others.
  const order=['unmarked','labelled','provider','signed'],weakest=outcomes.sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status))[0],next={...result,[field]:marked,credentials:weakest};
  return Buffer.byteLength(JSON.stringify(next))>RESPONSE_BYTES?{...result,credentials:outcome('unmarked','too-large')}:next;
 }
 /** Read a bounded video, mark it, and return it in one piece. */
 async function markVideo({body,mimeType},aiRecord){
  let bytes=body;if(!(body instanceof Uint8Array)){const parts=[];let size=0;for await(const part of body){size+=part.byteLength;if(size>VIDEO_BYTES)throw Error('The video exceeds the download limit.');parts.push(part);}bytes=Buffer.concat(parts,size);}
  let done=await mark(bytes,mimeType,aiRecord);if(done.bytes.length>VIDEO_BYTES)done={bytes,credentials:outcome('unmarked','too-large')};
  return {body:done.bytes,mimeType,length:done.bytes.length,credentials:done.credentials};
 }
 return {markResult,markVideo};
}
const shared=createCredentialService();
export const markResult=result=>shared.markResult(result);
export const markVideo=(content,aiRecord)=>shared.markVideo(content,aiRecord);
