import test from 'node:test';
import assert from 'node:assert/strict';
import {frameIndex,heldTime,snapTime,frameCount,clipFrames,clipShows,clipSourceTime,snapClip,wholeFrames,dragClip,timecode,tidyFrameRate,followClock} from '../src/frame-time.mjs';
import {createProject,makeClip,applyAICommands,setSequenceFormat,importEDL,validateProject} from '../src/model.mjs';

const RATES=[24,25,30,48,50,60,120,24000/1001,30000/1001,60000/1001];

test('every frame time maps back to its own frame at whole and NTSC rates, hours into a sequence',()=>{
  for(const fps of RATES)for(const from of [0,3600*Math.round(fps),86000*Math.round(fps)])for(let i=from;i<from+5000;i++)assert.equal(frameIndex(i/fps,fps),i);
});
test('clips that touch never leave a blank frame or show together, whatever their start and duration add up to',()=>{
  for(const fps of RATES)for(let a=1;a<120;a++)for(let b=1;b<40;b++){
    const left={start:a/fps,duration:b/fps},right={start:left.start+left.duration,duration:3/fps};
    assert.deepEqual(clipFrames(left,fps),[a,a+b]);assert.deepEqual(clipFrames(right,fps),[a+b,a+b+3]);
    assert.equal(clipShows(left,(a+b)/fps,fps),false);assert.equal(clipShows(right,(a+b)/fps,fps),true);
    assert.ok(clipSourceTime({...right,sourceIn:0,playbackRate:1},(a+b)/fps)>=0);
  }
});
test('a time between frames holds the current frame, while an edit goes to the nearest one',()=>{
  assert.equal(heldTime(.99/30,30),0);assert.equal(snapTime(.99/30,30),1/30);
  assert.equal(clipShows({start:1/30,duration:1/30},1.9/30,30),true);
});
test('frame counts ignore rounding noise but keep a partial last frame',()=>{
  assert.equal(frameCount(7/30+2/30,30),9);for(const fps of RATES)for(let a=1;a<200;a++)assert.equal(frameCount(a/fps+7/fps,fps),a+7);
  assert.equal(frameCount(600,30000/1001),17983);assert.equal(wholeFrames(10.02,30),10);assert.equal(wholeFrames(.001,30),1/30);
});
test('measured and typed NTSC rates become exact; other rates are unchanged',()=>{
  assert.equal(tidyFrameRate(29.97),30000/1001);assert.equal(tidyFrameRate(23.98),24000/1001);assert.equal(tidyFrameRate(59.9401),60000/1001);
  assert.equal(tidyFrameRate(24.004),24);assert.equal(tidyFrameRate(12.5),12.5);assert.equal(tidyFrameRate(0),0);
  const p=createProject();assert.equal(setSequenceFormat(p,{fps:29.97}).fps,30000/1001);
  p.fps=29.97;assert.equal(setSequenceFormat(p,{fps:30000/1001}).fps,29.97,'cuts already saved on the rounded grid keep it');assert.equal(validateProject(p).fps,29.97);
});
test('drop-frame labels skip two numbers a minute except every tenth minute, and stay with the clock',()=>{
  const fps=30000/1001,at=frame=>timecode(frame/fps,fps);
  assert.equal(at(1799),'00:00:59;29');assert.equal(at(1800),'00:01:00;02');assert.equal(at(17981),'00:09:59;29');assert.equal(at(17982),'00:10:00;00');
  assert.equal(timecode(3600,fps),'01:00:00;00');assert.equal(timecode(60,60000/1001),'00:00:59;56');assert.equal(timecode(3600/fps,60000/1001).slice(-3,-2),';');
  let previous='';for(let i=0;i<40000;i++){const label=at(i);assert.ok(label>previous,`${label} after ${previous}`);assert.ok(!/:[0-5][1-9]:00;0[01]/.test(label));previous=label;}
});
test('23.976 counts 24 labels a second, whole rates are unchanged, unusual rates follow the clock',()=>{
  assert.equal(timecode(24/(24000/1001),24000/1001),'00:00:01:00');assert.equal(timecode(1.999,30),'00:00:02:00');assert.equal(timecode(3661.5,30),'01:01:01:15');
  assert.equal(timecode(4,12.5),'00:00:04:00');const seen=new Set(Array.from({length:500},(_,i)=>timecode(i/12.5,12.5)));assert.equal(seen.size,500);
});
test('dragging lands the moved edge on a frame even when the clip began off the grid',()=>{
  const clip=makeClip('video',{start:1.01,duration:2.005,sourceIn:1,playbackRate:2}),on=v=>assert.ok(Math.abs(v*30-Math.round(v*30))<1e-9,`${v} is between frames`);
  on(dragClip(clip,'move',.2,30).start);const out=dragClip(clip,'out',-.3,30);on(out.start*0+out.start+out.duration);
  const trimmed=dragClip(clip,'in',.5,30);on(trimmed.start);assert.ok(Math.abs(trimmed.start+trimmed.duration-3.015)<1e-9);assert.ok(Math.abs(trimmed.sourceIn-(1+(trimmed.start-1.01)*2))<1e-9);
  const back=dragClip(clip,'in',-9,30);on(back.start);assert.ok(back.sourceIn>=0&&back.start>=.51);
  const end=dragClip(clip,'in',9,30);on(end.start);assert.ok(end.duration>=.01&&end.start<3.015);
  assert.equal(dragClip(makeClip('title',{start:1,duration:2}),'in',-5,30).start,0);
});
test('AI timing edits land on whole frames and keep fades valid; untouched clips stay as they were',()=>{
  const p=createProject();p.clips.find(c=>c.id==='drift').start=5.011;
  const next=applyAICommands(p,[{type:'updateClip',clipId:'opening',properties:{start:1.017,duration:2.51,fadeIn:2.51,fadeOut:0}},{type:'addTitle',id:'n',properties:{start:3.333,duration:1.111}}]);
  for(const id of ['opening','n']){const c=next.clips.find(c=>c.id===id);assert.deepEqual([c.start*30,(c.start+c.duration)*30].map(v=>Math.abs(v-Math.round(v))<1e-9),[true,true]);assert.ok(c.fadeIn<=c.duration);}
  assert.equal(next.clips.find(c=>c.id==='drift').start,5.011);
  assert.throws(()=>applyAICommands(p,[{type:'updateClip',clipId:'opening',properties:{duration:1,fadeIn:2}}]),/fade/);
});
test('EDL numbers are read as frames at NTSC rates',()=>{
  const {project}=importEDL('TITLE: n\n001  AX V C 00:00:10:00 00:00:12:00 00:01:00:05 00:01:02:05',30000/1001),c=project.clips[0];
  assert.deepEqual(clipFrames(c,project.fps),[1805,1865]);assert.equal(frameIndex(c.sourceIn,project.fps),300);
});
test('a playing picture is steered to the sound: left alone within half a frame, nudged when off, moved only when far',()=>{
  assert.deepEqual(followClock(.01,1,30),{seek:false,rate:1});
  const late=followClock(.1,1,30),early=followClock(-.1,1,30);assert.equal(late.seek,false);assert.ok(late.rate>1&&late.rate<=2);assert.ok(early.rate<1&&early.rate>=.5);
  assert.deepEqual(followClock(.5,1,30),{seek:true,rate:1});assert.equal(followClock(.5,4,30).seek,false,'the gap is judged in sequence time');
  for(const rate of [.1,1,16])for(const behind of [-4,-.2,.2,4]){const next=followClock(behind,rate,30);assert.ok(next.rate>=.0625&&next.rate<=16);}
});
