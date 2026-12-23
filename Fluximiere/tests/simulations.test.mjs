import test from 'node:test';
import assert from 'node:assert/strict';
import {newScene} from '../../FluxFX/scenes.mjs';
import {createProject,makeClip,validateProject,splitClip,planRippleEdit,setSequenceFormat,toMotion,exportEDL,getAIContext,EFFECTS_STAY} from '../src/model.mjs';
import {sceneAt,sceneKeyTimes,simulationKey,startRunningAt} from '../src/simulations.mjs';
import {clipSourceTime,dragClip} from '../src/frame-time.mjs';
import {encodeLoops} from '../src/areas.mjs';

const FPS=30,key=(time,value,ease='linear')=>({time,value,ease});
const scene=(kind='smoke',extra={})=>{const {version,place,settings}=newScene(kind);return {version,kind,place,settings,...extra};};
const clip=(extra={})=>makeClip('scene',{id:'s',name:'Smoke',start:1,duration:4,sourceIn:3,scene:scene('smoke',{keyframes:{x:[key(3,20),key(7,60)]}}),...extra});
const project=(clips,extra={})=>validateProject({...createProject(),fps:FPS,duration:20,clips,...extra});
const at=(p,time)=>{const c=p.clips.find(c=>c.type==='scene'&&c.start<=time+1e-9&&c.start+c.duration>time+1e-9);return sceneAt(c.scene,clipSourceTime(c,time));};
const near=(a,b,by=1e-3)=>assert.ok(Math.abs(a-b)<by,`${a} is not ${b}`);

test('a simulation runs and moves with its clip, also after trims, splits and ripples',()=>{
  const p=project([clip()]);assert.equal(p.version,5);near(at(p,1).settings.moment,3);near(at(p,3).settings.moment,5);near(at(p,3).place.x,40);
  const split=splitClip(p,'s',2.5);assert.equal(split.clips.length,2);for(const t of [1,2,2.5,4])assert.deepEqual(at(split,t),at(p,t));
  assert.equal(simulationKey(split.clips[0].scene),simulationKey(split.clips[1].scene));
  const c=p.clips[0],trimmed=dragClip(c,'in',1,FPS);near(trimmed.sourceIn,4);assert.deepEqual(sceneAt(trimmed.scene,clipSourceTime(trimmed,3)),at(p,3));
  // It cannot start before its beginning.
  const early=dragClip({...c,start:5},'in',-5,FPS);near(early.start,2);near(early.sourceIn,0);
  const ripple=planRippleEdit(p,{clipId:'s',operation:'trim-start',time:2}).project;near(at(ripple,1).settings.moment,4);near(at(ripple,1).place.x,30);
});
test('text can start earlier, and keeps its movement',()=>{
  const c=project([clip({start:5,sourceIn:0,scene:scene('type',{keyframes:{turn:[key(1,-60),key(3,60)]}})})]).clips[0],longer=dragClip(c,'in',-2,FPS);
  near(longer.start,3);near(longer.sourceIn,0);for(const t of [5,6,7,8.5])near(sceneAt(longer.scene,clipSourceTime(longer,t)).settings.turn,sceneAt(c.scene,clipSourceTime(c,t)).settings.turn);
});
test('another starting moment keeps keyframes where they are on the timeline',()=>{
  const c=project([clip()]).clips[0];assert.deepEqual(sceneKeyTimes(c),[1,5]);
  const later={...c,...startRunningAt(c,5)};assert.deepEqual(sceneKeyTimes(later),[1,5]);
  const slow=project([clip({playbackRate:.5})]).clips[0];assert.deepEqual(sceneKeyTimes(slow),[1]);
  // A keyframe that would fall before the beginning is held at the value it had there.
  const cut={...c,start:2,sourceIn:4,duration:3},first={...cut,...startRunningAt(cut,0)};near(first.scene.keyframes.x[0].time,0);near(sceneAt(first.scene,0).place.x,30);near(sceneAt(first.scene,3).place.x,60);validateProject({...createProject(),clips:[first]});
});
test('damaged and foreign simulations are refused',()=>{
  const bad=(change,message)=>assert.throws(()=>project([clip(change)]),message);
  bad({scene:undefined},/lost its settings/);bad({scene:scene('smoke',{version:2})},/newer version/);bad({scene:{...scene(),kind:'lava'}},/newer version/);bad({scene:scene('smoke',{order:'depth'})},/only FluxFoto/);
  bad({scene:scene('smoke',{keyframes:{wind:[key(0,1)]}})},/cannot be animated/);bad({scene:scene('smoke',{keyframes:{x:[key(0,1),key(0,2)]}})},/share one moment/);bad({scene:scene('smoke',{keyframes:{x:[key(0,900)]}})},/Invalid simulation/);
  bad({track:'A1'},/video track/);bad({scene:scene('smoke',{behind:'gone'})},/lost its outline/);
});
test('a selection it goes behind is kept with it, and removed with it',()=>{
  const assets=[{id:'src',type:'video',name:'v',src:'',width:320,height:180,duration:20,fps:FPS}],outlines=[{id:'o',name:'Selection 1',assetId:'src',fps:FPS,first:0,frames:[encodeLoops([[.1,.1,.5,.1,.5,.5]])]}];
  assert.equal(project([clip({scene:scene('smoke',{behind:'o'})})],{assets,outlines}).outlines.length,1);assert.ok(!('outlines' in project([clip()],{assets,outlines})));
});
test('exchange formats leave simulations out and say so, and the assistant reads a summary',()=>{
  const p=project([clip(),makeClip('title',{id:'t'})]),motion=toMotion(p);assert.equal(motion.compositions[0].layers.length,1);assert.deepEqual(motion.warnings,[EFFECTS_STAY]);assert.match(EFFECTS_STAY,/simulations/);
  const edl=exportEDL(p);assert.ok(!/Smoke/.test(edl.text));assert.ok(edl.warnings.some(w=>/simulations/.test(w)));
  const seen=getAIContext(p).clips.find(c=>c.id==='s').scene;assert.equal(seen.simulation,'Smoke');assert.deepEqual(seen.animated,['x']);
  const small=setSequenceFormat(p,{width:960,height:540}).clips.find(c=>c.id==='s');assert.equal(small.width,960);assert.deepEqual(small.scene,p.clips.find(c=>c.id==='s').scene);
});
