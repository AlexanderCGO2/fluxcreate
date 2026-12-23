import test from 'node:test';
import assert from 'node:assert/strict';
import {newEffect} from '../../FluxFX/format.mjs';
import {createProject,makeClip,validateProject,splitClip,getAIContext} from '../src/model.mjs';
import {newArea,areaAt,encodeLoops,decodeLoops,traceScores,withFrames,outlineText,normalizeArea} from '../src/areas.mjs';
import {stackAt,keyframeTimes,encodeLook,readLookFile} from '../src/effects.mjs';
import {clipSourceTime} from '../src/frame-time.mjs';

const FPS=30,asset={id:'src',type:'video',name:'v',src:'data:video/webm;base64,AA==',width:320,height:180,duration:20,fps:FPS};
const loop=x=>encodeLoops([[x,.2,x+.2,.2,x+.2,.6,x,.6]]),left=text=>Math.min(...decodeLoops(text)[0].filter((_,i)=>i%2===0));
const outline=(n=60)=>({id:'o',name:'Selection 1',assetId:'src',fps:FPS,first:150,frames:Array.from({length:n},(_,i)=>loop(i/100))});
const fx=area=>({version:1,effects:[{...newEffect('exposure',{id:'e',settings:{stops:2}}),area}]});
const project=(clips,outlines)=>validateProject({...createProject(),version:4,assets:[asset],clips,duration:20,...(outlines?{outlines}:{})});
const video=(extra={})=>makeClip('video',{id:'a',name:'a',assetId:'src',duration:2,sourceIn:5,fx:fx(newArea('outline',{outline:'o'})),...extra});
const shown=(p,time)=>{const c=p.clips.find(c=>c.start<=time+1e-9&&c.start+c.duration>time+1e-9);return left(stackAt(c,time,FPS,{outlines:p.outlines,sourceTime:clipSourceTime(c,time)}).effects[0].area.data);};
const near=(a,b,by=.001)=>assert.ok(Math.abs(a-b)<by,`${a} is not ${b}`);

test('a traced outline has the right size, keeps holes, and survives storage',()=>{
  const n=256,scores=new Float32Array(n*n);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const d=Math.hypot(x+.5-128,y+.5-128);scores[y*n+x]=Math.min(60-d,d-20);}
  const loops=decodeLoops(encodeLoops(traceScores(scores,n,n))),size=l=>{let t=0;for(let i=0;i<l.length;i+=2){const j=(i+2)%l.length;t+=l[i]*l[j+1]-l[j]*l[i+1];}return t/2*n*n;};
  assert.equal(loops.length,2);const [outer,hole]=loops.map(size).sort((a,b)=>Math.abs(b)-Math.abs(a));near(Math.abs(outer),Math.PI*3600,60);near(Math.abs(hole),Math.PI*400,20);assert.ok(outer*hole<0);
  assert.deepEqual(traceScores(new Float32Array(n*n).fill(-1),n,n),[]);assert.equal(encodeLoops([]),'');
  const full=traceScores(new Float32Array(n*n).fill(5),n,n);assert.equal(full.length,1);assert.equal(Math.max(...full[0]),1);assert.equal(Math.min(...full[0]),0);
  assert.throws(()=>decodeLoops('/////w=='),/damaged/);
});
test('an outline stays on its footage through trims, splits and speed changes',()=>{
  const p=project([video()],[outline()]);assert.equal(p.version,4);near(shown(p,0),0);near(shown(p,1),.3);
  const split=splitClip(p,'a',1);assert.equal(split.outlines.length,1);near(shown(split,1),.3);near(shown(split,1.5),.45);
  near(shown(project([video({sourceIn:5.5})],[outline()]),0),.15);near(shown(project([video({playbackRate:.5})],[outline()]),1),.15);
  near(shown(project([video({sourceIn:2})],[outline()]),0),0);near(shown(project([video({sourceIn:9})],[outline()]),0),.59);
});
test('outlines are removed with their last use, and never go missing or onto other footage',()=>{
  assert.ok(!('outlines' in project([video({fx:undefined})],[outline()])));assert.throws(()=>project([video()]),/lost its outline/);
  assert.throws(()=>validateProject({...createProject(),assets:[asset,{...asset,id:'other'}],clips:[video({assetId:'other'})],outlines:[outline()]}),/footage it was made on/);
  assert.throws(()=>project([makeClip('title',{fx:fx(newArea('outline',{outline:'o'}))})],[outline()]),/footage or a photo/);
  assert.throws(()=>project([video()],[{...outline(),frames:['<svg>']}]),/Invalid outline/);
});
test('corrections replace pictures and leave the rest',()=>{
  const o={...outline(5),first:10},f=o.frames,a=loop(.7);
  assert.deepEqual(withFrames(o,12,[a]).frames,[f[0],f[1],a,f[3],f[4]]);assert.deepEqual(withFrames(o,14,[a,a]).frames,[...f.slice(0,4),a,a]);
  const before=withFrames(o,8,[a,a]);assert.equal(before.first,8);assert.deepEqual(before.frames,[a,a,...f]);assert.deepEqual(withFrames(o,17,[a]).frames,[...f,f[4],f[4],a]);
  assert.equal(outlineText({...o,frames:['',a]},0),'','an object out of sight selects nothing');
});
test('shapes move with keyframes on the clock of the clip',()=>{
  const area=newArea('ellipse',{keyframes:{x:[{time:0,value:0},{time:2,value:100}]}}),p=project([makeClip('card',{id:'a',duration:2,fx:fx(area)})]);
  const x=(p,t)=>{const c=p.clips.find(c=>c.start<=t+1e-9&&c.start+c.duration>t+1e-9);return stackAt(c,t,FPS).effects[0].area.data.x;};
  near(x(p,1),50,.01);const split=splitClip(p,'a',1);near(x(split,1.5),75,.01);assert.deepEqual(keyframeTimes(p.clips[0]),[0,2]);assert.equal(areaAt(area,9).x,100);
  assert.equal(p.version,4);assert.deepEqual(validateProject(p),p);
  for(const wrong of [{shape:'star'},{shape:'box',settings:{x:NaN}},{shape:'box',feather:101},{shape:'outline'},{shape:'box',keyframes:{size:[{time:0,value:1}]}}])assert.throws(()=>normalizeArea(wrong));
});
test('looks leave areas behind and the assistant only hears about them',()=>{
  const p=project([video()],[outline()]);assert.ok(!('area' in readLookFile(encodeLook({name:'L',effects:p.clips[0].fx.effects})).looks[0].effects[0]));
  const context=JSON.stringify(getAIContext(p));assert.match(context,/inside an outlined object/);assert.ok(!context.includes(p.outlines[0].frames[3]));
});

test('following tells a cut from movement and finds the best guess',async()=>{
  const {colours,difference,CUT,step,SIDE,insidePoint}=await import('../src/follow.mjs');
  const picture=paint=>{const px=new Uint8ClampedArray(64*36*4);for(let y=0;y<36;y++)for(let x=0;x<64;x++)px.set([...paint(x,y),255],(y*64+x)*4);return colours(px);};
  const street=shift=>picture((x,y)=>x>20+shift&&x<30+shift?[40,40,90]:y>20?[150,140,130]:[200,190,160]),night=picture((x,y)=>y>20?[10,10,30]:[90,20,120]);
  assert.equal(difference(street(0),street(0)).toFixed(3),'0.000');assert.ok(difference(street(0),street(5))<CUT);assert.ok(difference(street(0),night)>CUT);
  const disc=(cx,cy,r)=>Float32Array.from({length:SIDE*SIDE},(_,i)=>r-Math.hypot(i%SIDE-cx,Math.floor(i/SIDE)-cy)),asked=[];
  const ai={ask:async(kind,input)=>{asked.push(input);return {guesses:[disc(60,60,10),disc(102,100,20),disc(128,128,120)],best:2};}};
  const found=await step(ai,'k',disc(100,100,20));assert.ok(found.like>.8);const {points:[[x,y,keep]],box}=asked[0];
  assert.equal(keep,1);assert.ok(Math.abs(x-100.5/SIDE)<.01&&Math.abs(y-100.5/SIDE)<.01);assert.ok(box[0]<80/SIDE&&box[2]>120/SIDE);
  assert.equal(insidePoint(new Float32Array(SIDE*SIDE).fill(-1)),null);
});

test('the last picture of a clip counts, also when the clip ends between two frames',async()=>{
  const {lastMoment,outlineIndex}=await import('../src/areas.mjs'),at=(start,duration)=>outlineIndex({fps:24},lastMoment({start,duration},24));
  assert.equal(at(0,6/24),5);assert.equal(at(0,.2489),5);assert.equal(at(0,5.5/24),5);assert.equal(at(1,1/24),24);assert.equal(at(1,.001),24);
});
