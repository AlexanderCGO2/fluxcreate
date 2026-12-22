/**
 * The record that states how an AI result was made. It is written into files
 * that people share, so it never holds a prompt, a price, a name or an email.
 */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
// Control characters are not allowed in the XML part of a media file.
const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]/.test(value)&&value.isWellFormed()?value.trim():'';
const date=value=>typeof value==='string'&&value.length<=40&&/^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():'';

/** Return the known fields only, or null when the model or the date is missing. */
export function validateAIRecord(raw){
 if(!plain(raw)||raw.version!==1)return null;
 const model=text(raw.model,250),createdAt=date(raw.createdAt);if(!model||!createdAt)return null;
 const provider=text(raw.provider,200),gateway=text(raw.gateway,200),at=raw.approval?.kind==='person'&&raw.approval.scope==='one-request'?date(raw.approval.at):'';
 return {version:1,model,...(provider?{provider}:{}),...(gateway?{gateway}:{}),operation:raw.operation==='edit'?'edit':'generate',createdAt,...(typeof raw.requestId==='string'&&UUID.test(raw.requestId)?{requestId:raw.requestId.toLowerCase()}:{}),
  // A missing approval stays missing. It is never inferred from the date.
  ...(at?{approval:{kind:'person',at,scope:'one-request'}}:{})};
}

export const CREDENTIAL_STATUSES=['signed','labelled','provider','unmarked'];
export const CREDENTIAL_REASONS=['no-record','text','format','too-large','existing-metadata','not-configured','signing-unavailable','signing-failed','failed'];
/** Read the marking outcome that the server attached to a result. */
export function validateCredentials(raw){
 if(!plain(raw)||raw.version!==1||!CREDENTIAL_STATUSES.includes(raw.status))return null;
 return {version:1,status:raw.status,...(raw.status==='signed'&&raw.timestamped===true?{timestamped:true}:{}),...(CREDENTIAL_REASONS.includes(raw.reason)?{reason:raw.reason}:{})};
}

/** A video is not JSON, so its outcome travels in this response header. */
export const CREDENTIALS_HEADER='X-Flux-Credentials';
export function readCredentialsHeader(headers){try{return validateCredentials(JSON.parse(headers.get(CREDENTIALS_HEADER)));}catch{return null;}}

/** Plain sentences for the person. They describe the file and claim no legal compliance. */
export function describeCredentials(credentials){
 const value=validateCredentials(credentials);if(!value)return 'No AI label was recorded for this file.';
 if(value.status==='signed')return 'This file carries signed Content Credentials that say it was made with AI.';
 if(value.status==='labelled')return 'This file carries an AI label, but the label is not signed.';
 if(value.status==='provider')return 'This file carries the Content Credentials of the AI provider.';
 return {text:'Plain text cannot carry an AI label.',format:'This file type cannot carry an AI label yet.','too-large':'This file has no AI label because the labelled file would be too large.'}[value.reason]||'This file has no AI label.';
}
