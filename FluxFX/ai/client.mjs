// The page's side of the model worker. Nothing is downloaded until load() or a step is called.
export function createModelClient({url='./ai-worker.js',make=()=>new Worker(url,{type:'module'})}={}){
  let worker=null,next=1;const waiting=new Map();
  function connect(){
    if(worker)return worker;worker=make();
    worker.onmessage=({data})=>{const w=waiting.get(data.id);if(!w)return;if(data.progress!==undefined){w.onProgress?.(data.progress);return;}waiting.delete(data.id);if(data.error)w.reject(Object.assign(Error(data.error),{cancelled:!!data.cancelled}));else w.resolve(data.result);};
    worker.onerror=()=>{const all=[...waiting.values()];waiting.clear();worker?.terminate();worker=null;all.forEach(w=>w.reject(Error('The AI tools stopped working. Try again, or reload this page.')));};
    return worker;
  }
  function ask(step,input={},{onProgress,signal,transfer=[]}={}){
    return new Promise((resolve,reject)=>{
      if(signal?.aborted)return reject(Object.assign(Error('Cancelled.'),{cancelled:true}));
      const id=next++;waiting.set(id,{resolve,reject,onProgress});signal?.addEventListener('abort',()=>worker?.postMessage({cancel:id}),{once:true});
      try{connect().postMessage({id,step,...input},transfer);}catch(e){waiting.delete(id);reject(Error('The AI tools could not start in this browser.'));}
    });
  }
  return{status:job=>ask('status',{job}),load:(job,options)=>ask('load',{job},options),ask,forget:()=>ask('forget')};
}
