import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,parseProject,applyPatch,describeCommand} from '../src/engine/project.ts';
import {pictureSize,sameFraming,pictureDefaults} from '../src/engine/picture.ts';
import {buildSceneContext} from '../src/flux/context.ts';
import {planChange} from '../server/planner.mjs';
import {exportExchange} from '../src/hosted/exchange.mjs';

const media=(over={})=>({hash:'a'.repeat(64),kind:'image',name:'private-client-photo.jpg',width:3000,height:2000,...over});
const picture=(over={})=>({source:media(),...pictureDefaults(25),...over});
const patch=(project,...commands)=>applyPatch(project,{baseRevision:project.revision,summary:'Change picture',commands});
const blank=()=>createProject(crypto.randomUUID(),'motion');

test('scenes saved before pictures existed open without a picture field',()=>{
  const saved=JSON.parse(JSON.stringify(blank()));
  assert.deepEqual(parseProject(saved),saved);
  assert.equal('picture' in parseProject(saved),false);
});
test('a scene keeps its picture, mask and depth through save and reload',()=>{
  const value=picture({mask:media({hash:'b'.repeat(64)}),depth:media({hash:'c'.repeat(64),kind:'video',duration:4})});
  const next=patch(blank(),{op:'picture',value});
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(next))).picture,value);
});
test('removing a picture restores a scene without the field',()=>{
  const next=patch(patch(blank(),{op:'picture',value:picture()}),{op:'picture',value:null});
  assert.equal('picture' in next,false);
});
test('a far distance that is not behind the near distance is rejected',()=>{
  assert.throws(()=>patch(blank(),{op:'picture',value:picture({near:20,far:20})}),/far/i);
});
test('a mask with different framing from the picture is rejected',()=>{
  assert.throws(()=>patch(blank(),{op:'picture',value:picture({mask:media({width:1000,height:1000})})}),/framing/i);
});
test('mask framing tolerates the rounding of a smaller copy',()=>{
  assert.equal(sameFraming({width:4032,height:3024},{width:1024,height:768}),true);
  assert.equal(sameFraming({width:1920,height:1080},{width:518,height:294}),true);
  assert.equal(sameFraming({width:1920,height:1080},{width:1080,height:1920}),false);
});
test('picture exports keep the framing, stay even and fit the renderer',()=>{
  assert.deepEqual(pictureSize({width:1920,height:1080}),{width:1920,height:1080});
  assert.deepEqual(pictureSize({width:6000,height:4000}),{width:3840,height:2560});
  assert.deepEqual(pictureSize({width:3000,height:4000}),{width:2880,height:3840});
  assert.deepEqual(pictureSize({width:1001,height:667}),{width:1000,height:666});
  assert.deepEqual(pictureSize({width:6000,height:4000},1280),{width:1280,height:852});
});
test('picture file names stay out of history text and AI context',()=>{
  const command={op:'picture',value:picture()},next=patch(blank(),command);
  assert.doesNotMatch(describeCommand(command,next),/private-client/);
  assert.doesNotMatch(JSON.stringify(buildSceneContext(next,'softer',[],[],[],[])),/private-client/);
});
test('a scene with a picture can still be shared through Flux exchange',()=>{
  const next=patch(createProject(crypto.randomUUID(),'blank'),{op:'picture',value:picture()});
  assert.deepEqual(exportExchange(next,[],undefined).exchange.snapshots.fluxini.project.picture,next.picture);
});
test('objects where the camera looks start behind the subject and inside the depth range',()=>{
  for(const distance of [3,25,160]){const p=pictureDefaults(distance);assert.ok(p.near<p.subject&&p.subject<distance&&p.far>Math.min(distance,400),JSON.stringify(p));}
});
test('an AI proposal cannot replace or remove the picture',async()=>{
  const project=patch(blank(),{op:'picture',value:picture()}),memory={assemble:()=>({tokenEstimate:1})};
  for(const command of [{op:'picture',value:null},{op:'picture',value:picture()}])
    await assert.rejects(()=>planChange(project,'Change the picture',memory,async()=>({object:{summary:'Swap',commands:[command]}})),{name:'ZodError'});
});
