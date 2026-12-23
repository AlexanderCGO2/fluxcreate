import React,{useRef} from 'react';
import {Brush,ImagePlus,Type,X} from 'lucide-react';
import {newLayer,uid,validateProject} from './model.mjs';
import {readPhotoSource} from './photo-source.mjs';
import './start.css';

export const IDEA_LIMIT=2000;
const blank=(values,idea)=>validateProject({format:'fluxoto-project',version:1,id:uid(),name:'Untitled canvas',width:1200,height:1500,background:'#ffffff',layers:[],brief:idea.trim(),...values});
export const fromSize=({width,height},idea)=>blank({width,height},idea);
// The canvas takes the shape of the picture, so nothing is cropped before the work starts.
export function fromPicture({src,width,height},name,idea){const f=Math.min(1,8192/Math.max(width,height)),w=Math.max(1,Math.round(width*f)),h=Math.max(1,Math.round(height*f));return blank({name:name||'Untitled canvas',width:w,height:h,layers:[newLayer('image',{name:name||'Photo',src,x:0,y:0,width:w,height:h})]},idea);}
export function fromWords({width,height},idea){const words=idea.trim();if(!words)throw Error('Write your words first.');const size=Math.max(18,Math.min(width,height)*(words.length<40?.11:words.length<140?.065:.035)),margin=Math.round(width*.08);
  return blank({name:words.split('\n')[0].slice(0,60),width,height,layers:[newLayer('text',{name:words.split('\n')[0].slice(0,40),text:words,x:margin,y:margin,width:width-margin*2,height:Math.max(size*1.2,height-margin*2),fontSize:Math.round(size),fill:'#1d2430'})]},idea);}

// Your idea first: a picture, words or a sketch, before any suggestion from the app.
export function StartWays({settings,idea,onIdea,onStart,onError}){
  const file=useRef(null),make=(build,tool)=>{try{onStart(build(),tool);}catch(e){onError(e.message);}};
  return <div className="start-ways">
    <label className="start-idea"><span>What is it about?</span><textarea rows={3} maxLength={IDEA_LIMIT} value={idea} placeholder="A few words for yourself, if you like. They stay with the project." onChange={e=>onIdea(e.target.value)}/></label>
    <div role="group" aria-label="Start from">
      <button type="button" onClick={()=>file.current.click()}><ImagePlus size={19}/><strong>Your picture</strong><small>The canvas takes its shape</small></button>
      <button type="button" disabled={!idea.trim()} onClick={()=>make(()=>fromWords(settings,idea),'move')}><Type size={19}/><strong>Your words</strong><small>{idea.trim()?'Placed on the canvas to shape':'Write them above first'}</small></button>
      <button type="button" onClick={()=>make(()=>fromSize(settings,idea),'brush')}><Brush size={19}/><strong>A sketch</strong><small>An empty canvas and a brush</small></button>
    </div>
    <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label="Start from a picture file" onChange={async e=>{const chosen=e.target.files[0];e.target.value='';if(!chosen)return;try{const picture=await readPhotoSource(chosen);onStart(fromPicture(picture,chosen.name.replace(/\.[^.]+$/,'').slice(0,200),idea),'move');}catch(error){onError(error.message);}}}/>
  </div>;
}
export function StartStrip({onStart,onDismiss}){return <aside className="start-strip" aria-label="Start your own"><p>This is an example to look around in. Your own work starts with your picture, words or sketch.</p><button type="button" className="oto-button primary" onClick={onStart}>Start your own</button><button type="button" aria-label="Hide this message" onClick={onDismiss}><X size={15}/></button></aside>;}
