import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowUp,Brush,Check,ExternalLink,Eye,RotateCcw,Square,X} from 'lucide-react';
import {RoutingProvenance} from '../../FluxCreate/shared/RoutingProvenance.jsx';
import {subscribeConnectionChanges} from '../../FluxCreate/shared/connection-events.mjs';
import {decodeMcpAsset} from '../../FluxCreate/shared/ai-context.mjs';
import {appURL} from '../../FluxCreate/shared/registry.mjs';
import {MODES,checkVideo,costWords,modelsFor,keepsShape,newRequest,readCatalog,readMotions,send,writeMotions} from './ai-calls.mjs';
import {directionsFor,strengthsOf,takesOn} from './directions.mjs';
import {defaultGrow,finishRepair,prepareRepair,sentPictures} from './repair-studio.mjs';
import {repairPrompt} from './repair.mjs';
import {drawProject,finishedCanvas} from './renderer.mjs';
import {getAIContext,newLayer} from './model.mjs';
import {when} from './RepairList.jsx';
import './direction.css';

const PLACEHOLDER={change:'Say what should change, in your own words',repair:'What should be there instead? Leave empty to just remove it',picture:'Describe the picture you have in mind',motion:'Describe what moves, and how the camera moves',ask:'Ask about this design'};
const VERB={change:'Propose',repair:'Repair',picture:'Make',motion:'Start',ask:'Ask'};
const WORKING={change:'Preparing a proposal…',repair:'Making new pixels for the marked area…',picture:'Making the picture…',motion:'Handing the photo over…',ask:'Reading the design…'};

// Small pictures use layer names of their own, so they never disturb what the main canvas has prepared.
function Thumb({project,label}){
  const ref=useRef();
  useEffect(()=>{let live=true;const f=Math.min(1,264/Math.max(project.width,project.height)),small={...project,layers:project.layers.map(l=>({...l,id:'thumb-'+l.id}))},draw=()=>{if(live&&ref.current)drawProject(ref.current,small,{rasterSize:{width:Math.max(1,Math.round(project.width*f)),height:Math.max(1,Math.round(project.height*f))},onLoad:draw,onEffectsError:()=>{}});},timer=setTimeout(draw,0);return()=>{live=false;clearTimeout(timer);};},[project]);
  return <canvas ref={ref} role="img" aria-label={label}/>;
}
async function smallPhoto(layer,edge,limit){const c=await finishedCanvas(layer,edge),flat=document.createElement('canvas');try{flat.width=c.width;flat.height=c.height;const x=flat.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(c,0,0);for(const q of [.92,.85,.75,.6,.45]){const src=flat.toDataURL('image/jpeg',q);if(src.length<=limit)return src;}throw Error('This photo is too detailed to send. Make the layer smaller or simpler first.');}finally{c.width=c.height=flat.width=flat.height=1;}}

/** The one place for AI in FluxFoto. It says what it will affect, what leaves this computer and what that may cost. The person decides. */
export function DirectionBar({adapter,project,layers,selection,feather,disabledReason,onTrial,onKeep,onMark,onClearMark,onError}){
  const [mode,setMode]=useState('change'),[text,setText]=useState(''),[catalog,setCatalog]=useState(null),[problem,setProblem]=useState(''),[modelId,setModelId]=useState(''),[busy,setBusy]=useState(''),[review,setReview]=useState(null),[choice,setChoice]=useState(''),[hidden,setHidden]=useState(false),[grow,setGrow]=useState(null),[ready,setReady]=useState(null),[fromPhoto,setFromPhoto]=useState(false),[duration,setDuration]=useState(''),[wide,setWide]=useState('layers'),[motions,setMotions]=useState(readMotions),[waiting,setWaiting]=useState(null),[note,setNote]=useState('');
  const input=useRef(null),control=useRef(null),alive=useRef(true),opening=useRef(null),live=useRef();live.current={project,layers,adapter};
  const one=layers.length===1?layers[0]:null,photo=one?.type==='image'&&one.src&&!one.scene?one:null,locked=layers.filter(l=>l.locked),usePhoto=fromPhoto&&!!photo;
  const models=modelsFor(mode,catalog,usePhoto,photo),model=models.find(m=>m.id===modelId)||models[0],planned=mode==='change'||mode==='ask',status=catalog?.status,planner=planned?catalog?.models?.find(m=>m.id===status?.model):null;
  const scope=layers.length&&wide==='layers'?'selection':'composition',stale=!!review?.base&&review.base!==project,options=review?.options||[],chosen=options.find(o=>o.id===choice);

  const load=()=>{if(catalog||opening.current)return;const c=new AbortController();opening.current=c;setProblem('');readCatalog(c.signal).then(found=>{if(alive.current&&opening.current===c)setCatalog(found);}).catch(e=>{if(alive.current&&opening.current===c&&!c.signal.aborted)setProblem(e.message);}).finally(()=>{if(opening.current===c)opening.current=null;});};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;opening.current?.abort();opening.current=null;control.current?.abort();};},[]);
  useEffect(()=>subscribeConnectionChanges(()=>{opening.current?.abort();opening.current=null;setCatalog(null);setNote('Your AI connection changed.');},{focus:false}),[]);
  useEffect(()=>{const key=e=>{if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!e.target.isContentEditable&&!document.querySelector('[aria-modal=true]')){e.preventDefault();input.current?.focus();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
  // The canvas shows the choice in hand. It is only a preview until the person keeps it.
  useEffect(()=>{onTrial(chosen&&!stale&&!hidden?{base:review.base,project:chosen.project}:null);},[chosen,stale,hidden]);
  const show=(next,first)=>{setReview(next);setChoice(first??'');setHidden(false);setNote('');};
  const drop=()=>show(null);
  // Free variations end quietly when the canvas moves on. A paid result stays visible until the person dismisses it.
  useEffect(()=>{if(stale&&review.free)drop();},[stale]);

  // Before a repair is sent, show exactly which part of the photo would leave this computer.
  const marking=mode==='repair'&&photo&&!photo.locked&&selection&&!review;
  useEffect(()=>{setReady(null);if(!marking)return;let current=true;const timer=setTimeout(async()=>{try{const job=await prepareRepair(photo,selection,grow===null?{}:{grow});if(!current)return;const sent=sentPictures(job,{mask:!!model?.imageEdit?.mask});if(current)setReady({job,sent});}catch(e){if(current)setReady({error:e.message});}},220);return()=>{current=false;clearTimeout(timer);};},[marking,photo?.id,photo?.src,photo?.repairs,photo?.x,photo?.y,photo?.width,photo?.height,photo?.rotation,selection,grow,model?.id]);

  const running=motions.some(j=>j.state==='pending');
  const saveMotions=change=>setMotions(list=>{const next=change(list);if(!writeMotions(next))onError('This device could not store the video job. Keep the FluxLab link open.');return next;});
  useEffect(()=>{if(!running)return;let stopped=false,timer;const c=new AbortController(),look=async()=>{for(const job of readMotions().filter(j=>j.state==='pending')){try{const now=await checkVideo(job.ticket,c.signal);if(stopped)return;if(now.status!=='pending')saveMotions(list=>list.map(j=>j.ticket===job.ticket?{...j,state:now.status==='completed'?'ready':'failed',...(now.error?{error:String(now.error).slice(0,300)}:{})}:j));}catch{/* The job keeps running at the provider. Look again later. */}if(stopped)return;}timer=setTimeout(look,15000);};timer=setTimeout(look,6000);return()=>{stopped=true;clearTimeout(timer);c.abort();};},[running]);

  const run=async(request,finish)=>{
    const c=new AbortController();control.current?.abort();control.current=c;setBusy(mode);setWaiting(null);setNote('');
    let answer;try{answer=await send(request,c.signal);}
    catch(e){if(!alive.current||control.current!==c)return;setBusy('');control.current=null;const refused=e.outcome==='rejected';if(refused)setNote(e.message);else{setWaiting({request,finish});setNote(c.signal.aborted?'You stopped waiting. The request may still finish and be charged.':`${e.message} It may still have been charged.`);}return;}
    if(!alive.current||control.current!==c)return;
    try{await finish(answer);setText('');}catch(e){if(alive.current&&control.current===c){onError(e.message);setWaiting({request,finish});setNote('The answer arrived but could not be used. It is kept in your FluxLab history for seven days.');}}finally{if(alive.current&&control.current===c){control.current=null;setBusy('');}}
  };
  const wish=text.trim();
  const start=async()=>{
    if(busy||problemToSend)return;drop();const base=live.current.project;
    try{
      if(planned){
        const context=adapter.getContext(),payload=adapter.buildRequest({intent:wish,mode:mode==='ask'?'explain':'edit',scope,context});
        await run(newRequest('fluxcreate_edit',{request:payload}),answer=>{const result=answer.structuredContent;if(!result)throw Error('The planner returned no proposal.');if(mode==='ask'){show({title:result.summary,text:result.explanation,record:result.aiRecord,routing:result.routing});return;}if(!result.commands.length){show({title:result.summary,text:result.explanation||'It suggests no changes.',record:result.aiRecord,routing:result.routing});return;}if(live.current.project!==base)throw Error('The canvas changed while the proposal was being prepared.');const after=live.current.adapter.previewProposal(result,{context,scope});show({title:result.summary,text:result.explanation,base,options:strengthsOf(base,after),record:result.aiRecord,routing:result.routing,done:'Changes kept. Undo restores the design.'},'strength/As asked');});
      }else if(mode==='repair'){
        const {job,sent}=ready,marked=!sent.mask,args={model:model.id,prompt:repairPrompt(wish,{marked}),referenceImage:sent.image,...(sent.mask?{mask:sent.mask}:{})},request=newRequest('fluxlab_image_edit',args);
        await run(request,async answer=>{const asset=decodeMcpAsset(answer),record=asset.aiRecord,now=live.current.project,layer=now.layers.find(l=>l.id===job.layer.id);if(!layer||layer.locked||layer.src!==job.layer.src||JSON.stringify(layer.repairs)!==JSON.stringify(job.layer.repairs))throw Error('The photo changed while it was being repaired. Your photo is as you left it.');
          const {repairs,check,warnings}=await finishRepair({...job,layer},asset.images[0],{request:wish,model:record?.model||asset.model,gateway:record?.gateway||'',createdAt:record?.createdAt||new Date().toISOString(),approvedAt:record?.approval?.at||request.approvedAt});if(live.current.project!==now)throw Error('The photo changed while it was being repaired.');
          show({title:'Does the repair hold up?',repair:true,checked:`Checked: all ${(check.compared-job.alpha.reduce((n,v)=>n+(v?1:0),0)).toLocaleString('en-US')} pixels outside the area are identical to your photo.`,base:now,options:[{id:'repair',name:'Repair',project:{...now,layers:now.layers.map(l=>l.id===layer.id?{...l,repairs}:l)}}],warnings,record,routing:asset.routing,done:'Repair kept as its own piece. The original photo is untouched underneath.',after:onClearMark},'repair');});
      }else if(mode==='picture'){
        const reference=usePhoto?await smallPhoto(photo,2048,3400000):null;
        await run(newRequest(reference?'fluxlab_image_edit':'fluxlab_generate',reference?{model:model.id,prompt:wish,referenceImage:reference}:{kind:'image',model:model.id,prompt:wish}),async answer=>{const asset=decodeMcpAsset(answer),im=asset.images[0],image=new Image();image.src=im.src;await image.decode();const now=live.current.project,f=Math.min(1,now.width*.85/im.width,now.height*.85/im.height),width=im.width*f,height=im.height*f,l=newLayer('image',{name:wish.slice(0,60)||'AI picture',src:im.src,width,height,x:(now.width-width)/2,y:(now.height-height)/2});show({title:reference?'A new picture made from your photo':'Your new picture',text:'Keeping it adds a new layer. Everything already on the canvas stays as it is.',base:now,options:[{id:'picture',name:'Picture',project:{...now,layers:[l,...now.layers]}}],record:asset.aiRecord,routing:asset.routing,insert:l.id,done:'Added as a new layer.'},'picture');});
      }else{
        const image=await smallPhoto(photo,1280,220000),name=photo.name;
        await run(newRequest('fluxlab_video_start',{kind:'video',model:model.id,prompt:wish,image,...(duration?{duration:Number(duration)}:{})}),answer=>{const {ticket}=answer.structuredContent||{};if(!ticket)throw Error('FluxLab returned no video job.');saveMotions(list=>[{ticket,name,wish:wish.slice(0,120),model:model.id,startedAt:new Date().toISOString(),state:'pending'},...list.filter(j=>j.ticket!==ticket)]);setNote('The video is being made. You can keep working or close this page.');});
      }
    }catch(e){onError(e.message);}
  };
  const keep=()=>{if(!chosen||stale)return;const {done,insert,after}=review;if(onKeep(chosen.project,{insert,done})===false)return;setReview(null);setChoice('');after?.();};
  const explore=id=>{try{const {project:base}=live.current,label=directions.find(d=>d.id===id).label;show({title:`${label}: three different takes`,text:'Made on this computer, free of charge. In no particular order.',base,free:true,options:takesOn(base,photo.id,id),done:`${label} kept. You can change every setting under Effects.`});}catch(e){onError(e.message);}};
  const pick=next=>{setMode(next);setModelId('');setNote('');if(review?.free)drop();load();if(next!=='repair')input.current?.focus();};

  const directions=useMemo(()=>photo?directionsFor(photo,project):[],[photo,project]);
  const affects=mode==='repair'?photo?selection?`the marked area of ${photo.name}`:photo.name:'no photo yet':mode==='motion'?photo?`a new video from ${photo.name}`:'no photo yet':mode==='picture'?usePhoto?`a new layer, made from ${photo.name}`:'a new layer':mode==='ask'?(scope==='selection'?one?one.name:`${layers.length} layers`:'the whole canvas')+', nothing changes':scope==='selection'?one?one.name:`${layers.length} layers`:'the whole canvas';
  const size=useMemo(()=>planned&&catalog?JSON.stringify(getAIContext(project,{selection:layers.map(l=>l.id),scope})).length:0,[planned,!!catalog,project,scope]);
  const cost=catalog&&(planned||model)?costWords(mode,model,{duration:duration?Number(duration):undefined,planner,promptLength:planned?14000+size+wish.length:wish.length}):null;
  const problemToSend=disabledReason||(problem?problem:!catalog?'Connecting…':!status?.available?status?.reason||'AI is not connected.':!planned&&!model?'No model in the live catalog can do this right now.'
    :mode==='change'&&scope==='selection'&&locked.length?`${locked.length===1?locked[0].name:`${locked.length} layers`} ${locked.length===1?'is':'are'} locked. Locked means locked, so unlock first.`
    :mode==='repair'?(!photo?'Choose one photo first.':photo.locked?`${photo.name} is locked. Unlock it to repair it.`:!selection?'Mark what should go first.':ready?.error||(!ready?'Looking at the marked area…':''))
    :mode==='motion'&&!photo?'Choose one photo first.':mode==='motion'&&model?.video&&wish.length>model.video.maxPromptChars?`This model takes at most ${model.video.maxPromptChars} characters.`:!wish?'Write what you have in mind.':'');
  const leaves={change:'your words and the layer settings. No pictures.',ask:'your words and the layer settings. No pictures.',repair:'your words and the part of the photo shown here.',picture:usePhoto?`your words and a copy of ${photo.name}.`:'your words. No pictures.',motion:photo?`your words and a small copy of ${photo.name}.`:'your words and a small copy of the photo.'}[mode];
  const via=planned?status?.model:model?.name||model?.id,record=review?.record,open=!!review||!!busy||!!waiting;

  return <section className="direction" aria-label="Direction bar" onFocus={load} onKeyDown={e=>{if(!e.ctrlKey&&!e.metaKey&&(e.key!=='/'||e.target===input.current))e.stopPropagation();}}>
    {(open||note)&&<div className="direction-tray" aria-live="polite">
      {busy?<div className="direction-line"><p className="busy">{WORKING[busy]}</p><button type="button" onClick={()=>control.current?.abort()}><Square size={13}/>Stop waiting</button></div>
      :waiting?<div className="direction-line"><p>{note}</p><button type="button" onClick={()=>run(waiting.request,waiting.finish)}><RotateCcw size={13}/>Check again, no new charge</button><button type="button" onClick={()=>{setWaiting(null);setNote('');}}>Dismiss</button></div>
      :review?<><header><div><h3>{review.title}</h3>{review.text&&<p>{review.text}</p>}{review.checked&&<p className="direction-checked"><Check size={14}/>{review.checked}</p>}{review.warnings?.map(w=><p key={w} className="direction-warning">{w}</p>)}</div>
          {record?<small>{record.model} · {when(record.createdAt)}{record.approval&&` · approved by you ${when(record.approval.at)}`}</small>:<RoutingProvenance routing={review.routing} className="direction-source"/>}</header>
        {options.length>1&&<div className="direction-options" role="group" aria-label="Variations">{options.map(o=><button type="button" key={o.id} aria-pressed={choice===o.id} disabled={stale} onClick={()=>{setChoice(choice===o.id&&review.free?'':o.id);setHidden(false);}}><Thumb project={o.project} label={`Preview: ${o.name}`}/><strong>{o.name}</strong>{o.says&&<span>{o.says}</span>}</button>)}</div>}
        {stale&&<p className="direction-warning">The canvas changed, so this no longer fits. Undo your change to use it, or start again.</p>}
        <div className="direction-line">{options.length>0&&<><button type="button" className="direction-main" disabled={!chosen||stale} onClick={keep}><Check size={14}/>Keep{chosen&&options.length>1?` “${chosen.name}”`:''}</button><button type="button" aria-pressed={hidden} disabled={!chosen||stale} onClick={()=>setHidden(!hidden)}><Eye size={14}/>Show before</button></>}
          {review.repair&&<button type="button" onClick={()=>{drop();onMark();}}><Brush size={14}/>Mark again</button>}<button type="button" onClick={drop}><X size={14}/>{options.length?'Refuse':'Close'}</button></div></>
      :<div className="direction-line"><p>{note}</p><button type="button" onClick={()=>setNote('')}>Dismiss</button></div>}
    </div>}
    <div className="direction-top"><div role="group" aria-label="What to do" className="direction-modes">{MODES.map(([id,label])=><button type="button" key={id} aria-pressed={mode===id} disabled={!!busy} onClick={()=>pick(id)}>{label}</button>)}</div>
      <p className="direction-affects">Affects <strong>{affects}</strong>{planned&&layers.length>0&&<button type="button" disabled={!!busy} onClick={()=>setWide(wide==='layers'?'canvas':'layers')}>{scope==='selection'?'Use whole canvas':'Use selected only'}</button>}</p></div>
    {mode==='change'&&directions.length>0&&!review&&!busy&&!wish&&<div className="direction-free" role="group" aria-label="Free variations"><span>Try a direction, free:</span>{directions.map(d=><button type="button" key={d.id} disabled={!!disabledReason} onClick={()=>explore(d.id)}>{d.label}</button>)}</div>}
    {mode==='repair'&&photo&&!photo.locked&&!review&&!busy&&<div className="direction-repair"><figure>{ready?.sent&&<img src={ready.sent.image} alt="The part of your photo that would be sent"/>}</figure><button type="button" onClick={onMark}><Brush size={14}/>{selection?'Change the mark':'Brush over what should go'}</button>
      {selection&&<label>Room around it<input type="range" min="0" max="64" value={grow??ready?.job?.grow??defaultGrow(photo)} aria-label="Room around the marked area in pixels" onChange={e=>setGrow(e.target.valueAsNumber)}/><output>{grow??ready?.job?.grow??''} px</output></label>}{selection&&feather>0&&<small>Feather is not used here.</small>}</div>}
    <form className="direction-ask" onSubmit={e=>{e.preventDefault();start();}}>
      <textarea ref={input} rows={1} aria-label="Your direction" placeholder={PLACEHOLDER[mode]} maxLength={2000} value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();start();}}}/>
      <button type="submit" className="direction-main" disabled={!!busy||!!problemToSend} aria-describedby="direction-terms"><ArrowUp size={15}/>{VERB[mode]}{cost&&!problemToSend?<span> · {cost.short}</span>:null}</button>
    </form>
    <div className="direction-terms" id="direction-terms">{catalog||problem?<>{(wish||mode!=='change')&&(problemToSend&&problemToSend!=='Write what you have in mind.')?<p role="status" className="direction-problem">{problemToSend}</p>
      :status?.available&&(planned||model)&&<p>Leaves this computer: {leaves} Goes to {via||'your model'} through {status.provider||'your AI account'}. {cost?.long}{mode==='motion'?`${keepsShape(model,photo)===false?` This model only makes ${model.video.aspectRatios.join(' or ')} video, so it may add black bars around your photo.`:''} If a real person is in the photo, make sure they agree to being animated.`:''}</p>}</>:<p>Nothing is sent until you press {VERB[mode]}. Press / to write from anywhere.</p>}
      <div className="direction-settings">{!planned&&models.length>0&&<label>Model<select aria-label="AI model" value={model?.id||''} disabled={!!busy} onChange={e=>setModelId(e.target.value)}>{models.map(m=><option key={m.id} value={m.id}>{m.name||m.id}</option>)}</select></label>}
        {mode==='picture'&&photo&&<label><input type="checkbox" checked={fromPhoto} disabled={!!busy} onChange={e=>{setFromPhoto(e.target.checked);setModelId('');}}/>Start from {photo.name}</label>}
        {mode==='motion'&&model?.video?.durations?.length>0&&<label>Length<select aria-label="Video length" value={duration} onChange={e=>setDuration(e.target.value)}><option value="">Model default</option>{model.video.durations.map(d=><option key={d} value={d}>{d} seconds</option>)}</select></label>}</div></div>
    {mode==='motion'&&motions.length>0&&<ul className="direction-motions" aria-label="Videos from your photos">{motions.map(j=><li key={j.ticket}><span><strong>{j.name}</strong> {j.wish}</span><small>{j.state==='pending'?`In progress since ${when(j.startedAt)}`:j.state==='ready'?`Ready · ${j.model}`:`Did not finish. ${j.error||''}`}</small>{j.state!=='failed'&&<a href={appURL('fluxlab')+'#video='+encodeURIComponent(j.ticket)} target="_blank" rel="noreferrer">{j.state==='ready'?'Watch in FluxLab':'Open in FluxLab'}<ExternalLink size={12}/></a>}<button type="button" aria-label={`Remove ${j.name} from this list`} onClick={()=>saveMotions(list=>list.filter(o=>o.ticket!==j.ticket))}><X size={13}/></button></li>)}</ul>}
  </section>;
}
