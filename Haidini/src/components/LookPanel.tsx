import {useEffect,useRef,useState} from 'react';
import {Bookmark,ChevronDown,ChevronUp,Diamond,Download,Eye,EyeOff,FolderOpen,Plus,Trash2,X} from 'lucide-react';
import {EFFECT_GROUPS,EFFECT_NAMES,FX_BLENDS,definition,newEffect} from '../../../FluxFX/format.mjs';
import {parseCube} from '../../../FluxFX/lut.mjs';
import {STARTER_LOOKS} from '../../../FluxFX/looks.mjs';
import {lookFromStack,readLooks,stackFromLook,writeLooks} from '../../../Fluxoto/src/looks.mjs';
import {editSetting,encodeLook,keyframeAt,readLookFile,removeKeyframe,setKeyframe,stepKeyframe,valueAt} from '../../../Fluximiere/src/effects.mjs';
import {Curves,Dial,Wheels} from '../../../Fluximiere/src/ClipEffects.jsx';
import {effectsSupport} from '../../../Fluximiere/src/effect-renderer.mjs';
import {needsDepth,type Look,type LookEffect} from '../engine/look.ts';
import type {Command,Project} from '../engine/project.ts';
import {download} from './Viewport';
import '../look.css';

type SavedLook={name:string;effects:Omit<LookEffect,'id'|'mask'|'author'|'note'>[]};
/** `undefined` shows the saved look, `null` shows the scene without one. */
export type LookDraft=Look|null|undefined;
type Props={project:Project;time:number;disabled:boolean;onDraft:(look:LookDraft)=>void;onCommands:(commands:Command[],summary:string)=>void;onTime:(time:number)=>void;onEditStart:()=>void};
const AUTHOR={you:'You',ai:'AI suggested','ai-pixels':'AI pixels'};
const wrap=(effects:LookEffect[]):Look|null=>effects.length?{version:1,effects}:null;
const message=(e:unknown)=>e instanceof Error?e.message:'This did not work.';

/** The shared effect stack on the finished scene. Times are scene seconds. */
export default function LookPanel({project,time,disabled,onDraft,onCommands,onTime,onEditStart}:Props){
  const saved=project.look,[draft,setDraft]=useState<Look|null>(null),[open,setOpen]=useState<string|null>(null),[adding,setAdding]=useState(false),[looks,setLooks]=useState<SavedLook[]>(()=>readLooks()),[naming,setNaming]=useState<string|null>(null),[note,setNote]=useState(''),[support]=useState(effectsSupport);
  const pending=useRef<Look|null>(null),file=useRef<HTMLInputElement>(null),effects=(draft??saved)?.effects??[],fps=project.timeline.fps;
  // The draft stays on screen until the saved scene arrives, or until saving failed.
  useEffect(()=>{if(disabled)return;pending.current=null;setDraft(null);onDraft(undefined);},[saved,project.id,disabled]);
  useEffect(()=>()=>onDraft(undefined),[]);
  const show=(look:Look)=>{pending.current=look;setDraft(look);onDraft(look);};
  const commit=(look:Look|null,summary='Change the look')=>{pending.current=null;onCommands([{op:'look',value:look}],summary);};
  const change=(list:LookEffect[],summary?:string)=>{setNote('');const next=wrap(list);if(next){setDraft(next);onDraft(next);}commit(next,summary);};
  const swap=(id:string,update:(effect:LookEffect)=>LookEffect)=>change(effects.map(e=>e.id===id?update(e):e));
  const edit=(id:string,update:(effect:LookEffect)=>LookEffect)=>{if(!pending.current)onEditStart();show({version:1,effects:effects.map(e=>e.id===id?update(e):e)});};
  const editNumbers=(id:string,values:Record<string,number>)=>edit(id,e=>Object.entries(values).reduce((entry,[key,value])=>editSetting(entry,key,value,time,fps),e));
  const settle=()=>{if(pending.current&&!disabled)commit(pending.current);};
  const move=(from:number,to:number)=>{const list=[...effects],[entry]=list.splice(from,1);list.splice(to,0,entry);change(list,'Reorder the look');};
  const add=(name:string)=>{const entry=newEffect(name) as LookEffect;setOpen(entry.id);setAdding(false);change([...effects,entry],'Add '+definition(name,undefined)!.label);};
  const apply=(look:SavedLook)=>{try{const all=(stackFromLook(look) as Look).effects,usable=all.filter(e=>!needsDepth(e.effect));if(!usable.length)throw new Error('This look only has depth effects, which FluxEffects cannot show yet.');
    setOpen(null);change(usable,'Use the look '+look.name);if(usable.length<all.length)setNote('Depth effects were left out, because FluxEffects cannot show them yet.');}catch(e){setNote(message(e));}};
  const keep=(next:SavedLook[])=>{try{writeLooks(next);setLooks(next);return true;}catch(e){setNote(message(e));return false;}};
  const openFile=async(chosen:File)=>{try{if(chosen.size>60*1024*1024)throw new Error('This file is too large to be a look.');
    const found=readLookFile(await chosen.text(),chosen.name) as {looks:SavedLook[];masked:boolean},names=new Set(found.looks.map(l=>l.name));
    if(!keep([...found.looks,...looks.filter(l=>!names.has(l.name))]))return;if(found.looks.length===1)apply(found.looks[0]);
    const notes=[found.looks.length>1?found.looks.length+' looks added. Choose one from the list.':'',found.masked?'Painted areas stay in FluxFoto, so these effects cover the whole scene.':''].filter(Boolean);if(notes.length)setNote(notes.join(' '));
  }catch(e){setNote(message(e));}};
  const loadCube=async(id:string,chosen:File)=>{try{const lut=parseCube(await chosen.text(),chosen.name.replace(/\.cube$/i,''));swap(id,e=>({...e,settings:{...e.settings,lut}}));}catch(e){setNote(message(e));}};
  const asLook=(name:string)=>lookFromStack(name,{effects}) as SavedLook;
  const keysFor=(entry:LookEffect)=>(key:string)=>{const list=entry.keyframes[key]??[],here=keyframeAt(entry,key,time,fps);return {animated:list.length>0,count:list.length,here,outside:false,previous:stepKeyframe(entry,key,time,fps,-1),next:stepKeyframe(entry,key,time,fps,1),
    toggle:()=>swap(entry.id,e=>here?removeKeyframe(e,key,time,fps):setKeyframe(e,key,time,fps)),ease:(ease:string)=>swap(entry.id,e=>setKeyframe(e,key,time,fps,{ease})),go:(k:{time:number})=>onTime(Math.min(k.time,project.timeline.duration))};};
  const original=(on:boolean)=>onDraft(on?null:draft??undefined);
  return <section className="fx look-panel" aria-label="Look">
    <header><h3>Look</h3>{effects.length>0&&<div className="fx-tools"><button type="button" className="fx-hold" disabled={!effects.some(e=>e.enabled)} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);original(true);}} onPointerUp={()=>original(false)} onPointerCancel={()=>original(false)} onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)original(true);}}} onKeyUp={()=>original(false)} onBlur={()=>original(false)} title="Hold to see the scene without its look">Original</button></div>}</header>
    {!support.supported&&<p className="fx-problem" role="status">{support.reason} The look is kept in the scene, but it cannot be shown or exported here.</p>}
    {!effects.length&&<p className="fx-empty">Finish the whole scene with light, color, lens and film effects. The scene itself never changes.</p>}
    {note&&<p className="fx-problem" role="status">{note}</p>}
    <ol className="fx-stack">{effects.map((e,i)=>{const def=definition(e.effect,e.version)!,name=def.label,expanded=open===e.id,keys=keysFor(e),settings={...e.settings,...Object.fromEntries(Object.keys(e.keyframes).filter(k=>k!=='opacity').map(k=>[k,valueAt(e,k,time)]))};
      const rounded=Object.fromEntries(Object.entries(settings).map(([k,v])=>{const spec=(def.numbers as Record<string,{step:number}>)[k];return [k,spec?Math.round(v/spec.step)*spec.step:v];}));
      return <li key={e.id} className={e.enabled?'':'off'}>
        <div className="fx-row"><span/><button type="button" className="fx-name" aria-expanded={expanded} onClick={()=>setOpen(expanded?null:e.id)}><strong>{name}{Object.keys(e.keyframes).length>0&&<Diamond size={9} fill="currentColor" aria-label="Animated"/>}</strong><span>{def.say(rounded)}</span></button>
          <button type="button" className="fx-eye" aria-label={(e.enabled?'Turn off ':'Turn on ')+name} disabled={disabled} onClick={()=>swap(e.id,x=>({...x,enabled:!x.enabled}))}>{e.enabled?<Eye size={16}/>:<EyeOff size={16}/>}</button></div>
        {expanded&&<div className="fx-body">
          {def.special==='curves'&&<Curves curves={e.settings.curves} disabled={disabled} onEdit={(curves:unknown)=>edit(e.id,x=>({...x,settings:{...x.settings,curves}}))} onSettle={settle}/>}
          {def.special==='wheels'&&<Wheels settings={settings} def={def} disabled={disabled} onEdit={(values:Record<string,number>)=>editNumbers(e.id,values)} onSettle={settle} keysFor={keys}/>}
          {def.special==='lut'&&<label className="fx-file">{e.settings.lut?`${e.settings.lut.name}, ${e.settings.lut.size} points per side`:'No table yet'}<input type="file" accept=".cube" aria-label="Choose a .cube file" disabled={disabled} onChange={ev=>{const chosen=ev.target.files?.[0];ev.target.value='';if(chosen)void loadCube(e.id,chosen);}}/></label>}
          {def.special!=='wheels'&&Object.entries(def.numbers).map(([key,spec])=><Dial key={key} name={name} spec={spec} value={settings[key]} disabled={disabled} onEdit={(v:number)=>editNumbers(e.id,{[key]:v})} onSettle={settle} keys={keys(key)}/>)}
          <div className="fx-mix"><Dial name={name} spec={{label:'Strength',min:0,max:100,neutral:100,step:1}} value={valueAt(e,'opacity',time)*100} disabled={disabled} onEdit={(v:number)=>editNumbers(e.id,{opacity:v/100})} onSettle={settle} keys={keys('opacity')}/>
            <label className="fx-blend"><span>Blend</span><select aria-label={name+' blend'} disabled={disabled} value={e.blend} onChange={ev=>{const blend=ev.target.value;swap(e.id,x=>({...x,blend}));}}>{FX_BLENDS.map(b=><option key={b} value={b}>{b[0].toUpperCase()+b.slice(1).replace('-',' ')}</option>)}</select></label></div>
          {e.note&&<p className="fx-note">{e.note}</p>}
          <footer><span>{AUTHOR[e.author]}</span><div><button type="button" aria-label={`Move ${name} earlier`} disabled={disabled||!i} onClick={()=>move(i,i-1)}><ChevronUp size={16}/></button><button type="button" aria-label={`Move ${name} later`} disabled={disabled||i===effects.length-1} onClick={()=>move(i,i+1)}><ChevronDown size={16}/></button><button type="button" aria-label={'Remove '+name} disabled={disabled} onClick={()=>change(effects.filter(x=>x.id!==e.id),'Remove '+name)}><Trash2 size={15}/></button></div></footer>
        </div>}
      </li>;})}</ol>
    {effects.length>1&&<p className="fx-order">Applied from top to bottom.</p>}
    <button type="button" className="fx-add" disabled={disabled} aria-expanded={adding} onClick={()=>setAdding(!adding)}>{adding?<X size={15}/>:<Plus size={15}/>}{adding?'Close':'Add effect'}</button>
    {adding&&<div className="fx-menu" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setAdding(false);}}}>{EFFECT_GROUPS.map(group=>[group,EFFECT_NAMES.filter(n=>definition(n,undefined)!.group===group&&!needsDepth(n))] as const).filter(([,names])=>names.length).map(([group,names])=><div key={group} role="group" aria-label={group}><span>{group}</span>{names.map(n=><button type="button" key={n} disabled={disabled} onClick={()=>add(n)}>{definition(n,undefined)!.label}</button>)}</div>)}</div>}
    <details className="fx-looks" open={effects.length?undefined:true}><summary>Looks</summary><p>A look replaces the effects above. Undo brings them back.</p>
      <div className="fx-look-list">{looks.map(l=><span key={'mine-'+l.name} className="fx-mine"><button type="button" disabled={disabled} onClick={()=>apply(l)}>{l.name}</button><button type="button" aria-label={'Forget look '+l.name} onClick={()=>keep(looks.filter(x=>x!==l))}><X size={13}/></button></span>)}{(STARTER_LOOKS as unknown as SavedLook[]).map(l=><button type="button" key={l.name} disabled={disabled} onClick={()=>apply(l)}>{l.name}</button>)}</div>
      <div className="look-files"><button type="button" disabled={disabled} title="Open a look file, or take the looks from a FluxFoto project" onClick={()=>file.current?.click()}><FolderOpen size={14}/>Open a look or FluxFoto project</button><input ref={file} hidden type="file" accept=".fluxlook,.fluxoto,.json" aria-label="Open look file" onChange={e=>{const chosen=e.target.files?.[0];e.target.value='';if(chosen)void openFile(chosen);}}/>
        {effects.length>0&&(naming===null?<button type="button" onClick={()=>setNaming('')}><Bookmark size={14}/>Save these effects as a look</button>:<form className="fx-save-form" onSubmit={e=>{e.preventDefault();const name=naming.trim();if(name&&keep([asLook(name),...looks.filter(l=>l.name!==name)]))setNaming(null);}}><input autoFocus aria-label="Look name" maxLength={60} placeholder="Name your look" value={naming} onChange={e=>setNaming(e.target.value)}/><button type="submit" disabled={!naming.trim()}>Save</button></form>)}
        {effects.length>0&&<button type="button" onClick={()=>download(new Blob([encodeLook(asLook(project.name))],{type:'application/json'}),project.name.replace(/[^a-z0-9-]+/gi,'-')+'.fluxlook')}><Download size={14}/>Download as a look file</button>}</div></details>
  </section>;
}
