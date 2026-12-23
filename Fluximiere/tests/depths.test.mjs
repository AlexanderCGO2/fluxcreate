import test from 'node:test';
import assert from 'node:assert/strict';
import {newEffect} from '../../FluxFX/format.mjs';
import {createProject,makeClip,validateProject,splitClip,cloneProject} from '../src/model.mjs';
import {DepthBuilder,decodeDepth,depthPicture,missingDepth,normalizeDepths,packCodes,photoDepth,shrinkDepth,unpackCodes} from '../src/depths.mjs';
import {showsEffects,stackAt} from '../src/effects.mjs';

const W=40,H=20,info={assetId:'src',fps:30};
const slope=(low,high)=>Float32Array.from({length:W*H},(_,i)=>low+(high-low)*(i%W)/(W-1));
const near=(a,b,d=.01)=>assert.ok(Math.abs(a-b)<=d,`${a} is not ${b}`);
const ends=(record,index)=>{const v=decodeDepth(depthPicture(record,index));return [v[0],v[W-1]];};

test('a map comes back exactly, whatever is in it',()=>{
  let seed=7;const random=()=>(seed=seed*1103515245+12345&0x7fffffff)/0x7fffffff;
  for(const make of [()=>0,i=>i%40,()=>Math.round((random()-.5)*2000),i=>i===5?-90000:3]){const q=Int32Array.from({length:W*H},(_,i)=>make(i));assert.deepEqual(unpackCodes(packCodes(q,W,H),W,H),q);}
  const text=packCodes(Int32Array.from({length:W*H},(_,i)=>i),W,H);assert.throws(()=>unpackCodes(text.slice(0,20),W,H),/damaged/);
  assert.deepEqual([...shrinkDepth(Float32Array.of(0,2,4,6,0,2,4,6),4,2,2,1)],[1,5]);near(shrinkDepth(Float32Array.of(0,3,6),3,1,2,1)[0],1);
});
test('one scale holds for a whole shot, and a cut starts a new one',()=>{
  const b=new DepthBuilder(null,info);b.add(10,slope(0,5),W,H);b.add(11,slope(0,10),W,H);b.add(12,slope(100,101),W,H,{cut:true});const r=b.record;
  assert.deepEqual(r.shots.map(s=>[s.first,s.frames.length]),[[10,2],[12,1]]);near(ends(r,10)[1],.5);near(ends(r,11)[1],1);near(ends(r,12)[0],0);near(ends(r,12)[1],1);
  // Outside of what was measured the nearest measured picture stands still.
  assert.equal(depthPicture(r,3).text,r.shots[0].frames[0]);assert.equal(depthPicture(r,99).text,r.shots[1].frames[0]);assert.deepEqual(missingDepth(r,8,14),[8,9,13,14]);
});
test('small flicker is softened, movement passes at once',()=>{
  const b=new DepthBuilder(null,info),base=slope(0,10);b.add(0,base,W,H);b.add(1,base.map((v,i)=>i===5*W+20?0:v+.1),W,H);const a=decodeDepth(depthPicture(b.record,0)),c=decodeDepth(depthPicture(b.record,1));
  near(c[3]-a[3],.0035,.002);near(c[5*W+20],0,.02);
});
test('stopping and going on later gives the same scale, also when the start is added last',()=>{
  const pictures=[slope(0,8),slope(0,9),slope(0,10),slope(0,9)],all=new DepthBuilder(null,info);pictures.forEach((p,i)=>all.add(i,p,W,H));
  const first=new DepthBuilder(null,info);first.add(0,pictures[0],W,H);first.add(1,pictures[1],W,H);const saved=JSON.stringify(first.record),second=new DepthBuilder(first.record,info);second.add(2,pictures[2],W,H);second.add(3,pictures[3],W,H);
  assert.equal(JSON.stringify(first.record),saved);for(let i=0;i<4;i++)near(ends(second.record,i)[1],ends(all.record,i)[1],.01);
  const late=new DepthBuilder(null,info);late.add(2,pictures[2],W,H);late.add(1,pictures[0],W,H);assert.ok(late.has(1));late.join(2);near(ends(late.record,1)[1],.8);near(ends(late.record,2)[1],1);
});
const asset={id:'src',type:'video',name:'v',src:'data:video/webm;base64,AA==',width:320,height:180,duration:20,fps:30};
const record=()=>{const b=new DepthBuilder(null,info);for(let i=0;i<5;i++)b.add(i,slope(0,5+i),W,H);return b.record;};
const project=(clips,more={})=>validateProject({...createProject(),assets:[asset],clips,duration:20,depths:[record()],...more});
const clip=(extra={})=>makeClip('video',{id:'a',assetId:'src',duration:3,muted:true,fx:{version:1,effects:[newEffect('depth-blur',{settings:{radius:50}})]},...extra});
test('depth is saved with the project and refused by earlier versions',()=>{
  const p=project([clip()]);assert.equal(p.version,6);assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))),p);
  assert.equal(validateProject(p).depths[0],p.depths[0],'a checked map is not read again');assert.equal(cloneProject(p).depths,p.depths);assert.equal(splitClip(p,'a',1).depths[0],p.depths[0]);
  assert.equal(project([clip({fx:null})]).version,6,'measured depth stays while its footage is in use');
  const none=project([makeClip('card')]);assert.ok(!none.depths);assert.equal(none.version,1);assert.equal(project([clip()],{depths:undefined}).version,6);
});
test('damaged depth is refused',()=>{
  const bad=change=>{const r=JSON.parse(JSON.stringify(record()));change(r);assert.throws(()=>project([clip()],{depths:[r]}),/depth map/i);};
  bad(r=>{r.width=1;});bad(r=>{r.shots=[];});bad(r=>{r.shots[0].frames[1]='<b>';});bad(r=>{r.shots[0].step=0;});bad(r=>{r.shots[0].high=r.shots[0].low;});bad(r=>{r.shots.push(r.shots[0]);});bad(r=>{r.fps=0;});
  assert.throws(()=>project([clip()],{depths:[record(),record()]}),/two depth maps/);assert.throws(()=>normalizeDepths([record()],[clip()],100),/too much depth/);
  assert.throws(()=>project([makeClip('card',{fx:clip().fx})]),/footage or a photo/);
});
test('a depth effect shows once there is depth',()=>{
  const c=project([clip()]).clips[0];assert.equal(showsEffects(c),false);assert.equal(showsEffects(c,true),true);
  const picture=depthPicture(record(),2);assert.equal(stackAt(c,1,30,{depth:picture}).depth,picture);assert.ok(!('depth' in stackAt(c,1,30)));
});
test('the map of a photo keeps its values',()=>{const r=photoDepth('p',slope(0,1),W,H,'From FluxFoto'),[a,b]=ends(r,0);near(a,0,.001);near(b,1,.001);normalizeDepths([r],[{type:'image',assetId:'p'}]);});
