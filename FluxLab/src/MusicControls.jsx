import React,{useEffect,useRef,useState} from 'react';
import {GenerationModes} from './GenerationModes.jsx';
import {Music2,LoaderCircle,RefreshCw,ArrowDownToLine,Save,Send} from 'lucide-react';
import {request} from './client.mjs';
import {awaitRequest,answerIsUnknown,holdRequest} from './requests.mjs';
import {materializeAudioResult} from './audio.mjs';
import {validateResult,saveResult,readResult} from './library.mjs';
import {AudioPreview} from './VideoJobs.jsx';
import {RecipePanel} from './RecipePanel.jsx';
import {validateRecipe} from './recipes.mjs';
import {MUSIC_MODEL,EMPTY_MUSIC_DRAFT,readMusicWorkspace,saveMusicDraft,beginMusicJob,settleMusicJob,clearMusicJob,validateMusicDraft} from './music-jobs.mjs';
import {download} from '../../FluxCreate/shared/browser.mjs';
import {sendLabResult} from '../../FluxCreate/shared/asset-handoff.mjs';
import {subscribeConnectionChanges} from '../../FluxCreate/shared/connection-events.mjs';
import './music.css';

export function MusicControls({visible,onLibraryChange,incomingRecipe,onLoadOther,onSelectMode,navigationDisabled=false}){
 const[draft,setDraft]=useState({...EMPTY_MUSIC_DRAFT}),[record,setRecord]=useState(null),[ready,setReady]=useState(false),[status,setStatus]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[result,setResult]=useState(null),[saved,setSaved]=useState(false),[ack,setAck]=useState(false),[target,setTarget]=useState('fluximiere');
 const busyRef=useRef(''),controller=useRef(null),mounted=useRef(true),revision=useRef(null),dirty=useRef(false),loadVersion=useRef(0),statusVersion=useRef(0),root=useRef(null),recordRef=useRef(null),loadedMusicRecipe=useRef(null);
 function adopt(value,{restore=false}={}){recordRef.current=value;revision.current=value?.revision??null;setRecord(value);setAck(false);if(restore){setDraft(value?.draft||{...EMPTY_MUSIC_DRAFT});dirty.current=false;setResult(value?.job?.result||null);setSaved(false);}}
 async function connection(){const version=++statusVersion.current;try{const data=await request('/music/status');if(mounted.current&&version===statusVersion.current)setStatus(data);}catch(e){if(mounted.current&&version===statusVersion.current)setStatus({available:false,reason:e.message});}}
 async function load(){if(busyRef.current)return;if(result&&!saved&&recordRef.current?.job?.result?.id!==result.id){setError('This soundtrack could not be retained in browser storage. Save it to My library or download a copy before leaving; reloading saved music would discard it.');return;}const version=++loadVersion.current;try{const value=await readMusicWorkspace();if(!mounted.current||version!==loadVersion.current)return;adopt(value,{restore:true});setReady(true);setError('');}catch(e){if(mounted.current&&version===loadVersion.current){setReady(false);setError(e.message);}}}
 useEffect(()=>{mounted.current=true;load();connection();const unsubscribe=subscribeConnectionChanges(connection);return()=>{mounted.current=false;loadVersion.current++;statusVersion.current++;controller.current?.abort();unsubscribe();};},[]);
 useEffect(()=>{if(!result||saved||record?.job?.result?.id===result.id)return;const protect=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',protect);return()=>window.removeEventListener('beforeunload',protect);},[result,saved,record]);
 useEffect(()=>{if(!visible)root.current?.querySelectorAll('audio').forEach(audio=>audio.pause());},[visible]);
 useEffect(()=>{if(!incomingRecipe||!ready||loadedMusicRecipe.current===incomingRecipe)return;loadedMusicRecipe.current=incomingRecipe;loadRecipe(incomingRecipe.recipe);},[incomingRecipe,ready]);
 const job=record?.job,uncertain=job&&['submitting','uncertain'].includes(job.state),canGenerate=ready&&!busy&&!job&&status?.available&&draft.prompt.trim()&&Number.isInteger(draft.durationSeconds)&&draft.durationSeconds>=3&&draft.durationSeconds<=60;
 const models=[{id:MUSIC_MODEL,name:'ElevenLabs Music v2',capabilities:['music'],available:!!status?.available}];
 function change(patch){loadVersion.current++;dirty.current=true;setDraft(d=>({...d,...patch}));setNotice('');}
 function recipe(){return validateRecipe({version:1,input:{kind:'music',model:MUSIC_MODEL,...validateMusicDraft(draft)}});}
 function loadRecipe(raw){if(busyRef.current||!ready){setError('Wait until music storage is ready before loading a recipe.');return;}try{const r=validateRecipe(raw);if(r.input.kind!=='music'){onLoadOther(r);return;}change({prompt:r.input.prompt,durationSeconds:r.input.durationSeconds,instrumental:r.input.instrumental});setNotice('Music recipe loaded. Generate approves one new request.');}catch(e){setError(e.message);}}
 async function action(name,fn){if(busyRef.current)return;busyRef.current=name;setBusy(name);setError('');setNotice('');try{await fn();}catch(e){if(mounted.current)setError(e.message);}finally{busyRef.current='';if(mounted.current)setBusy('');}}
 async function saveDraft(){return action('draft',async()=>{const next=await saveMusicDraft(draft,revision.current);adopt(next);dirty.current=false;setNotice('Music draft saved in this browser. No generation started.');});}
 async function generate(){if(!canGenerate||busyRef.current)return;await action('generate',async()=>{
  const settings=recipe(),abort=new AbortController();controller.current=abort;let started;
  try{started=await beginMusicJob(draft,status.scopeId,revision.current);adopt(started);dirty.current=false;
   const sent=started.job;let raw;try{raw=await holdRequest(sent.requestId,()=>request('/music/generate',{...sent.input,requestId:sent.requestId,expectedConnectionScope:sent.connectionScope,job:{approvedAt:sent.createdAt}},{signal:abort.signal}));}
   catch(e){if(e.name==='AbortError'||!answerIsUnknown(e))throw e;const outcome=await awaitRequest({id:sent.requestId,createdAt:sent.createdAt},{ask:request,signal:abort.signal});if(!outcome.result)throw outcome.unavailable?e:Object.assign(Error(outcome.message),{outcome:outcome.state==='uncertain'?'uncertain':'rejected'});raw=outcome.result;}
   const output=validateResult({...await materializeAudioResult(raw,{signal:abort.signal}),recipe:settings});if(output.audios[0].duration>65)throw Error('The music output exceeds this studio’s duration limit.');
   if(mounted.current){setResult(output);setSaved(false);}
   const next=await settleMusicJob(started.job.requestId,'completed',output);if(mounted.current){adopt(next);setNotice('Music is ready and retained in this workspace. Save it to My library or download a copy.');}
  }catch(e){if(started){try{const next=await settleMusicJob(started.job.requestId,e.outcome==='rejected'?'failed':'uncertain');if(mounted.current)adopt(next);}catch{} }throw Error(e.name==='AbortError'?'Stopped waiting. Provider work may still complete and incur a charge. Resolve this request before generating again.':e.message);
  }finally{controller.current=null;}
 });}
 /** Read the record of a request already sent. This never composes again. */
 async function recover(pending){await action('recover',()=>holdRequest(pending.requestId,async()=>{
  const abort=new AbortController();controller.current=abort;const{model,...settings}=pending.input;
  try{const outcome=await awaitRequest({id:pending.requestId,createdAt:pending.createdAt},{ask:request,signal:abort.signal});
   if(!outcome.result){adopt(await settleMusicJob(pending.requestId,outcome.state==='uncertain'?'uncertain':'failed'));throw Error(outcome.message);}
   const output=validateResult({...await materializeAudioResult(outcome.result,{signal:abort.signal}),recipe:validateRecipe({version:1,input:{kind:'music',model,...settings}})}),next=await settleMusicJob(pending.requestId,'completed',output);
   if(mounted.current){setResult(output);setSaved(false);adopt(next);setNotice('Your music finished while you were away. Save it to My library or download a copy.');}
  }catch(e){if(e.name!=='AbortError')throw e;}finally{controller.current=null;}
 }));}
 const checked=useRef(false);useEffect(()=>{if(!ready||checked.current)return;checked.current=true;if(uncertain)recover(job);},[ready]);
 async function save(){if(!result)return;await action('save',async()=>{let existing;try{existing=await readResult(result.id);}catch{}if(existing){if(existing.model!==result.model||existing.prompt!==result.prompt||existing.createdAt!==result.createdAt)throw Error('A different result already uses this identifier. Download your music to preserve it.');}else await saveResult(result);setSaved(true);await onLibraryChange();setNotice('Music saved in My library.');});}
 async function clear(){if(uncertain&&!ack)return;await action('clear',async()=>{if(result&&!saved)throw Error('Save this result to My library before starting a new request.');const next=await clearMusicJob(revision.current);adopt(next);setResult(null);setSaved(false);setNotice('Ready for a new music request.');});}
 return <section className="music-studio" ref={root} aria-label="Music studio"><header className="music-heading"><span className="music-icon"><Music2 size={28}/></span><div><div className="eyebrow">FLUXLAB · MUSIC</div><h1>Give your idea a soundtrack.</h1><p>Original music, ready for your next scene.</p></div></header>
 <div className="music-grid"><section className="prompt-card"><div className="card-heading"><div><h2>Compose a moment</h2><p>ElevenLabs Music v2 · Cloudflare</p></div></div>
 <GenerationModes value="music" onChange={onSelectMode} disabled={navigationDisabled||!!busy}/>
 <div className={'music-connection '+(status?.available?'ready':'')}><strong>{status?.available?'Cloudflare connected':'Cloudflare music needs a connection'}</strong><p>{status?.available?'Billed to your '+(status.mode==='personal'?'personal':'workspace')+' Cloudflare connection.':status?.reason||'Checking your music connection…'}</p><small>Configure Cloudflare and enable music in General settings.</small><button type="button" disabled={!!busy} onClick={connection}><RefreshCw size={14}/>Check status</button></div>
 <fieldset disabled={!ready||!!busy}><label className="prompt-label" htmlFor="music-prompt">YOUR MUSIC BRIEF <span>{draft.prompt.length} / 2,000</span></label><textarea id="music-prompt" aria-label="Music prompt" maxLength={2000} rows={6} placeholder="Warm piano, soft strings, a hopeful atmosphere. A gentle build for a short brand film…" value={draft.prompt} onChange={e=>change({prompt:e.target.value})}/>
 <div className="music-settings"><label>Length in seconds<input type="number" aria-label="Music length in seconds" min={3} max={60} step={1} value={draft.durationSeconds} onChange={e=>change({durationSeconds:Number(e.target.value)})}/></label><label className="music-check"><input type="checkbox" checked={draft.instrumental} onChange={e=>change({instrumental:e.target.checked})}/>Instrumental only</label></div><p className="music-note">{draft.instrumental?'Create music without vocals.':'Vocals are allowed; their inclusion is chosen by the model.'} One MP3, 3–60 seconds.</p>
 <div className="music-price">Estimated model cost: <strong>${(Math.max(0,Number(draft.durationSeconds)||0)*.0025).toFixed(3)}</strong><small>Based on the published rate checked 10 Oct 2026. Cloudflare credit-purchase fees may apply; this is an estimate. Your limits are under Spending.</small></div>
 <div className="music-actions"><button type="button" onClick={saveDraft}><Save size={15}/>Save music draft</button><button className="primary-small" disabled={!canGenerate} onClick={generate}><Music2 size={15}/>Generate music</button></div></fieldset>
 {busy==='recover'&&<div className="music-pending" role="status"><LoaderCircle className="spin" size={17}/><span>Checking a request you already sent…</span><button onClick={()=>controller.current?.abort()}>Stop checking</button></div>}
 {busy==='generate'&&<div className="music-pending" role="status"><LoaderCircle className="spin" size={17}/><span>Composing your soundtrack…</span><button onClick={()=>controller.current?.abort()}>Stop waiting</button></div>}
 <RecipePanel draft={recipe} models={models} onLoad={loadRecipe} onError={setError} onNotice={setNotice} disabled={!ready||!!busy}/>
 <button type="button" disabled={!!busy} onClick={()=>{if(dirty.current&&!window.confirm('Replace your unsaved music draft with the saved workspace?'))return;load();}}>Reload saved music</button>
 </section><section className="result-card music-output"><div className="card-heading"><div><h2>Your soundtrack</h2><p>Listen. Keep it. Make it part of the story.</p></div></div>
 {result?<><AudioPreview audio={result.audios[0]}/><p>{result.prompt}</p><p className="music-note">ElevenLabs Music · Cloudflare AI Gateway{result.billing?.keySource?` · ${result.billing.keySource}`:''}</p><div className="music-actions"><button disabled={!!busy||saved} onClick={save}><Save size={15}/>{saved?'Saved in My library':'Save to My library'}</button><button onClick={()=>download(result.audios[0].blob,`fluxlab-music-${result.id}.mp3`)}><ArrowDownToLine size={15}/>Download MP3</button></div><div className="music-send"><select aria-label="Music destination" value={target} onChange={e=>setTarget(e.target.value)}><option value="fluximiere">FluxVideo</option><option value="fluxiffects">FluxMotion</option></select><button disabled={!!busy} onClick={()=>action('send',async()=>{await sendLabResult({targetApp:target,result});setNotice('Music is ready to review in the motion editor.');})}><Send size={15}/>Open in studio</button></div></>:<div className="music-empty"><Music2 size={42}/><p>A soundtrack starts with a few words.</p></div>}
 {job&&<div className="music-job"><strong>{uncertain?'This request may still incur a charge':job.state==='completed'?'Completed request':'Request was rejected'}</strong><p>{uncertain?'Its completion is uncertain. Reloading never sends it again. Check for a finished result here first, then your Cloudflare request history, before creating another.':'Your request record remains here until you choose to start another.'}</p>{uncertain&&<button disabled={!!busy} onClick={()=>recover(job)}>Check for a finished result</button>}{uncertain&&<label className="music-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} disabled={!!busy}/>I understand a new request may cause another charge.</label>}<button disabled={!!busy||(uncertain&&!ack)||!!result&&!saved} onClick={clear}>Resolve request and start another</button></div>}
 <p className="music-note">Each request is recorded before it is sent and is sent at most once. You can close this page and return for the result. Stopping waiting does not cancel provider work.</p></section></div>
 {error&&<p className="music-error" role="alert">{error}</p>}{notice&&<p className="music-success" role="status">{notice}</p>}
 </section>;
}
