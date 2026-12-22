// Numbered footage: every source frame carries its own index as a row of black/white blocks,
// so a wrong, repeated or blank frame is read back as a wrong number instead of being judged by eye.
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serve} from './serve.mjs';
import {createProject,makeClip,toMotion} from '../src/model.mjs';
import {encodeProject} from '../../FluxCreate/shared/browser.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),bundle=fileURLToPath(new URL('../dist/frame-test.js',import.meta.url));
await build({stdin:{contents:"export * from './src/renderer.mjs';export {exportStill} from './src/video-export.mjs';export {Input,BlobSource,ALL_FORMATS,CanvasSink,Output,WebMOutputFormat,Mp4OutputFormat,BufferTarget,CanvasSource,Quality,canEncodeVideo} from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge';
const server=await serve(0),browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const failures=[];
const check=(name,run)=>{try{run();console.log('PASS',name);}catch(error){failures.push(name);console.log('FAIL',name,'\n    ',error.message.split('\n').slice(0,12).join('\n     '));}};
const NTSC30=30000/1001,NTSC24=24000/1001;
/** Runs of consecutive source frames, each starting where the previous one ended on the timeline. */
function cutProject(fps,runs,source,extra={}){let at=0;const clips=runs.map(([from,count],i)=>{const clip=makeClip('video',{id:'c'+i,name:'Cut '+i,assetId:'src',start:at,duration:count/fps,sourceIn:from/fps,width:320,height:180,x:160,y:90,muted:true});at=clip.start+clip.duration;return clip;});
  return {...createProject(),width:320,height:180,fps,duration:at,name:'Frame reference',background:'#ff0000',assets:[{id:'src',type:'video',name:'numbers',src:source,width:320,height:180,duration:4,fps}],clips,...extra};}
const expected=runs=>runs.flatMap(([from,count])=>Array.from({length:count},(_,i)=>from+i));
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 await page.evaluate(async()=>{
  const api=await import('/frame-test.js');
  const read=canvas=>{const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(canvas,0,0,320,180);let value=0;
   for(let bit=0;bit<8;bit++){const p=x.getImageData(bit*40+20,90,1,1).data;if(p[0]>20&&p[0]<60&&p[2]>p[0]+5)return 'loading';if(p[0]>150&&p[1]<100)return 'blank';if(p[0]>128)value|=1<<bit;}return value;};
  globalThis.frameTest={api,read,
   async source(fps,count,container='webm'){const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const x=canvas.getContext('2d'),target=new api.BufferTarget(),output=new api.Output({format:container==='mp4'?new api.Mp4OutputFormat():new api.WebMOutputFormat(),target}),quality=new api.Quality({bitrate:3e6});
    const video=new api.CanvasSource(canvas,{codec:container==='mp4'?'avc':'vp8',quality,keyFrameInterval:1});output.addVideoTrack(video,{frameRate:fps});await output.start();
    for(let i=0;i<count;i++){for(let bit=0;bit<8;bit++){x.fillStyle=i>>bit&1?'#fff':'#000';x.fillRect(bit*40,0,40,180);}await video.add(i/fps,1/fps);}video.close();await output.finalize();
    const blob=new Blob([target.buffer],{type:'video/'+container});return new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(blob);});},
   async exported(project){let blob;try{blob=await api.exportWebM(project);}catch(error){return 'Export failed: '+error.message;}const input=new api.Input({source:new api.BlobSource(blob),formats:api.ALL_FORMATS}),track=await input.getPrimaryVideoTrack(),frames=[];for await(const item of new api.CanvasSink(track,{poolSize:2}).canvases())frames.push(read(item.canvas));input.dispose();return frames;},
   async still(project,time){const bitmap=await createImageBitmap(await api.exportStill(project,time));return read(bitmap);},
   monitor:()=>read(document.querySelector('.monitor-wrap canvas')),
   // Wait until the picture has stopped changing, so a slow seek is not mistaken for a wrong frame.
   async settled(){let last,same=0;for(let i=0;i<100&&same<4;i++){await new Promise(resolve=>setTimeout(resolve,20));const now=this.monitor();same=now===last&&now!=='loading'?same+1:0;last=now;}return last;}};
 });
 const source=(fps,count,container)=>page.evaluate(([f,n,c])=>frameTest.source(f,n,c),[fps,count,container]);
 const runs=[[7,1],[20,2],[40,3],[3,10],[60,7],[11,13],[80,1],[90,17],[30,11],[5,23]];
 for(const [label,fps]of [['24',24],['25',25],['30',30],['29.97',NTSC30],['23.976',NTSC24],['60',60]]){
  const project=cutProject(fps,runs,await source(fps,120)),frames=await page.evaluate(p=>frameTest.exported(p),project);
  check(`export at ${label} fps shows the exact source frame of every cut`,()=>assert.deepEqual(frames,expected(runs)));
 }
 const short=cutProject(30,[[0,33]],await source(30,120));short.duration=1.1;const count=await page.evaluate(p=>frameTest.exported(p),short);
 check('a 1.1 second sequence at 30 fps exports 33 frames',()=>assert.equal(count.length,33));
 const slow=cutProject(30,[[10,40]],await source(30,120));slow.clips[0].playbackRate=.5;const slowed=await page.evaluate(p=>frameTest.exported(p),slow);
 check('half speed holds each source frame for exactly two frames',()=>assert.deepEqual(slowed,Array.from({length:40},(_,i)=>10+Math.floor(i/2))));
 if(await page.evaluate(()=>frameTest.api.canEncodeVideo('avc',{width:320,height:180}))){const mp4=cutProject(NTSC30,runs,await source(NTSC30,120,'mp4')),frames=await page.evaluate(p=>frameTest.exported(p),mp4);check('MP4 footage at 29.97 fps shows the exact source frame of every cut',()=>assert.deepEqual(frames,expected(runs)));}
 else console.log('SKIP MP4 footage: this browser has no H.264 encoder');

 // Stills are made from a fresh decoder each time, so repeat them enough to expose a late picture.
 const stillRuns=[[7,1],[20,2],[40,3],[3,10],[60,7]],stillProject=cutProject(30,stillRuns,await source(30,120)),wrong=await page.evaluate(async([p,numbers])=>{const wrong=[];for(let round=0;round<8;round++)for(let i=0;i<numbers.length;i++){const got=await frameTest.still(p,i/p.fps);if(got!==numbers[i])wrong.push([numbers[i],got]);}return wrong;},[stillProject,expected(stillRuns)]);
 check('184 still exports all show their exact frame',()=>assert.deepEqual(wrong,[]));

 // The program monitor, driven by the keyboard as an editor would.
 for(const [label,fps]of [['60',60],['30',30],['30 again',30],['29.97',NTSC30]]){
  const steps=[[7,1],[20,2],[40,3],[3,10],[60,7]],project=cutProject(fps,steps,await source(fps,120));
  await page.locator('input[accept*=".fluximiere"]').setInputFiles({name:'frames.fluximiere',mimeType:'application/json',buffer:Buffer.from(encodeProject('fluximiere',project,toMotion(project)))});
  await page.getByRole('button',{name:'Clip: Cut 0',exact:true}).waitFor();await page.waitForTimeout(400);
  const seen=[],stills=[],numbers=expected(steps);
  for(let i=0;i<numbers.length;i++){if(i)await page.keyboard.press('ArrowRight');seen.push(await page.evaluate(()=>frameTest.settled()));stills.push(await page.evaluate(([p,t])=>frameTest.still(p,t),[project,i/fps]));}
  check(`stepping the monitor at ${label} fps shows every frame once`,()=>assert.deepEqual(seen,numbers));
  check(`still export at ${label} fps matches`,()=>assert.deepEqual(stills,numbers));
 }
 await page.keyboard.press('Home');
 const ruler=await page.locator('.time-ruler').boundingBox(),onScreen=[];
 for(const part of [.13,.37,.52,.71,.93]){await page.mouse.click(ruler.x+ruler.width*part,ruler.y+12);onScreen.push(await page.evaluate(()=>frameTest.settled()));}
 const last=cutProject(NTSC30,[[7,1],[20,2],[40,3],[3,10],[60,7]],''),wanted=expected([[7,1],[20,2],[40,3],[3,10],[60,7]]);
 check('clicking the ruler lands on a whole frame',()=>assert.deepEqual(onScreen,[.13,.37,.52,.71,.93].map(p=>wanted[Math.round(p*last.duration*last.fps)])));
 check('no page errors',()=>assert.deepEqual(errors,[]));
 if(failures.length){console.log(`${failures.length} frame-timing checks failed.`);process.exitCode=1;}else console.log('All frame-timing checks passed.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await fs.rm(bundle,{force:true});}
