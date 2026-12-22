import React,{useEffect,useRef,useState} from 'react';
import {LoaderCircle,RefreshCw} from 'lucide-react';
import {request} from './client.mjs';
import {formatUsd} from '../../FluxCreate/shared/ai-cost.mjs';
import './spending.css';

const FIELDS=[['perRequestUsd','One request'],['dayUsd','Any 24 hours'],['monthUsd','Any 30 days']];
const STATES={submitted:'In progress',running:'In progress',completed:'Finished',rejected:'Refused, not charged',uncertain:'Unclear, may be charged',failed:'Failed, may be charged'};
const BASIS={published:'estimate',assumed:'no published price',usage:'from usage'};
const STORAGE={computer:'Kept on this computer.',database:'Kept in the workspace database.',temporary:'This workspace has no database yet, so this history and any limits you change can disappear at any time. Do not rely on them to control spending.'};
const when=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const collectable=job=>job.resultUntil&&Date.parse(job.resultUntil)>Date.now()&&(job.state==='completed'||job.state==='running');

export function SpendingView({onCollect,onError,onNotice}){
 const[spending,setSpending]=useState(null),[draft,setDraft]=useState({}),[history,setHistory]=useState({jobs:[]}),[busy,setBusy]=useState('load'),[failed,setFailed]=useState('');const alive=useRef(true);
 const adopt=value=>{setSpending(value);setDraft(Object.fromEntries(FIELDS.map(([field])=>[field,value.limits[field]===null?'':String(value.limits[field])])));};
 async function load(){setBusy('load');setFailed('');try{const[limits,jobs]=await Promise.all([request('/spending'),request('/jobs')]);if(alive.current){adopt(limits);setHistory(jobs);}}catch(e){if(alive.current)setFailed(e.message);}finally{if(alive.current)setBusy('');}}
 useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;};},[]);
 async function act(name,work){if(busy)return;setBusy(name);try{await work();}catch(e){onError(e.message);}finally{if(alive.current)setBusy('');}}
 const save=event=>{event.preventDefault();act('save',async()=>{const body=Object.fromEntries(FIELDS.map(([field])=>[field,draft[field].trim()===''?null:Number(draft[field])]));const value=await request('/spending',body);if(alive.current)adopt(value);onNotice('Spending limits saved.');});};
 const more=()=>act('more',async()=>{const page=await request('/jobs?before='+encodeURIComponent(history.next));if(alive.current)setHistory(old=>({...page,jobs:[...old.jobs,...page.jobs]}));});
 return <section className="spending-view" aria-label="Spending and history"><div className="library-heading"><div><div className="eyebrow"><span/>FLUXLAB · SPENDING</div><h1>Know what<br/>you <em>spend.</em></h1><p>Requests over a limit are stopped before anything is sent.</p></div><button className="primary-small" onClick={load} disabled={!!busy}><RefreshCw size={14}/>Refresh</button></div>
 {failed&&<p className="spending-warning" role="alert">{failed}</p>}
 {!spending&&busy==='load'&&<p role="status"><LoaderCircle size={16} className="spin"/> Loading your spending…</p>}
 {spending&&<>{!spending.durable&&<p className="spending-warning" role="status">{STORAGE.temporary}</p>}
 <form className="spending-limits" onSubmit={save}>{FIELDS.map(([field,label])=>{const used=spending.used[field],limit=spending.limits[field];return <div key={field}><label htmlFor={field}>{label}</label><div className="spending-input"><span>$</span><input id={field} type="number" min="0" max="10000" step="0.01" placeholder="No limit" value={draft[field]} onChange={e=>setDraft(old=>({...old,[field]:e.target.value}))}/></div>{used===undefined?<small>The most one request may cost</small>:<><meter aria-label={label+' used'} min={0} max={limit||Math.max(used,1)} value={limit===null?0:Math.min(used,limit)}/><small>{formatUsd(used)} counted{limit===null?', no limit':` of ${formatUsd(limit)}`}</small></>}</div>;})}<button className="primary-small" disabled={!!busy}>Save limits</button></form>
 <p className="spending-note">Amounts are estimates from published prices, not your provider’s bill. Requests with an unclear outcome stay counted. Limits cover text, images, speech, music and video from FluxLab and the AI helper. The planning assistants inside the editors and FluxAgents are not counted yet.</p>
 <h2>History</h2>{spending.durable&&<p className="spending-note">{STORAGE[spending.storage]} Prompts stay in this history. Finished results can be fetched again for seven days.</p>}
 {history.jobs.length?<ul className="spending-history">{history.jobs.map(job=><li key={job.id}><div><strong>{job.prompt}</strong><small>{when(job.createdAt)} · {job.kind==='audio'?'speech':job.kind} · {job.model?.used||job.model?.requested}{job.app&&job.app!=='fluxlab'?' · from '+job.app:''}</small>{job.error&&<small>{job.error}</small>}</div><span className={'spending-state '+job.state}>{STATES[job.state]||job.state}</span><span className="spending-cost">{formatUsd(job.cost.countedUsd)}<small>{job.state==='rejected'?'':BASIS[job.cost.basis]}</small></span>{collectable(job)?<button disabled={!!busy} onClick={()=>act('collect',()=>onCollect(job))}>{job.kind==='video'?'Open video job':'Add to library'}</button>:<span/>}</li>)}</ul>:<p className="spending-note">Your AI requests will be listed here.</p>}
 {history.next&&<button className="primary-small" disabled={!!busy} onClick={more}>Show older requests</button>}</>}
 </section>;
}
