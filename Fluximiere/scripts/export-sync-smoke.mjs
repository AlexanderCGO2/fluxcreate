// A long export with effects, made through the export dialog: does the sound stay with the picture?
// Footage flashes white for one frame and clicks at the same moment. Both are read back from the finished movie.
// --seconds=60 --fps=30 (29.97 works too) --size=1920x1080 --container=mp4|webm --save=file
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serve} from './serve.mjs';
import {createProject,makeClip} from '../src/model.mjs';
import {newEffect} from '../../FluxFX/format.mjs';

const option=(name,value)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3)??value;
const seconds=Number(option('seconds',60)),typed=Number(option('fps',30)),FPS=Number.isInteger(typed)?typed:Math.round(typed)*1000/1001,[W,H]=option('size','1920x1080').split('x').map(Number),container=option('container','mp4');
const root=fileURLToPath(new URL('../',import.meta.url)),name=`export-sync-${process.pid}.js`,bundle=fileURLToPath(new URL(`../dist/${name}`,import.meta.url));
await build({stdin:{contents:"export {encodeBinaryProject} from './src/binary-project.mjs';export * from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge',server=await serve(0),browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true});
const total=Math.round(seconds*FPS),spare=Math.round(2*FPS),length=total+spare;
// Uneven gaps, so a sound that is one flash off cannot pass for a match.
const flashes=[];for(let f=Math.round(FPS/2),i=0;f<length;f+=Math.round(FPS*(1.1+(i*7%5)*.23)),i++)flashes.push(f);
const key=(time,value)=>({time,value,ease:'linear'}),fx={version:1,effects:[
 newEffect('exposure',{id:'a',settings:{stops:0},keyframes:{stops:[key(0,-.4),key(seconds,.4)]}}),newEffect('color-wheels',{id:'b',settings:{shadowsHue:200,shadowsAmount:40}}),
 newEffect('glow',{id:'c',settings:{amount:35}}),newEffect('vignette',{id:'d',settings:{amount:40}}),newEffect('grain',{id:'e',settings:{amount:20,seed:3}})]};
// Eight pieces of the same shot. Every cut skips a few frames of footage, which moves all later sound as well.
const cuts=Array.from({length:9},(_,i)=>Math.round(total*i/8)),pieces=cuts.slice(0,8).map((start,i)=>({start,frames:cuts[i+1]-start,from:start+i*5}));
const project={...createProject(),name:'Export sync',width:W,height:H,fps:FPS,duration:total/FPS,assets:[{id:'src',type:'video',name:'flashes',src:'',width:W,height:H,duration:length/FPS,fps:FPS}],
 clips:pieces.map((p,i)=>makeClip('video',{id:`c${i}`,name:`piece ${i+1}`,assetId:'src',start:p.start/FPS,duration:p.frames/FPS,sourceIn:p.from/FPS,width:W,height:H,x:W/2,y:H/2,fx,...(p.start?{fxOffset:p.start/FPS}:{})}))};
const expected=pieces.flatMap(p=>flashes.filter(f=>f>=p.from&&f<p.from+p.frames).map(f=>p.start+f-p.from));
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(60000);
try{
 await page.addInitScript(()=>{const make=URL.createObjectURL;URL.createObjectURL=blob=>{if(blob?.type?.startsWith('video/'))globalThis.lastMovie=blob;return make.call(URL,blob);};});
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 console.log(`Footage: ${W} x ${H}, ${FPS.toFixed(3)} frames a second, ${length} frames, ${flashes.length} flashes`);
 await page.evaluate(async([script,project,W,H,FPS,length,flashes])=>{
  const api=await import(script);
  // Reads the flashes and clicks of a movie back, with the times written in the file.
  globalThis.readBack=async blob=>{const input=new api.Input({source:new api.BlobSource(blob),formats:api.ALL_FORMATS}),video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack(),light=[],clicks=[];
   const small=document.createElement('canvas');small.width=32;small.height=18;const x=small.getContext('2d',{willReadFrequently:true});
   for await(const {canvas,timestamp} of new api.CanvasSink(video,{width:32,height:18,fit:'fill'}).canvases()){x.drawImage(canvas,0,0);const d=x.getImageData(0,0,32,18).data;let sum=0;for(let i=0;i<d.length;i+=4)sum+=d[i]+d[i+1]+d[i+2];light.push([timestamp,sum/(32*18*3)]);}
   let quiet=0,end=0;for await(const {buffer,timestamp} of new api.AudioBufferSink(audio).buffers()){const d=buffer.getChannelData(0);for(let i=0;i<d.length;i++)if(Math.abs(d[i])>.2){const t=timestamp+i/buffer.sampleRate;if(t-quiet>.1||!clicks.length)clicks.push(t);quiet=t;}end=timestamp+buffer.duration;}
   const codecs=[video.codec,audio.codec];input.dispose();return {flashes:light.filter((l,i)=>l[1]>150&&!(light[i-1]?.[1]>150)).map(l=>l[0]),clicks,frames:light.length,picture:light.at(-1)[0]+light[1][0]-light[0][0],sound:end,codecs,size:blob.size};};
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d'),target=new api.BufferTarget(),output=new api.Output({format:new api.WebMOutputFormat(),target}),video=new api.CanvasSource(c,{codec:'vp8',quality:new api.Quality({bitrate:8e6}),keyFrameInterval:1}),audio=new api.AudioBufferSource({codec:'opus',quality:new api.Quality({bitrate:128000})});
  output.addVideoTrack(video,{frameRate:FPS});output.addAudioTrack(audio);await output.start();
  const lit=new Set(flashes),R=48000;let sample=0;
  for(let i=0;i<length;i++){
   const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,`hsl(${i%360} 40% 18%)`);g.addColorStop(1,'#403020');x.fillStyle=lit.has(i)?'#fff':g;x.fillRect(0,0,W,H);
   if(!lit.has(i))for(let k=0;k<6;k++){x.fillStyle=`hsl(${k*60} 50% 35%)`;x.beginPath();x.arc((i*(4+k)+k*W/6)%W,H*(k+1)/7,H/14,0,7);x.fill();}
   await video.add(i/FPS,1/FPS);
   const end=Math.round((i+1)/FPS*R),buffer=new AudioBuffer({length:end-sample,numberOfChannels:1,sampleRate:R}),d=buffer.getChannelData(0);
   for(let n=0;n<d.length;n++)d[n]=.02*Math.sin((sample+n)*.02)+(lit.has(i)&&n<480?.7*Math.sin(n*2*Math.PI*1000/R+1.2):0);await audio.add(buffer);sample=end;
  }
  video.close();audio.close();await output.finalize();const blob=new Blob([target.buffer],{type:'video/webm'});globalThis.source=blob;project.assets[0].blob=blob;
  const file=new File([await api.encodeBinaryProject(project)],'sync.fluximiere'),transfer=new DataTransfer(),input=document.querySelector('input[accept*=".fluximiere"]');transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 },[`/${name}`,project,W,H,FPS,length,flashes]);
 await page.getByRole('button',{name:'Clip: piece 1',exact:true}).waitFor();
 const original=await page.evaluate(()=>readBack(source));assert.equal(original.flashes.length,flashes.length);assert.equal(original.clicks.length,flashes.length);
 const own=original.clicks.map((t,i)=>(t-original.flashes[i])*1000);console.log(`The footage itself: sound minus picture ${Math.min(...own).toFixed(1)} to ${Math.max(...own).toFixed(1)} ms`);
 await page.getByRole('button',{name:/^Export/}).first().click();const began=Date.now(),download=page.waitForEvent('download',{timeout:0});
 await page.getByRole('dialog',{name:'Export sequence'}).getByRole('button',{name:container==='mp4'?/MP4/:/WebM/}).first().click();
 const ticker=setInterval(async()=>{try{console.log(await page.locator('.modal progress + small').textContent({timeout:1000}),`${Math.round((Date.now()-began)/1000)} s`);}catch{}},60000);
 const failed=page.locator('.modal').waitFor({state:'hidden',timeout:0}).then(()=>page.waitForTimeout(3000)).then(()=>null),result=await Promise.race([download,failed]);clearInterval(ticker);
 if(!result)throw Error(`The export did not finish: ${await page.locator('body').innerText().then(t=>t.slice(0,600))}`);
 const took=(Date.now()-began)/1000;if(option('save'))await result.saveAs(option('save'));
 const movie=await page.evaluate(()=>readBack(lastMovie));
 console.log(`Movie: ${movie.codecs.join(' + ')}, ${movie.frames} frames, ${(movie.size/1e6).toFixed(1)} MB, made in ${took.toFixed(0)} s`);
 assert.equal(movie.frames,total);assert.equal(movie.flashes.length,expected.length,'every flash is in the movie');assert.equal(movie.clicks.length,expected.length,'every click is in the movie');
 assert.ok(expected.length>1,'use a longer test'); const late=movie.clicks.map((t,i)=>(t-movie.flashes[i])*1000),placed=movie.flashes.map((t,i)=>Math.abs(t*FPS-expected[i])),frame=1000/FPS;
 console.log(`${expected.length} flashes, sound minus picture: first ${late[0].toFixed(1)} ms, last ${late.at(-1).toFixed(1)} ms, range ${Math.min(...late).toFixed(1)} to ${Math.max(...late).toFixed(1)} ms (one frame is ${frame.toFixed(1)} ms)`);
 console.log(`Picture ends at ${movie.picture.toFixed(3)} s, sound at ${movie.sound.toFixed(3)} s`);
 assert.ok(Math.max(...placed)<.1,`every flash is on its own frame: ${Math.max(...placed)}`);assert.ok(Math.max(...late.map(Math.abs))<=frame,'the sound stays within one frame');assert.deepEqual(errors,[]);
 console.log('PASS the sound stays within one frame of the picture to the end');
}finally{await browser.close();server.close();await fs.rm(bundle,{force:true});}
