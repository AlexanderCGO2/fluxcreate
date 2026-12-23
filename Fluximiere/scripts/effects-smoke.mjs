// Effects, keyframes, adjustment clips and preview copies in a real browser.
// The monitor, a still and a decoded movie are compared as pixels, so "looks the same" is measured.
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {serve} from './serve.mjs';
import {createProject,makeClip,toMotion,validateProject,splitClip} from '../src/model.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
import {encodeProject} from '../../FluxCreate/shared/browser.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),bundle=fileURLToPath(new URL(`../dist/effects-test-${process.pid}.js`,import.meta.url));
await build({stdin:{contents:"export * from './src/renderer.mjs';export {exportStill} from './src/video-export.mjs';export {effectsSupport} from './src/effect-renderer.mjs';export * from './src/preview-copies.mjs';export {Input,BlobSource,ALL_FORMATS,CanvasSink,Output,WebMOutputFormat,BufferTarget,CanvasSource,Quality,canEncodeVideo} from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const script=`/effects-test-${process.pid}.js`;
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge',shots=process.env.FLUXCREATE_TEST_SHOTS;
const executablePath=process.env.FLUXCREATE_TEST_EXECUTABLE;
const server=await serve(0),browser=await chromium.launch({...(executablePath?{executablePath}:channel==='chromium'?{}:{channel}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const failures=[],check=async(name,run)=>{try{const note=await run();console.log('PASS',name,note?`(${note})`:'');}catch(error){failures.push(name);console.log('FAIL',name,'\n    ',error.message.split('\n').slice(0,14).join('\n     '));}};
// The parts do not depend on each other: --part=picture, copies or panel runs one of them.
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=name=>!part||part===name;
const W=320,H=180,FPS=30;
const key=(time,value,ease='linear')=>({time,value,ease}),stack=(...effects)=>({version:1,effects}),fx=(name,settings,more={})=>newEffect(name,{settings,...more});
const footage=(src,extra={})=>({id:'src',type:'video',name:'numbers',src,width:W,height:H,duration:4,fps:FPS,...extra});
const video=(id,start,frames,from,extra={})=>makeClip('video',{id,name:id,assetId:'src',start:start/FPS,duration:frames/FPS,sourceIn:from/FPS,width:W,height:H,x:W/2,y:H/2,muted:true,...extra});
const sequence=(src,clips,extra={})=>validateProject({...createProject(),width:W,height:H,fps:FPS,duration:1,name:'Effects reference',background:'#102030',assets:[footage(src)],clips,...extra});
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 await page.evaluate(async script=>{
  const api=await import(script);
  const pixels=image=>{const w=image.width,h=image.height,c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0);return x.getImageData(0,0,w,h);};
  const compare=(a,b)=>{let max=0,sum=0;for(let i=0;i<a.data.length;i++){const d=Math.abs(a.data[i]-b.data[i]);sum+=d;if(d>max)max=d;}return {max,mean:sum/a.data.length};};
  const number=image=>{const d=pixels(image),w=d.width;let value=0;for(let bit=0;bit<8;bit++)if(d.data[(Math.floor(d.height/2)*w+Math.floor((bit*40+20)*w/320))*4+1]>110)value|=1<<bit;return value;};
  globalThis.fxTest={api,pixels,compare,number,
   mean(image,x=0,y=0,w=image.width,h=image.height){const d=pixels(image);let sum=0,n=0;for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){const p=(j*d.width+i)*4;sum+=d.data[p]+d.data[p+1]+d.data[p+2];n+=3;}return sum/n;},
   async source(count=120,fps=30,W=320,H=180,soft=true){const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const x=canvas.getContext('2d'),target=new api.BufferTarget(),output=new api.Output({format:new api.WebMOutputFormat(),target}),video=new api.CanvasSource(canvas,{codec:'vp8',quality:new api.Quality({bitrate:Math.max(3e6,W*H*8)}),keyFrameInterval:1});output.addVideoTrack(video,{frameRate:fps});await output.start();
    for(let i=0;i<count;i++){for(let bit=0;bit<8;bit++){x.fillStyle=i>>bit&1?(soft?'#c8b090':'#fff'):(soft?'#304050':'#000');x.fillRect(bit*W/8,0,W/8,H);}await video.add(i/fps,1/fps);}video.close();await output.finalize();
    const blob=new Blob([target.buffer],{type:'video/webm'});return new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(blob);});},
   picture(){const c=document.createElement('canvas');c.width=640;c.height=400;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,640,400);g.addColorStop(0,'#203050');g.addColorStop(1,'#f0c080');x.fillStyle=g;x.fillRect(0,0,640,400);x.fillStyle='#fff';x.beginPath();x.arc(420,140,40,0,7);x.fill();return c.toDataURL('image/png');},
   async still(project,time){return createImageBitmap(await api.exportStill(project,time));},
   async movie(project,options){const blob=await api.exportWebM(project,()=>{},undefined,options),input=new api.Input({source:new api.BlobSource(blob),formats:api.ALL_FORMATS}),track=await input.getPrimaryVideoTrack(),frames=[];for await(const item of new api.CanvasSink(track).canvases())frames.push(await createImageBitmap(item.canvas));input.dispose();return {frames,type:blob.type,codec:track.codec};},
   monitor:()=>document.querySelector('.monitor-wrap canvas'),
   async settled(){let last=null,same=0;for(let i=0;i<150&&same<5;i++){await new Promise(r=>setTimeout(r,30));const now=pixels(this.monitor());same=last&&compare(last,now).max===0?same+1:0;last=now;}return last;}};
 },script);
 const support=await page.evaluate(()=>fxTest.api.effectsSupport());assert.ok(support.supported,support.reason);
 const src=await page.evaluate(()=>fxTest.source()),picture=await page.evaluate(()=>fxTest.picture());
 const open=async project=>{await page.locator('input[accept*=".fluximiere"]').setInputFiles({name:'t.fluximiere',mimeType:'application/json',buffer:Buffer.from(encodeProject('fluximiere',project,toMotion(project)))});await page.getByRole('button',{name:`Clip: ${project.clips[0].name}`,exact:true}).waitFor();await page.waitForTimeout(300);};
 const toStart=()=>page.getByRole('button',{name:'Go to start'}).click();
 const shot=async name=>{if(shots){await fs.mkdir(shots,{recursive:true});await page.screenshot({path:`${shots}/${name}.png`});}};

 const animated=stack(fx('exposure',{stops:0},{id:'exp',keyframes:{stops:[key(0,-2),key(.9,1.5)]}}),fx('glow',{amount:40},{id:'glow'}),fx('grain',{amount:30,seed:3},{id:'grain'}));
 const all=splitClip(sequence(src,[video('footage',0,30,10,{fx:animated}),
  makeClip('image',{id:'photo',name:'photo',track:'V2',assetId:'pic',start:0,duration:1,x:240,y:60,width:120,height:75,rotation:10,opacity:.8,fx:stack(fx('white-balance',{warmth:60}),fx('vignette',{amount:60}))}),
  makeClip('title',{id:'title',name:'title',track:'V3',text:'Look',start:0,duration:1,x:100,y:140,width:200,height:60,fontSize:48,fx:stack(fx('halation',{amount:70}))}),
  makeClip('adjustment',{id:'adjust',name:'adjust',track:'V4',start:.2,duration:.6,x:W/2,y:H/2,width:W,height:H,fadeIn:.3,opacity:.9,fx:stack(fx('color-wheels',{shadowsHue:200,shadowsAmount:60}),fx('sharpen',{amount:80}))})],
  {assets:[footage(src),{id:'pic',type:'image',name:'pic',src:picture,width:640,height:400,duration:0}]}),'footage',.5,'second');
 if(runs('picture')){
 // Everything at once: animated footage across a split, a graded photo, a title, and an adjustment over all of it.
 await open(all);
 await check('the paused monitor and a still export are the same picture, frame by frame',async()=>{
  const worst=[];await toStart();
  for(let i=0;i<30;i++){if(i)await page.keyboard.press('ArrowRight');if(i%3)continue;worst.push(await page.evaluate(async([p,t])=>{const m=await fxTest.settled();return fxTest.compare(m,fxTest.pixels(await fxTest.still(p,t))).max;},[all,i/FPS]));}
  assert.ok(Math.max(...worst)<=1,`largest differences: ${worst}`);return `largest difference ${Math.max(...worst)} of 255`;
 });
 await check('a decoded movie matches the stills on every frame',async()=>{
  const worst=await page.evaluate(async p=>{const {frames}=await fxTest.movie(p),out=[];for(let i=0;i<frames.length;i++)out.push(fxTest.compare(fxTest.pixels(frames[i]),fxTest.pixels(await fxTest.still(p,i/p.fps))).mean);return out;},all);
  assert.equal(worst.length,30);assert.ok(Math.max(...worst)<6,`mean differences: ${worst.map(v=>v.toFixed(1))}`);return `mean difference up to ${Math.max(...worst).toFixed(1)}, from compression`;
 });
 await check('MP4 export carries the effects',async()=>{
  if(!await page.evaluate(()=>fxTest.api.canEncodeVideo('avc',{width:320,height:180})))return 'SKIPPED: this browser has no H.264 encoder';
  const {worst,type,codec}=await page.evaluate(async p=>{const {frames,type,codec}=await fxTest.movie(p,{container:'mp4'}),worst=[];for(let i=0;i<frames.length;i++)worst.push(fxTest.compare(fxTest.pixels(frames[i]),fxTest.pixels(await fxTest.still(p,i/p.fps))).mean);return {worst,type,codec};},all);
  assert.equal(type,'video/mp4');assert.equal(codec,'avc');assert.equal(worst.length,30);assert.ok(Math.max(...worst)<6,`mean differences: ${worst.map(v=>v.toFixed(1))}`);return `mean difference up to ${Math.max(...worst).toFixed(1)}`;
 });
 await check('an exposure ramp brightens every frame, also across a split',async()=>{
  const ramp=stack(fx('exposure',{stops:0},{keyframes:{stops:[key(0,-3),key(29/30,1)]}})),still=sequence(src,[makeClip('card',{id:'a',name:'a',color:'#808080',secondary:'#a08060',duration:1,x:W/2,y:H/2,width:W,height:H,fx:ramp})]),means=await page.evaluate(async p=>{const out=[];for(let i=0;i<30;i++)out.push(fxTest.mean(await fxTest.still(p,i/30)));return out;},splitClip(still,'a',.4,'b'));
  means.forEach((v,i)=>assert.ok(!i||v>means[i-1],`frame ${i}: ${v} after ${means[i-1]}`));
 });
 await check('film grain differs from frame to frame and repeats exactly',async()=>{
  const card=validateProject({...sequence(src,[makeClip('card',{name:'c',color:'#808080',secondary:'#808080',duration:1,x:W/2,y:H/2,width:W,height:H,fx:stack(fx('grain',{amount:60}))})])});
  const [next,again]=await page.evaluate(async p=>{const a=fxTest.pixels(await fxTest.still(p,.1)),b=fxTest.pixels(await fxTest.still(p,.1+1/30)),c=fxTest.pixels(await fxTest.still(p,.1));return [fxTest.compare(a,b).max,fxTest.compare(a,c).max];},card);assert.ok(next>10);assert.equal(again,0);
 });
 await check('an adjustment clip changes the tracks below it, not above, at its strength',async()=>{
  const half=(track,extra)=>makeClip('shape',{name:track,track,color:'#808080',duration:1,y:H/2,width:W/2,height:H,...extra}),make=opacity=>sequence(src,[half('V1',{x:W/4}),half('V5',{x:W*3/4}),makeClip('adjustment',{track:'V3',duration:1,opacity,x:W/2,y:H/2,width:W,height:H,fx:stack(fx('exposure',{stops:2}))})]);
  const [full,part,none]=await page.evaluate(async list=>{const out=[];for(const p of list){const s=await fxTest.still(p,.5);out.push([fxTest.mean(s,20,20,100,100),fxTest.mean(s,200,20,100,100)]);}return out;},[make(1),make(.5),make(0)]);
  assert.ok(full[0]>200&&Math.abs(full[1]-128)<1.5,`${full}`);assert.ok(Math.abs(part[0]-(128+full[0])/2)<2,`${part}`);assert.ok(Math.abs(none[0]-128)<1.5);
 });
 await check('a look gives footage and a photo the same colors',async()=>{
  const look=stack(fx('exposure',{stops:.7}),fx('white-balance',{warmth:50}),fx('curves',{curves:{rgb:[[0,.05],[.5,.6],[1,.95]]}})),frame=await page.evaluate(async p=>{const s=await fxTest.still(p,0),c=document.createElement('canvas');c.width=s.width;c.height=s.height;c.getContext('2d').drawImage(s,0,0);return c.toDataURL();},sequence(src,[video('a',0,30,85)]));
  const max=await page.evaluate(async([a,b])=>fxTest.compare(fxTest.pixels(await fxTest.still(a,0)),fxTest.pixels(await fxTest.still(b,0))).max,[sequence(src,[video('a',0,30,85,{fx:look})]),sequence(src,[makeClip('image',{assetId:'pic',duration:1,x:W/2,y:H/2,width:W,height:H,fx:look})],{assets:[{id:'pic',type:'image',name:'p',src:frame,width:W,height:H,duration:0}]})]);
  assert.ok(max<=1,`difference ${max}`);
 });
 }
 if(runs('copies')){
 // Preview copies: a 1920 pixel source, where every frame carries its number.
 const big=await page.evaluate(()=>fxTest.source(60,30,1920,1080,false)),large={...footage(big),width:1920,height:1080,duration:2};
 await check('a preview copy keeps every frame at its time',async()=>{
  const result=await page.evaluate(async asset=>{const progress=[],blob=await fxTest.api.makeCopy(asset,p=>progress.push(p)),input=new fxTest.api.Input({source:new fxTest.api.BlobSource(blob),formats:fxTest.api.ALL_FORMATS}),track=await input.getPrimaryVideoTrack(),seen=[],times=[];for await(const item of new fxTest.api.CanvasSink(track).canvases()){seen.push(fxTest.number(item.canvas));times.push(item.timestamp);}input.dispose();return {seen,times,size:[track.displayWidth,track.displayHeight],progress:progress.length,type:blob.type};},large);
  assert.deepEqual(result.seen,Array.from({length:60},(_,i)=>i));result.times.forEach((t,i)=>assert.ok(Math.abs(t-i/30)<.0011,`frame ${i} at ${t}`));assert.deepEqual(result.size,[960,540]);return result.type;
 });
 await check('making a copy can be cancelled',async()=>assert.equal(await page.evaluate(async asset=>{const c=new AbortController();setTimeout(()=>c.abort(),60);try{await fxTest.api.makeCopy(asset,()=>{},c.signal);return 'finished';}catch(e){return e.name;}},large),'AbortError'));
 const wide=validateProject({...sequence(src,[makeClip('video',{id:'v',name:'v',assetId:'src',start:0,duration:2,width:1920,height:1080,muted:true,fx:stack(fx('sharpen',{amount:60}),fx('vignette',{amount:30}))})]),width:1920,height:1080,duration:2,assets:[large]});
 await open(wide);
 await check('the bin makes a copy, and a paused picture still comes from the original',async()=>{
  await page.getByRole('button',{name:'Make preview copy of numbers'}).click();await page.getByText('Preview copy ready. Remove').waitFor({timeout:60000});await toStart();
  for(let i=0;i<7;i++)await page.keyboard.press('ArrowRight');
  const [difference,number]=await page.evaluate(async p=>{const m=await fxTest.settled();return [fxTest.compare(m,fxTest.pixels(await fxTest.still(p,7/30))).max,fxTest.number(fxTest.monitor())];},wide);assert.equal(number,7);assert.ok(difference<=1,`difference ${difference}`);
 });
 await check('playback with a copy follows the timecode',async()=>{
  // Slow motion leaves time for computers without a graphics card, where the first picture can take a second.
  await open(validateProject({...wide,duration:8,clips:wide.clips.map(c=>({...c,duration:8,playbackRate:.25}))}));await page.getByText('Preview copy ready. Remove').waitFor();
  await page.getByLabel('Playback quality').selectOption('quarter');await toStart();await page.evaluate(()=>fxTest.settled());await page.locator('.play-button').click();
  const seen=await page.evaluate(async()=>{const seen=[],label=document.querySelector('.current-time');for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,200));const t=label.textContent.split(':').map(Number);seen.push([Math.floor((t[2]*30+t[3])/4),fxTest.number(fxTest.monitor())]);}return seen;});await page.keyboard.press('Space');
  const list=seen.map(v=>v.join('/')).join(' '),moving=seen.slice(8);assert.ok(moving.at(-1)[1]>15,list);seen.forEach(([,v],i)=>assert.ok(!i||v>=seen[i-1][1],list));moving.forEach(([wanted,v])=>assert.ok(Math.abs(wanted-v)<=2,list));
  await page.getByLabel('Playback quality').selectOption('auto');return `last ${moving.at(-1).join(' wanted, shown ')}`;
 });;
 await check('a stored copy is found again after a reload',async()=>{
  await page.waitForFunction(()=>document.querySelector('.save-status').textContent==='Saved locally');await page.reload();await page.getByText('Preview copy ready. Remove').waitFor({timeout:15000});
 });
 }
 if(runs('panel')){
 // The panel, used the way an editor would.
 await page.goto(page.url());await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 const effects=page.getByRole('region',{name:'Effects'}),clip=n=>page.getByRole('button',{name:`Clip: ${n}`,exact:true}),undo=page.getByRole('button',{name:'Undo'});
 const saved=()=>page.evaluate(()=>new Promise(resolve=>setTimeout(()=>{const r=indexedDB.open('fluxcreate-local');r.onsuccess=()=>{const g=r.result.transaction('projects').objectStore('projects').get('fluximiere-project-v1');g.onsuccess=()=>{r.result.close();resolve(g.result);};};},700)));
 const slide=async(label,value)=>{const input=effects.getByRole('spinbutton',{name:label,exact:true});await input.fill(String(value));await input.press('Enter');};
 const demo=validateProject({...createProject(),name:'Panel'});await open(demo);
 await clip('01 · First light').click();
 await check('an effect is added, changed at the playhead and animated',async()=>{
  await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Exposure',exact:true}).click();
  await page.keyboard.press('Escape');await toStart();await clip('01 · First light').click();
  await effects.getByRole('button',{name:'Add keyframe for Exposure exposure'}).click();await slide('Exposure exposure number',-2);
  const ruler=await page.locator('.time-ruler').boundingBox();await page.mouse.click(ruler.x+ruler.width*.25,ruler.y+12);await clip('01 · First light').press('Tab');
  await slide('Exposure exposure number',1);const list=(await saved()).clips.find(c=>c.id==='dawn').fx.effects[0].keyframes.stops;assert.deepEqual(list.map(k=>k.value),[-2,1]);assert.equal(list[0].time,0);assert.ok(Math.abs(list[1].time-4)<1e-6);
  assert.equal(await page.locator('.clip-key').count(),2);await effects.getByRole('combobox',{name:/Movement after/}).selectOption('hold');await effects.getByRole('button',{name:/Previous keyframe/}).click();assert.equal(await effects.getByRole('spinbutton',{name:'Exposure exposure number',exact:true}).inputValue(),'-2');await shot('keyframes');
 });
 await check('dragging a slider previews at once and is one undo step',async()=>{
  await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Vignette',exact:true}).click();
  const slider=effects.getByRole('slider',{name:'Vignette amount',exact:true});await slider.scrollIntoViewIfNeeded();const box=await slider.boundingBox();
  await page.mouse.move(box.x+box.width*.67,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width*.8,box.y+box.height/2,{steps:4});await page.mouse.move(box.x+box.width*.95,box.y+box.height/2,{steps:4});
  const during=Number(await slider.inputValue());assert.ok(during>75,`slider at ${during}`);await page.mouse.up();assert.ok((await saved()).clips.find(c=>c.id==='dawn').fx.effects[1].settings.amount>75);
  await undo.click();assert.equal((await saved()).clips.find(c=>c.id==='dawn').fx.effects[1].settings.amount,35);
 });
 await check('a starter look, a look file and a FluxFoto project all apply',async()=>{
  await effects.locator('summary',{hasText:'Looks'}).click();await effects.getByRole('button',{name:'Night film'}).click();assert.equal((await saved()).clips.find(c=>c.id==='dawn').fx.effects.length,4);
  const waiting=page.waitForEvent('download');await effects.getByRole('button',{name:'Download as a look file'}).click();const file=await (await waiting).path(),text=await fs.readFile(file,'utf8');assert.equal(JSON.parse(text).effects.length,4);
  await clip('02 · Finding a rhythm').click();await page.getByLabel('Open look file').setInputFiles({name:'night.fluxlook',mimeType:'application/json',buffer:Buffer.from(text)});await page.waitForTimeout(200);assert.equal((await saved()).clips.find(c=>c.id==='drift').fx.effects.length,4);
  const photo={format:'fluxoto-project',version:2,name:'Beach',layers:[{id:'x',type:'image',name:'Sky',fx:stack(fx('haze',{amount:33}))}]};await page.getByLabel('Open look file').setInputFiles({name:'beach.fluxoto',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'fluxcreate-project',version:1,app:'fluxoto',project:photo}))});await page.waitForTimeout(200);
  assert.deepEqual((await saved()).clips.find(c=>c.id==='drift').fx.effects.map(e=>[e.effect,e.settings.amount]),[['haze',33]]);
 });
 await check('an adjustment clip lands above everything it overlaps',async()=>{
  await toStart();await page.getByRole('button',{name:'Add adjustment clip'}).click();const c=(await saved()).clips.at(-1);assert.equal(c.type,'adjustment');assert.equal(c.track,'V3');assert.equal(c.start,0);
  await effects.getByRole('button',{name:'Golden hour'}).click();await page.getByRole('spinbutton',{name:'Strength',exact:true}).waitFor();await shot('adjustment');assert.equal((await saved()).version,3);
 });
 await check('holding Original shows the clip without its effects and lets go cleanly',async()=>{
  const canvas=page.locator('.monitor-wrap canvas'),hash=()=>canvas.evaluate(c=>c.toDataURL().length+c.toDataURL().slice(-60)),styled=await hash(),button=effects.getByRole('button',{name:'Original'});await button.scrollIntoViewIfNeeded();const box=await button.boundingBox();
  await page.mouse.move(box.x+10,box.y+10);await page.mouse.down();await page.waitForTimeout(100);assert.notEqual(await hash(),styled);await page.mouse.up();await page.waitForTimeout(200);assert.equal(await hash(),styled);
 });
 }
 await check('no page errors',()=>assert.deepEqual(errors,[]));
 if(runs('picture'))await check('without WebGL 2 the edit stays usable and export refuses instead of dropping the look',async()=>{
  const context=await browser.newContext({viewport:{width:1600,height:1000}}),other=await context.newPage();await other.addInitScript(()=>{for(const C of [HTMLCanvasElement,OffscreenCanvas]){const get=C.prototype.getContext;C.prototype.getContext=function(type,...rest){return type==='webgl2'?null:get.call(this,type,...rest);};}});
  await other.goto(`http://127.0.0.1:${server.address().port}/`);await other.locator('.sequence-loading-veil').waitFor({state:'hidden'});await other.locator('input[accept*=".fluximiere"]').setInputFiles({name:'t.fluximiere',mimeType:'application/json',buffer:Buffer.from(encodeProject('fluximiere',all,toMotion(all)))});
  await other.getByRole('button',{name:'Clip: photo',exact:true}).click();await other.getByText(/cannot be exported here/).waitFor();
  const message=await other.evaluate(async([p,script])=>{const api=await import(script);try{await api.exportStill(p,0);return 'exported';}catch(e){return e.message;}},[all,script]);assert.match(message,/Effects cannot be drawn here/);await context.close();
 });
 if(failures.length){console.log(`${failures.length} effect checks failed.`);process.exitCode=1;}else console.log('All effect checks passed.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await fs.rm(bundle,{force:true});}
