// Plays numbered footage in the real editor and compares the picture on the monitor with the sound clock.
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serve} from './serve.mjs';
import {createProject,makeClip,toMotion} from '../src/model.mjs';
import {encodeProject} from '../../FluxCreate/shared/browser.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),bundle=fileURLToPath(new URL('../dist/sync-test.js',import.meta.url));
await build({stdin:{contents:"export {exportWebM} from './src/renderer.mjs';export {Input,BlobSource,ALL_FORMATS,CanvasSink,Output,WebMOutputFormat,BufferTarget,CanvasSource,Quality} from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge',report=process.argv.includes('--report'),FPS=30;
const server=await serve(0),browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));let failed=0;
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 const source=await page.evaluate(async fps=>{const api=await import('/sync-test.js'),canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const x=canvas.getContext('2d'),target=new api.BufferTarget(),output=new api.Output({format:new api.WebMOutputFormat(),target}),video=new api.CanvasSource(canvas,{codec:'vp8',quality:new api.Quality({bitrate:4e6}),keyFrameInterval:2});
  output.addVideoTrack(video,{frameRate:fps});await output.start();for(let i=0;i<250;i++){for(let bit=0;bit<8;bit++){x.fillStyle=i>>bit&1?'#fff':'#000';x.fillRect(bit*160,0,160,720);}await video.add(i/fps,1/fps);}video.close();await output.finalize();
  return new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([target.buffer],{type:'video/webm'}));});},FPS);
 async function play(name,runs,rate=1,limits){
  let at=0;const clips=runs.map(([from,count],i)=>{const c=makeClip('video',{id:'c'+i,name:'Cut '+i,assetId:'src',start:at,duration:count/FPS,sourceIn:from/FPS,playbackRate:rate,width:320,height:180,x:160,y:90,muted:true});at=c.start+c.duration;return c;});
  const project={...createProject(),width:320,height:180,fps:FPS,duration:at,name,assets:[{id:'src',type:'video',name:'numbers',src:source,width:320,height:180,duration:250/FPS,fps:FPS}],clips};
  await page.locator('input[accept*=".fluximiere"]').setInputFiles({name:'sync.fluximiere',mimeType:'application/json',buffer:Buffer.from(encodeProject('fluximiere',project,toMotion(project)))});
  await page.getByRole('heading',{name:'Sequence',exact:true}).waitFor();await page.waitForTimeout(500);await page.getByRole('button',{name:'Go to start',exact:true}).click();await page.waitForTimeout(200);
  const samples=await page.evaluate(async seconds=>{const canvas=document.querySelector('.monitor-wrap canvas'),x=canvas.getContext('2d'),label=document.querySelector('.current-time'),out=[];document.querySelector('.play-button').click();const until=performance.now()+seconds*1000+700;
   while(performance.now()<until){await new Promise(requestAnimationFrame);const t=label.textContent.split(':').map(Number),frame=(t[1]*60+t[2])*30+t[3];let value=0;for(let bit=0;bit<8;bit++){const p=x.getImageData(bit*40+20,90,1,1).data;if(p[2]>p[0]+5&&p[0]<60){value=null;break;}if(p[0]>128)value|=1<<bit;}if(document.querySelector('.play-button').getAttribute('aria-label')==='Pause')out.push([frame,value]);}return out;},at);
  const starts=clips.map(c=>Math.round(c.start*FPS)),lags=[],cuts=[];let blank=0;
  // The playhead stops one frame past the last picture, where nothing is on the timeline. That is not a blank.
  const end=Math.round(at*FPS);
  for(const [frame,value]of samples){if(!frame||frame>=end)continue;const i=starts.findLastIndex(s=>s<=frame),into=frame-starts[i];if(value===null){blank++;if(report)console.log('  blank at frame',frame,'sample',samples.findIndex(s=>s[1]===null));cuts.push(99);continue;}const lag=(Math.floor(runs[i][0]+into*rate+1e-6)-value)/rate;lags.push(lag);if(i&&into<6)cuts.push(lag);}
  const sorted=lags.map(Math.abs).sort((a,b)=>a-b),q=p=>sorted[Math.floor((sorted.length-1)*p)],off=samples.length?1-lags.filter(l=>Math.abs(l)<=1).length/(lags.length+blank):1;
  const result={samples:samples.length,median:q(.5),p95:q(.95),worst:q(1),blank,moreThanOneFrameOff:+off.toFixed(3)};console.log(name,JSON.stringify(result));if(report)console.log('  lag by sample:',lags.join(' '));
  if(limits)try{assert.ok(samples.length>20);assert.ok(result.median<=limits.median);assert.ok(result.p95<=limits.p95);assert.ok(result.worst<=limits.worst);assert.ok(blank<=limits.blank,`${blank} blank samples`);console.log('PASS',name);}catch(e){failed++;console.log('FAIL',name,e.message);}
  return project;
 }
 const limits={median:1,p95:2,worst:3,blank:0};
 await play('one long clip',[[0,150]],1,limits);
 const cuts=await play('ten quick cuts',[[7,15],[90,15],[40,15],[200,15],[3,15],[120,15],[60,15],[180,15],[20,15],[150,15]],1,limits);
 await play('half speed',[[10,120]],.5,limits);
 await play('double speed',[[0,60],[100,60]],2,limits);
 // Real-time export plays the same way, so its cuts must not be blank either.
 const recorded=await page.evaluate(async project=>{const api=await import('/sync-test.js'),blob=await api.exportWebM(project,()=>{},undefined,{mode:'realtime'}),input=new api.Input({source:new api.BlobSource(blob),formats:api.ALL_FORMATS}),track=await input.getPrimaryVideoTrack();let frames=0,blank=0;
  for await(const {canvas}of new api.CanvasSink(track,{poolSize:2}).canvases()){frames++;const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(canvas,0,0,320,180);const p=x.getImageData(20,90,1,1).data;if(p[0]>20&&p[0]<60&&p[2]>p[0]+5)blank++;}input.dispose();return {frames,blank};},cuts);
 try{assert.ok(recorded.frames>100);assert.equal(recorded.blank,0);console.log('PASS real-time export has no blank frames at cuts',JSON.stringify(recorded));}catch(e){failed++;console.log('FAIL real-time export',JSON.stringify(recorded));}
 assert.deepEqual(errors,[]);if(failed)process.exitCode=1;
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await fs.rm(bundle,{force:true});}
