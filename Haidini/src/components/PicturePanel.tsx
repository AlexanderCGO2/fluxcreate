import {useEffect,useRef,useState} from 'react';
import {Image,Layers2,Mountain,Trash2} from 'lucide-react';
import {MEDIA_STORED,importMedia,mediaStored} from './pictureMedia.ts';
import {pictureDefaults,sameFraming,type Picture,type PictureMedia,type PictureRole} from '../engine/picture.ts';
import type {Command,Project} from '../engine/project.ts';

type Props={project:Project;disabled:boolean;cameraDistance:()=>number;onDraft:(picture:Picture|null)=>void;onCommands:(commands:Command[],summary:string)=>void};
const NAMES:Record<PictureRole,string>={source:'picture',mask:'subject mask',depth:'depth map'};
const details=(media:PictureMedia)=>media.width+' × '+media.height+(media.kind==='video'?' · '+(media.duration?media.duration.toFixed(1)+' s clip':'clip'):'');

function Distance({label,value,disabled,onDraft,onCommit}:{label:string;value:number;disabled:boolean;onDraft:(value:number)=>void;onCommit:()=>void}){
  return <div className="parameter"><div className="parameter-label"><label>{label}</label><output>{value.toFixed(1)} m</output></div><input type="range" aria-label={label} min={.5} max={130} step={.1} value={value} disabled={disabled} onChange={e=>onDraft(Number(e.target.value))} onPointerUp={onCommit} onKeyUp={onCommit} onBlur={onCommit}/></div>;
}
export default function PicturePanel({project,disabled,cameraDistance,onDraft,onCommands}:Props){
  const saved=project.picture,[draft,setDraft]=useState<Picture|null>(null),pending=useRef<Picture|null>(null),input=useRef<HTMLInputElement>(null),role=useRef<PictureRole>('source');
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[missing,setMissing]=useState<PictureRole[]>([]);
  const picture=saved&&draft?draft:saved,live=useRef(project);live.current=project;
  useEffect(()=>{pending.current=null;setDraft(null);onDraft(null);return()=>onDraft(null);},[saved,project.id]);
  useEffect(()=>{let active=true;const check=async()=>{const lost:PictureRole[]=[];for(const key of ['source','mask','depth'] as const){const media=saved?.[key];if(media&&!await mediaStored(media.hash).catch(()=>true))lost.push(key);}if(active)setMissing(lost);};void check();window.addEventListener(MEDIA_STORED,check);return()=>{active=false;window.removeEventListener(MEDIA_STORED,check);};},[saved]);
  const change=(values:Partial<Picture>)=>{if(!saved)return;const next={...(pending.current||saved),...values};pending.current=next;setDraft(next);onDraft(next);};
  const commit=()=>{const next=pending.current;pending.current=null;if(next&&JSON.stringify(next)!==JSON.stringify(saved))onCommands([{op:'picture',value:next}],'Adjust picture depth');};
  const choose=(next:PictureRole)=>{role.current=next;input.current?.click();};
  async function add(file:File){const key=role.current,id=project.id;setError('');setBusy('Reading '+file.name+'…');
    try{const media=await importMedia(file),current=live.current,before=current.picture;if(current.id!==id)return;
      if(before?.[key]?.hash===media.hash)return;
      if(key!=='source'){if(!before)return;if(!sameFraming(media,before.source))throw new Error('This '+NAMES[key]+' is '+media.width+' × '+media.height+'. It needs the same framing as the picture, '+before.source.width+' × '+before.source.height+'.');// Distances start mattering with the first mask or depth map, so take them from the current view.
        onCommands([{op:'picture',value:{...before,...(before.mask||before.depth?{}:pictureDefaults(cameraDistance())),[key]:media}}],'Add a '+NAMES[key]);return;}
      // A new picture has new contents, so its old mask and depth no longer describe it.
      const {mask,depth,...settings}=before||{source:media,...pictureDefaults(cameraDistance())},commands:Command[]=[{op:'picture',value:{...settings,source:media}}];
      if(media.duration){const lastKey=Math.max(0,...current.animations.flatMap(t=>t.keys.map(k=>k.time))),duration=Math.max(1,lastKey,Math.round(media.duration*100)/100);if(duration!==current.timeline.duration)commands.push({op:'timeline',duration,fps:current.timeline.fps});}
      onCommands(commands,media.kind==='video'?'Use a clip as the scene picture':'Use a photo as the scene picture');
    }catch(e){setError(e instanceof Error?e.message:'This file could not be added.');}finally{setBusy('');}}
  const locked=disabled||!!busy;
  const row=(key:PictureRole,Icon:typeof Image,empty:string)=>{const media=picture?.[key];return <div className="picture-file"><Icon size={18}/><div><strong>{key==='source'?'Photo or clip':key==='mask'?'Subject mask':'Depth map'}</strong>{media?<><span title={media.name}>{media.name}</span><small>{missing.includes(key)?'Not stored in this browser. Choose the same file again.':details(media)}</small></>:<small>{empty}</small>}<div className="picture-file-actions"><button disabled={locked||key!=='source'&&!saved} onClick={()=>choose(key)}>{missing.includes(key)?'Find file':media?'Replace':'Choose file'}</button>{media&&<button aria-label={'Remove '+NAMES[key]} title={'Remove '+NAMES[key]} disabled={locked} onClick={()=>{if(!saved)return;const next={...saved};if(key!=='source')delete next[key];onCommands([{op:'picture',value:key==='source'?null:next}],'Remove the '+NAMES[key]);}}><Trash2 size={14}/></button>}</div></div></div>;};
  return <section className="picture-panel" aria-label="Picture">
    <p className="control-hint">Build effects into a photo or clip. Files stay on this computer.</p>
    <input ref={input} hidden type="file" aria-label="Picture file" accept="image/*,video/*" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void add(file);}}/>
    {row('source',Image,'Sets the frame that effects are placed in.')}
    {row('mask',Layers2,'White marks the subject. Effects behind it are hidden.')}
    {picture?.mask&&<Distance label="Subject distance" value={picture.subject} disabled={locked} onDraft={subject=>change({subject})} onCommit={commit}/>}
    {row('depth',Mountain,'Hides effects behind nearer parts of the picture.')}
    {picture?.depth&&<><Distance label="Nearest point" value={picture.near} disabled={locked} onDraft={near=>change({near,far:Math.max(picture.far,Math.round((near+.1)*10)/10)})} onCommit={commit}/><Distance label="Farthest point" value={picture.far} disabled={locked} onDraft={far=>change({far:Math.max(far,Math.round((picture.near+.1)*10)/10)})} onCommit={commit}/>
      <label className="picture-check"><input type="checkbox" checked={picture.whiteIsNear} disabled={locked} onChange={e=>saved&&onCommands([{op:'picture',value:{...saved,whiteIsNear:e.target.checked}}],'Change depth direction')}/>White is near</label></>}
    {picture&&<p className="control-hint">Distances are measured from the camera.{picture.source.kind==='video'?' The clip starts at 0 s and holds its last frame. Exports have no sound.':''}</p>}
    {busy&&<p role="status" className="control-hint">{busy}</p>}{error&&<p role="alert" className="picture-error">{error}</p>}
  </section>;
}
