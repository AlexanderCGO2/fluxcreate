// The page's side of the model worker. Nothing is downloaded until load() or a step is called.
// `allowed` may refuse by throwing, before any worker starts. Deleting downloads is always allowed.
export function createModelClient({url='./ai-worker.js',make=()=>new Worker(url,{type:'module'}),allowed}={}){
  let worker=null,next=1;const waiting=new Map();
  function connect(){
    if(worker)return worker;worker=make();
    worker.onmessage=({data})=>{const w=waiting.get(data.id);if(!w)return;if(data.progress!==undefined){w.onProgress?.(data.progress);return;}waiting.delete(data.id);if(data.error)w.reject(Object.assign(Error(data.error),{cancelled:!!data.cancelled}));else w.resolve(data.result);};
    worker.onerror=()=>{const all=[...waiting.values()];waiting.clear();worker?.terminate();worker=null;all.forEach(w=>w.reject(Error('The AI tools stopped working. Try again, or reload this page.')));};
    return worker;
  }
  function send(step,input={},{onProgress,signal,transfer=[]}={}){
    return new Promise((resolve,reject)=>{
      if(signal?.aborted)return reject(Object.assign(Error('Cancelled.'),{cancelled:true}));
      const id=next++;waiting.set(id,{resolve,reject,onProgress});signal?.addEventListener('abort',()=>worker?.postMessage({cancel:id}),{once:true});
      try{connect().postMessage({id,step,...input},transfer);}catch(e){waiting.delete(id);reject(Error('The AI tools could not start in this browser.'));}
    });
  }
  const ask=allowed?async(...work)=>{await allowed();return send(...work);}:send;
  // For when AI is turned off: ends whatever is running. An idle worker stays, with the picture it already studied.
  function stop(){if(!waiting.size)return;const all=[...waiting.values()];waiting.clear();worker?.terminate();worker=null;all.forEach(w=>w.reject(Object.assign(Error('AI was turned off, so this stopped. What was finished is kept.'),{cancelled:true})));}
  return{status:job=>ask('status',{job}),load:(job,options)=>ask('load',{job},options),ask,stop,forget:()=>send('forget')};
}
