// Keeps model files on this device, so they are downloaded once and then work without a connection.
const NAME='fluxcreate-models-v1';
const hex=buffer=>Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
const keyFor=(file,base)=>{const url=new URL(file.url,base);url.searchParams.set('v',file.sha256);return url.href;};
export function createStore({base,fetcher=fetch,caches:shelf=globalThis.caches,digest=data=>crypto.subtle.digest('SHA-256',data)}){
  const open=async()=>{try{return await shelf?.open(NAME)??null;}catch{return null;}};
  async function has(file){const cache=await open();return!!await cache?.match(keyFor(file,base));}
  async function get(file,{onBytes=()=>{},signal}={}){
    const cache=await open(),key=keyFor(file,base),kept=await cache?.match(key);
    if(kept){const data=await kept.arrayBuffer();if(!file.bytes||data.byteLength===file.bytes)return data;await cache.delete(key);}
    let reply;try{reply=await fetcher(new URL(file.url,base).href,{signal,credentials:'omit',referrerPolicy:'no-referrer'});}catch(e){if(signal?.aborted)throw e;throw Error('The model could not be downloaded. Check your connection and try again.');}
    if(!reply.ok)throw Error(`The model could not be downloaded (${reply.status}). Try again later.`);
    const chunks=[];let size=0;const reader=reply.body.getReader();
    try{for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;if(file.bytes&&size>file.bytes)throw Error('damaged');onBytes(value.length);}}
    catch(e){reader.cancel().catch(()=>{});if(signal?.aborted)throw e;throw Error(e.message==='damaged'?'The model file is not the expected one, so it was not used.':'The download stopped early. Try again.');}
    const data=new Uint8Array(size);let at=0;for(const c of chunks){data.set(c,at);at+=c.length;}
    if(file.bytes&&size!==file.bytes)throw Error('The download stopped early. Try again.');
    if(file.sha256&&hex(await digest(data))!==file.sha256)throw Error('The model file is not the expected one, so it was not used.');
    // Without room to keep it, the model still works until the page closes.
    try{await cache?.put(key,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}));}catch{}
    return data.buffer;
  }
  return{has,get,clear:async()=>{try{await shelf?.delete(NAME);}catch{}}};
}
