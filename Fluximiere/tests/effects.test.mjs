import test from 'node:test';
import assert from 'node:assert/strict';
import {newEffect,settingsAt} from '../../FluxFX/format.mjs';
import {createProject,makeClip,validateProject,splitClip,planRippleEdit,planRollingEdit,planSlideEdit,planLinkClips,planLinkedEdit,toMotion,exportEDL,getAIContext,applyAICommands,setSequenceFormat} from '../src/model.mjs';
import {dragClip} from '../src/frame-time.mjs';
import {effectTime,stackAt,setKeyframe,removeKeyframe,editSetting,keyframeAt,stepKeyframe,valueAt,keyframeTimes,readLookFile,encodeLook,normalizeClipEffects} from '../src/effects.mjs';
import {carryPhotoEffects} from '../src/photo-import.mjs';
import {copySize,copiesToDrop} from '../src/preview-copies.mjs';
import {QualityWatch,qualityFor} from '../src/preview-quality.mjs';

const FPS=30,key=(time,value,ease='linear')=>({time,value,ease});
const ramp=()=>({version:1,effects:[newEffect('exposure',{id:'e',settings:{stops:0},keyframes:{stops:[key(0,-3),key(3,3)]}})]});
const asset={id:'src',type:'video',name:'v',src:'data:video/webm;base64,AA==',width:320,height:180,duration:20,fps:FPS};
const video=(id,start,duration,extra={})=>makeClip('video',{id,name:id,assetId:'src',start,duration,sourceIn:5,fx:ramp(),muted:true,...extra});
const project=clips=>validateProject({...createProject(),assets:[asset],clips,duration:20});
const stops=(p,time)=>{const c=p.clips.find(c=>c.type!=='audio'&&c.start<=time+1e-9&&c.start+c.duration>time+1e-9);return stackAt(c,time,FPS).effects[0].settings.stops;};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,`${a} is not ${b}`);

test('effects survive validation, raise the project version, and leave ordinary projects alone',()=>{
  const plain=createProject();assert.equal(validateProject(plain).version,1);assert.ok(!('fx' in validateProject(plain).clips[0]));
  const p=project([video('a',0,3)]);assert.equal(p.version,3);assert.deepEqual(validateProject(p),p);
  assert.equal(validateProject({...p,clips:p.clips.map(({fx,...c})=>c)}).version,2,'without effects older releases can open it again');
  assert.equal(project([makeClip('adjustment')]).version,3);
});
test('broken stacks, sound clips and painted areas are refused with a readable message',()=>{
  const bad=fx=>()=>validateProject({...createProject(),clips:[makeClip('card',{fx})]});
  assert.throws(bad({version:9,effects:[]}),/newer version/);assert.throws(bad({version:1,effects:[{effect:'sparkle'}]}),/Unknown effect/);
  assert.throws(()=>validateProject({...createProject(),clips:[makeClip('audio',{fx:ramp()})]}),/picture clips/);
  assert.throws(()=>normalizeClipEffects({fx:{version:1,effects:[newEffect('glow',{mask:{width:10,height:10,strokes:[],enabled:true,operations:[]}})]}},'image'));
  assert.throws(()=>validateProject({...createProject(),clips:[makeClip('adjustment',{track:'A1'})]}),/video track/);
});
test('split, trims, ripple, rolling and slide keep every keyframe on the picture it was set for',()=>{
  const p=project([video('a',0,3)]),before=[.5,1,1.5,2.5].map(t=>stops(p,t)),check=(q,shift=0,times=[.5,1,1.5,2.5])=>times.forEach(t=>close(stops(q,t+shift),before[[.5,1,1.5,2.5].indexOf(t)]));
  check(splitClip(p,'a',1.2));check(splitClip(splitClip(p,'a',2,'b'),'a',1));
  const trimmed=validateProject({...p,clips:[dragClip(p.clips[0],'in',.8,FPS)]});close(trimmed.clips[0].fxOffset,.8);check(trimmed,0,[1,1.5,2.5]);
  const back=validateProject({...p,clips:[dragClip(trimmed.clips[0],'in',-.8,FPS)]});assert.ok(!back.clips[0].fxOffset);check(back);
  check(planRippleEdit(p,{clipId:'a',operation:'trim-start',time:1}).project,-1,[1.5,2.5]);
  const two=project([video('l',0,3,{fx:null}),video('r',3,3)]),at=t=>stops(two,t),wanted=[4.2,5].map(at);
  [planRollingEdit(two,{clipId:'l',cutTime:4}).project,planRollingEdit(two,{clipId:'l',cutTime:2}).project].forEach(q=>[4.2,5].forEach((t,i)=>close(stops(q,t),wanted[i])));
  const three=project([video('l',0,3,{fx:null}),video('m',3,3,{fx:null}),video('r',6,3)]),w=stops(three,8);close(stops(planSlideEdit(three,{clipId:'m',deltaFrames:15}).project,8),w);
});
test('linked picture and sound keep picture keyframes through trim and split',()=>{
  const sound=makeClip('audio',{id:'s',assetId:'src',start:0,duration:3,sourceIn:5}),durations={a:20,s:20};
  const {project:p}=planLinkClips(project([video('a',0,3),sound]),{clipId:'a',partnerId:'s',sourceDurations:durations});assert.equal(p.version,3);
  close(stops(planLinkedEdit(p,{clipId:'a',operation:'trim-start',time:1,sourceDurations:durations}).project,2),stops(p,2));
  const cut=planLinkedEdit(p,{clipId:'a',operation:'split',time:1,sourceDurations:durations}).project;close(stops(cut,2),stops(p,2));assert.ok(!cut.clips.some(c=>c.type==='audio'&&'fxOffset' in c));
});
test('a clip extended to before its first keyframe counts from its new start',()=>{
  const p=project([video('a',5,3)]),early=validateProject({...p,clips:[dragClip(p.clips[0],'in',-2,FPS)]}),c=early.clips[0];
  assert.ok(!c.fxOffset);close(c.fx.effects[0].keyframes.stops[0].time,2);close(stops(early,6.5),stops(p,6.5));close(stops(early,3.5),-3);
});
test('keyframes are set, changed, stepped through and removed at the playhead',()=>{
  let e=newEffect('glow',{settings:{amount:20}});
  e=setKeyframe(e,'amount',0,FPS);e=setKeyframe(e,'amount',1,FPS,{value:80});assert.equal(e.keyframes.amount.length,2);
  close(valueAt(e,'amount',.5),50);e=editSetting(e,'amount',10,.5,FPS);assert.equal(e.keyframes.amount.length,3);
  e=editSetting(e,'amount',12,.5+.004,FPS);assert.equal(e.keyframes.amount.length,3,'the same frame is the same keyframe');
  assert.equal(keyframeAt(e,'amount',.5,FPS).value,12);assert.equal(stepKeyframe(e,'amount',.5,FPS,1).time,1);assert.equal(stepKeyframe(e,'amount',.5,FPS,-1).time,0);assert.equal(stepKeyframe(e,'amount',1,FPS,1),null);
  assert.equal(editSetting(e,'size',9,.5,FPS).settings.size,9);
  e=removeKeyframe(removeKeyframe(e,'amount',0,FPS),'amount',1,FPS);e=removeKeyframe(e,'amount',.5,FPS);assert.deepEqual(e.keyframes,{});assert.equal(e.settings.amount,12);
  const o=setKeyframe(e,'opacity',2,FPS,{value:.25});assert.equal(settingsAt(o,5).opacity,.25);
});
test('a hold keyframe changes on its own frame at every rate, despite rounding in seconds',()=>{
  for(const fps of [24,25,30,60,24000/1001,30000/1001])for(let start=0;start<40;start++)for(const at of [1,7,29]){
    let e=newEffect('exposure',{settings:{stops:0}});const c=makeClip('card',{start:start/fps,duration:60/fps});
    e=setKeyframe(e,'stops',0,fps,{value:0,ease:'hold'});e=setKeyframe(e,'stops',effectTime(c,(start+at)/fps),fps,{value:2});c.fx={version:1,effects:[e]};
    const value=i=>stackAt(c,(start+i)/fps,fps).effects[0].settings.stops;assert.equal(value(at-1),0);assert.equal(value(at),2);
  }
});
test('grain moves with each frame, repeats exactly, and starts with the photo pattern',()=>{
  const c=makeClip('card',{fx:{version:1,effects:[newEffect('grain',{settings:{amount:30,seed:7}})]}}),seed=i=>stackAt(c,i/FPS,FPS).effects[0].settings.seed;
  assert.equal(seed(0),7);assert.equal(new Set(Array.from({length:120},(_,i)=>seed(i))).size,120);assert.equal(seed(50),seed(50));
  assert.equal(stackAt({...c,fxOffset:2,start:2},2,FPS).effects[0].settings.seed,seed(60),'a split does not restart the grain');
});
test('sharpen follows the size of a preview copy',()=>{const c=makeClip('card',{fx:{version:1,effects:[newEffect('sharpen',{settings:{amount:50,radius:2}})]}});assert.equal(stackAt(c,0,FPS,{pixelScale:.25}).effects[0].settings.radius,.5);});
test('the timeline lists keyframes inside the visible part of a clip',()=>{const p=project([video('a',2,3)]);assert.deepEqual(keyframeTimes(p.clips[0]),[2,5]);assert.deepEqual(keyframeTimes(splitClip(p,'a',3).clips[1]),[5]);});
test('looks travel as files and from FluxFoto projects, without painted areas',()=>{
  const effects=[{effect:'glow',settings:{amount:40}},{effect:'grain',settings:{amount:12}}],text=encodeLook({name:'Dusk',effects});
  const {looks}=readLookFile(text);assert.equal(looks[0].name,'Dusk');assert.equal(looks[0].effects[0].settings.amount,40);
  const mask={enabled:true},photo={format:'fluxoto-project',version:2,name:'Beach',layers:[{id:'x',name:'Sky',fx:{version:1,effects:[{...newEffect('haze'),mask}]}},{id:'y',name:'Text'}]};
  const found=readLookFile(JSON.stringify({format:'fluxcreate-project',app:'fluxoto',project:photo}));assert.equal(found.looks[0].name,'Beach');assert.equal(found.masked,true);assert.ok(!('mask' in found.looks[0].effects[0]));
  for(const wrong of ['nope','{}','{"format":"flux-look","version":2}','{"format":"flux-look","version":1,"effects":[]}'])assert.throws(()=>readLookFile(wrong));
});
const PHOTO='data:image/png;base64,AA==',DRAWN='data:image/png;base64,AQ==';
const opened=()=>({...createProject(),assets:['x','y'].map(id=>({id:'asset-'+id,type:'image',name:id,src:DRAWN,width:300,height:200})),clips:['x','y'].map(id=>makeClip('image',{id,name:id,assetId:'asset-'+id,width:300,height:200}))});
const layer=(id,effects,extra={})=>({id,type:'image',src:PHOTO,fx:{version:1,effects},...extra}),square=async()=>({width:600,height:400});
test('a photo from FluxFoto gets its effects or the finished picture, never both',async()=>{
  const out=await carryPhotoEffects(opened(),{layers:[layer('x',[newEffect('glow')]),layer('y',[newEffect('glow'),{...newEffect('haze'),mask:{enabled:true}}])]},['Effect stacks remain editable in FluxFoto. Use','Other'],square),[x,y]=out.project.assets;
  assert.deepEqual(out.project.clips[0].fx.effects.map(e=>e.effect),['glow']);assert.equal(x.src,PHOTO);assert.equal(x.width,600);
  assert.ok(!out.project.clips[1].fx);assert.equal(y.src,DRAWN);assert.equal(out.warnings.length,2);assert.match(out.warnings[1],/^y: shown as finished/);validateProject(out.project);
  for(const [extra,size]of [[{brightness:80},square],[{mask:{enabled:true}},square],[{},async()=>({width:400,height:400})],[{},async()=>{throw Error('broken');}]]){
    const kept=await carryPhotoEffects(opened(),{layers:[layer('x',[newEffect('glow')],extra)]},[],size);assert.ok(!kept.project.clips[0].fx);assert.equal(kept.project.assets[0].src,DRAWN);assert.equal(kept.warnings.length,1);}
  // Effects that are switched off were never drawn, so they neither block the others nor come along.
  const off=await carryPhotoEffects(opened(),{layers:[layer('x',[newEffect('glow'),{...newEffect('haze'),enabled:false,mask:{enabled:true}}])]},[],square);assert.deepEqual(off.project.clips[0].fx.effects.map(e=>e.effect),['glow']);assert.equal(off.project.assets[0].src,PHOTO);
});
test('exchange, EDL and the assistant say what they leave out, and never see lookup tables',()=>{
  const p=project([video('a',0,3),makeClip('adjustment',{id:'adj',track:'V3',duration:3,fx:ramp()})]);
  const motion=toMotion(p);assert.equal(motion.compositions[0].layers.length,1);assert.ok(motion.warnings.some(w=>/adjustment/.test(w)));
  assert.ok(exportEDL({...p,clips:p.clips.map(c=>({...c,track:'V1'}))}).warnings.some(w=>/effects/.test(w)));
  const context=getAIContext(p);assert.ok(!('fx' in context.clips[0]));assert.equal(context.clips[0].effects[0].effect,'Exposure');
  assert.throws(()=>applyAICommands(p,[{type:'updateClip',clipId:'a',properties:{fx:null}}]),/cannot change fx/);
  assert.deepEqual(applyAICommands(p,[{type:'updateClip',clipId:'a',properties:{name:'n'}}]).clips[0].fx,p.clips[0].fx);
  assert.deepEqual(setSequenceFormat(p,{width:960,height:540}).clips[0].fx,p.clips[0].fx);
});
test('depth comes along from FluxFoto, and an unreadable map falls back to the finished picture',async()=>{
  const depth={src:'data:image/png;base64,AA==',width:4,height:2};
  assert.throws(()=>validateProject({...createProject(),clips:[makeClip('card',{fx:{version:1,effects:[newEffect('depth-blur')]}})]}),/footage or a photo/);
  assert.throws(()=>validateProject({...createProject(),clips:[makeClip('card',{fx:{version:1,effects:[newEffect('glow')],depth}})]}),/depth/);
  const photo={layers:[layer('x',[newEffect('depth-blur')],{fx:{version:1,effects:[newEffect('depth-blur',{settings:{radius:50}})],depth}})]},map=async()=>({values:Float32Array.of(0,.25,.5,1,0,.25,.5,1),width:4,height:2});
  const out=await carryPhotoEffects(opened(),photo,[],square,map),p=validateProject(out.project);assert.equal(p.assets[0].src,PHOTO);assert.ok(!p.clips[0].fx.depth);assert.equal(p.depths[0].assetId,p.assets[0].id);assert.equal(p.version,6);assert.equal(out.warnings.length,0);
  const lost=await carryPhotoEffects(opened(),photo,[],square,async()=>{throw Error('broken');});assert.equal(lost.project.assets[0].src,DRAWN);assert.ok(!lost.project.clips[0].fx);assert.match(lost.warnings[0],/^x: shown as finished/);
});
test('automatic quality steps down only after a slow second',()=>{
  const play=(watch,fps,seconds,from=0)=>{let changed=0;for(let i=0;i<=fps*seconds;i++)if(watch.saw(from+i,from*1000+i*1000/fps,30))changed++;return changed;};
  const good=new QualityWatch();assert.equal(play(good,30,3),0);assert.equal(good.level,0);
  const slow=new QualityWatch();assert.ok(play(slow,12,1.5)>0);assert.equal(slow.level,1);play(slow,12,5,10);assert.equal(slow.level,2);
  assert.deepEqual(qualityFor('auto',0),{detail:1,copies:true});assert.deepEqual(qualityFor('full',2),{detail:1,copies:false});assert.deepEqual(qualityFor('quarter'),{detail:.25,copies:true});
});
test('preview copies keep the shape of the footage and make room by dropping the oldest',()=>{
  assert.deepEqual(copySize({width:1920,height:1080}),{width:960,height:540});assert.deepEqual(copySize({width:1080,height:1920}),{width:540,height:960});assert.deepEqual(copySize({width:640,height:360}),{width:640,height:360});
  const entries=[{key:'new',size:5,used:9},{key:'old',size:5,used:1},{key:'mid',size:5,used:5}];
  assert.deepEqual(copiesToDrop(entries,20),[]);assert.deepEqual(copiesToDrop(entries,10),['old']);assert.deepEqual(copiesToDrop(entries,5),['old','mid']);
});
