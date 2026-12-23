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
import {newScene} from '../../FluxFX/scenes.mjs';
import {encodeLoops} from '../src/areas.mjs';
import {encodeProject} from '../../FluxCreate/shared/browser.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),bundle=fileURLToPath(new URL(`../dist/effects-test-${process.pid}.js`,import.meta.url));
await build({stdin:{contents:"export * from './src/renderer.mjs';export {exportStill} from './src/video-export.mjs';export {effectsSupport} from './src/effect-renderer.mjs';export * as foto from './scripts/fluxfoto-file.mjs';export {encodeBinaryProject} from './src/binary-project.mjs';export * from './src/preview-copies.mjs';export {Input,BlobSource,ALL_FORMATS,CanvasSink,Output,WebMOutputFormat,BufferTarget,CanvasSource,Quality,canEncodeVideo} from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const script=`/effects-test-${process.pid}.js`;
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=name=>part?part===name:name!=='model';
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge',shots=process.env.FLUXCREATE_TEST_SHOTS;
const executablePath=process.env.FLUXCREATE_TEST_EXECUTABLE;
const server=await serve(0),browser=await chromium.launch({...(executablePath?{executablePath}:channel==='chromium'?{}:{channel}),headless:true,args:['--autoplay-policy=no-user-gesture-required',
 // Chromium treats a worker replaced by the test as a public page, which may not read this computer's own model server.
 ...(part==='model'?['--disable-features=LocalNetworkAccessChecks']:[])]});
const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const failures=[],check=async(name,run)=>{try{const note=await run();console.log('PASS',name,note?`(${note})`:'');}catch(error){failures.push(name);console.log('FAIL',name,'\n    ',error.message.split('\n').slice(0,14).join('\n     '));}};
// The parts do not depend on each other: --part=picture, copies, panel, areas, depth or scenes runs one of them.
// --part=model follows a real shot with the real selection model. It needs FLUX_MODELS (the model files) and FLUX_SHOT (a video), and FLUX_CLICK=across,down. Without FLUX_CLICK it finds the depth of the shot instead.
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
 await check('a FluxFoto project looks the same here, with its effects applied once',async()=>{
  const {text,plain}=await page.evaluate(()=>fxTest.api.foto.photoProject());
  await page.locator('input[accept*=".fluximiere"]').setInputFiles({name:'photo.fluxoto',mimeType:'application/json',buffer:Buffer.from(text)});await page.getByRole('button',{name:'Clip: editable',exact:true}).waitFor();await page.waitForTimeout(300);
  const found=await page.evaluate(async t=>{const m=await fxTest.settled();return fxTest.api.foto.compareWithPhoto(m,t);},text);await shot('fluxfoto-project');
  assert.ok(plain>8,`the effects are visible at all: ${plain}`);for(const [name,mean]of Object.entries(found))assert.ok(mean<1.5,`${name} differs by ${mean.toFixed(1)} on average: ${JSON.stringify(found)}`);
  await page.keyboard.press('Escape');return Object.entries(found).map(([k,v])=>`${k} ${v.toFixed(2)}`).join(', ');
 });
 await check('a saved project holds the finished frame at the playhead, in both kinds of file',async()=>{
  const save=async()=>{await page.getByRole('button',{name:'Export',exact:true}).click();const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/^FluxVideo project/}).click()]);return fs.readFile(await file.path());};
  const far=(finished)=>page.evaluate(async([p,f])=>{const a=fxTest.pixels(await createImageBitmap(await (await fetch(f.picture)).blob()));return fxTest.compare(a,fxTest.pixels(await fxTest.still(p,f.time))).max;},[all,finished]);
  await open(all);await toStart();for(let i=0;i<7;i++)await page.keyboard.press('ArrowRight');const text=JSON.parse((await save()).toString('utf8')).finished;assert.ok(Math.abs(text.time-7/30)<1e-6,`${text.time}`);assert.ok(text.exact);assert.deepEqual([text.width,text.height],[W,H]);assert.equal(await far(text),0);
  const binary=Buffer.from(await page.evaluate(async p=>{const blobs=await Promise.all(p.assets.map(async a=>({...a,src:'',blob:await (await fetch(a.src)).blob()})));return [...new Uint8Array(await (await fxTest.api.encodeBinaryProject({...p,assets:blobs})).arrayBuffer())];},all));
  await page.locator('input[accept*=".fluximiere"]').setInputFiles({name:'t.fluximiere',mimeType:'application/octet-stream',buffer:binary});await page.getByRole('button',{name:`Clip: ${all.clips[0].name}`,exact:true}).waitFor();await page.waitForTimeout(500);await toStart();
  const file=await save(),kept=JSON.parse(file.subarray(24,24+file.readUInt32BE(20)).toString('utf8')).finished;assert.equal(kept.time,0);assert.equal(await far(kept),0);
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

 // Areas: a disc crosses the picture, and the shot changes on frame 45.
 const disc=i=>[60+i*3,90+Math.round(Math.sin(i/8)*20)];
 if(runs('areas')||runs('depth')){
 const moving=await page.evaluate(async()=>{const {api}=fxTest,canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const x=canvas.getContext('2d'),target=new api.BufferTarget(),output=new api.Output({format:new api.WebMOutputFormat(),target}),video=new api.CanvasSource(canvas,{codec:'vp8',quality:new api.Quality({bitrate:6e6}),keyFrameInterval:1});output.addVideoTrack(video,{frameRate:30});await output.start();
  for(let i=0;i<60;i++){const g=x.createLinearGradient(0,0,320,180);(i<45?['#305060','#507050']:['#604020','#806040']).forEach((c,k)=>g.addColorStop(k,c));x.fillStyle=g;x.fillRect(0,0,320,180);x.fillStyle='#c02090';x.beginPath();x.arc(60+i*3,90+Math.round(Math.sin(i/8)*20),24,0,7);x.fill();await video.add(i/30,1/30);}video.close();await output.finalize();
  return new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([target.buffer],{type:'video/webm'}));});});
 const scene=(clips,extra={})=>validateProject({...sequence(src,clips),duration:2,assets:[{...footage(moving),name:'disc',duration:2}],...extra}),plain=scene([video('shot',0,60,0)]);
 // Mean brightness at the disc and in the corner farthest from it.
 const probe=(project,frames)=>page.evaluate(async([p,frames,spots])=>{const out=[];for(let k=0;k<frames.length;k++){const s=await fxTest.still(p,frames[k]/30),[x,y]=spots[k];out.push([fxTest.mean(s,x-8,y-8,16,16),fxTest.mean(s,x<160?280:0,150,30,25)]);}return out;},[project,frames,frames.map(disc)]);
 const near=(a,b,d,what)=>assert.ok(Math.abs(a-b)<=d,`${what}: ${a} against ${b}`);
 if(runs('areas')){
 await check('a shape that moves with keyframes limits an effect, the same in the monitor, a still and a movie',async()=>{
  const area={shape:'ellipse',feather:20,settings:{x:19,y:50,width:22,height:40,rotation:0},keyframes:{x:[key(0,60/3.2),key(59/30,237/3.2)]}},p=scene([video('shot',0,60,0,{fx:stack({...fx('exposure',{stops:1.5}),area})})]);
  const frames=[0,20,40],a=await probe(plain,frames),b=await probe(p,frames);frames.forEach((f,k)=>{assert.ok(b[k][0]>a[k][0]+40,`frame ${f}: ${b[k]} against ${a[k]}`);near(b[k][1],a[k][1],.5,`corner on frame ${f}`);});
  await open(p);await toStart();const worst=[];for(let i=0;i<=20;i++){if(i)await page.keyboard.press('ArrowRight');if(i%5)continue;worst.push(await page.evaluate(async([p,t])=>fxTest.compare(await fxTest.settled(),fxTest.pixels(await fxTest.still(p,t))).max,[p,i/30]));}assert.ok(Math.max(...worst)<=1,`largest differences ${worst}`);
  const means=await page.evaluate(async p=>{const {frames}=await fxTest.movie(p),out=[];for(let i=0;i<frames.length;i+=6)out.push(fxTest.compare(fxTest.pixels(frames[i]),fxTest.pixels(await fxTest.still(p,i/30))).mean);return out;},p);assert.ok(Math.max(...means)<6,`${means}`);return `monitor within ${Math.max(...worst)} of 255`;
 });
 await check('an area turned round, and an area on an adjustment clip, act where they should',async()=>{
  const area={shape:'box',feather:0,settings:{x:50,y:50,width:30,height:30}},make=(more,on)=>scene(on==='clip'?[video('shot',0,60,0,{fx:stack({...fx('exposure',{stops:1.5}),area:{...area,...more}})})]:[video('shot',0,60,0),makeClip('adjustment',{track:'V3',duration:2,x:W/2,y:H/2,width:W,height:H,fx:stack({...fx('exposure',{stops:1.5}),area:{...area,...more}})})]);
  const read=p=>page.evaluate(async p=>{const s=await fxTest.still(p,0);return [fxTest.mean(s,150,80,20,20),fxTest.mean(s,280,10,20,20)];},p),base=await read(plain);
  for(const on of ['clip','adjustment']){const inside=await read(make({},on)),round=await read(make({invert:true},on));assert.ok(inside[0]>base[0]+20&&Math.abs(inside[1]-base[1])<.6,`${on}: ${inside} from ${base}`);assert.ok(round[1]>base[1]+20&&Math.abs(round[0]-base[0])<.6,`${on} turned round: ${round} from ${base}`);}
 });
 // Stands in for the model: finds the disc by its colour. Following, cuts and storage are the real code.
 const stub=`let map=null,key=null;onmessage=async({data:d})=>{if(d.cancel)return;let result=true;if(d.step==='status')result={ready:true,bytes:0,name:'Stand-in',by:'the test',licence:'MIT',device:'cpu'};
  if(d.step==='look'){await new Promise(r=>setTimeout(r,40));const c=new OffscreenCanvas(256,256),x=c.getContext('2d');x.drawImage(d.bitmap,0,0,256,256);map=x.getImageData(0,0,256,256).data;key=d.key;}
  if(d.step==='select'){if(key!==d.key)return postMessage({id:d.id,error:'Wrong picture'});const f=Float32Array.from({length:65536},(_,i)=>map[i*4]-map[i*4+1]>90?6:-6);result={guesses:[f.map((v,i)=>i%256<4?6:-6),f,f.map(()=>6)],best:1};}
  postMessage({id:d.id,result});};`;
 await page.route('**/ai-worker.js',route=>route.fulfill({contentType:'text/javascript',body:stub}));
 await page.goto(page.url());await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 const effects=page.getByRole('region',{name:'Effects'}),undo=page.getByRole('button',{name:'Undo'}),where=effects.getByRole('combobox',{name:'Where Exposure applies'});
 const saved=()=>page.evaluate(()=>new Promise(resolve=>setTimeout(()=>{const r=indexedDB.open('fluxcreate-local');r.onsuccess=()=>{const g=r.result.transaction('projects').objectStore('projects').get('fluximiere-project-v1');g.onsuccess=()=>{r.result.close();resolve(g.result);};};},700)));
 const areaOf=p=>p.clips[0].fx.effects[0].area,at=async([x,y])=>{const b=await page.locator('.monitor-wrap canvas').boundingBox();return [b.x+x/W*b.width,b.y+y/H*b.height];};
 await open(scene([video('shot',0,60,0,{fx:stack(fx('exposure',{stops:1.5}))})]));await toStart();await page.getByRole('button',{name:'Clip: shot',exact:true}).click();await effects.locator('.fx-name').first().click();
 await check('a shape is moved and sized on the monitor, one undo step each',async()=>{
  await where.selectOption('ellipse');const shape=page.locator('.area-shape');await shape.waitFor();const from=await at([160,90]),to=await at([80,60]);
  await page.mouse.move(...from);await page.mouse.down();await page.mouse.move(...await at([120,80]),{steps:3});await page.mouse.move(...to,{steps:3});await page.mouse.up();
  const moved=areaOf(await saved());near(moved.settings.x,25,1,'across');near(moved.settings.y,33.3,1,'down');
  const handle=await page.locator('.area-handle.wide').boundingBox();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(...await at([112,60]),{steps:4});await page.mouse.up();
  near(areaOf(await saved()).settings.width,20,1,'width');await shot('area-shape');await undo.click();near(areaOf(await saved()).settings.width,50,.1,'width after undo');await undo.click();near(areaOf(await saved()).settings.x,50,.1,'across after undo');
 });
 await check('a click selects, and the outline follows until the cut',async()=>{
  await where.selectOption('select');await page.getByRole('group',{name:'Select on the monitor'}).waitFor();await page.mouse.click(...await at(disc(0)));await page.getByText('Click to add or leave out more').waitFor();await shot('area-select');
  await page.getByRole('button',{name:'Use selection'}).click();await effects.getByText('Outlined on one picture').waitFor();await effects.getByRole('button',{name:'Follow to the end'}).click();await page.getByText('Following stopped at a cut').waitFor({timeout:60000});
  const p=await saved(),o=p.outlines[0];assert.equal(p.version,4);assert.equal(o.first,0);assert.equal(o.frames.length,45);await shot('area-follow');
  await page.evaluate(s=>import(s).then(api=>{globalThis.fxStill=api.exportStill;}),script);
  const frames=[0,15,30,44],read=(p,frames)=>page.evaluate(async([p,frames,spots])=>{const out=[];for(let k=0;k<frames.length;k++){const b=await createImageBitmap(await fxStill(p,frames[k]/30)),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);const mean=(a,b,w,h)=>{const d=x.getImageData(a,b,w,h).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];return s/d.length*4/3;},[u,v]=spots[k];out.push([mean(u-14,v-14,28,28),mean(u+30,v-10,10,20),mean(Math.max(0,u-42),v-10,10,20)]);}return out;},[p,frames,frames.map(disc)]);
  // The stored project keeps footage apart, so the outline is tried on the same edit with its footage.
  const lit=validateProject({...plain,clips:[{...plain.clips[0],fx:p.clips[0].fx}],outlines:p.outlines}),a=await read(plain,frames),b=await read(lit,frames);
  frames.forEach((f,k)=>{assert.ok(b[k][0]>a[k][0]+40,`disc on frame ${f}: ${b[k]} from ${a[k]}`);near(b[k][1],a[k][1],2,`ahead of the disc on frame ${f}`);near(b[k][2],a[k][2],2,`behind the disc on frame ${f}`);});return `${o.frames.reduce((s,f)=>s+f.length,0)} characters for 45 pictures`;
 });
 await check('fixing after the cut and following back keeps what is on the other side',async()=>{
  await page.getByRole('button',{name:'Go to end'}).click();await effects.getByRole('button',{name:'Fix here'}).click();await page.getByRole('group',{name:'Select on the monitor'}).waitFor();await page.mouse.click(...await at(disc(59)));
  // The message of the check before must be gone, or it would be taken for this one.
  await page.getByRole('button',{name:'Use selection'}).click();await page.getByText('Following stopped at a cut').waitFor({state:'hidden'});await effects.getByRole('button',{name:'Follow to the start'}).click();await page.getByText('Following stopped at a cut').waitFor({timeout:60000});await effects.getByText('Outlined for the whole clip').waitFor();
  const o=(await saved()).outlines[0];assert.equal(o.frames.length,60);assert.equal(new Set(o.frames.slice(45)).size,15);
 });
 await check('taking the area away removes its outline, and undo brings both back',async()=>{
  await where.selectOption('');assert.equal((await saved()).outlines?.length??0,0);await undo.click();const p=await saved();assert.equal(p.outlines.length,1);assert.equal(areaOf(p).shape,'outline');
 });
 await check('a simulation goes behind something selected from its own panel, and follows only where it is needed',async()=>{
  await open(scene([video('shot',0,60,0)]));await toStart();await page.locator('.media-panel').getByRole('button',{name:'Simulations'}).click();await page.locator('.media-panel').getByRole('button',{name:/^Smoke/}).click();
  const smoke=page.getByRole('region',{name:'Smoke',exact:true}),length=page.getByRole('spinbutton',{name:'Duration',exact:true});await length.fill('0.5');await length.press('Enter');
  await smoke.getByRole('combobox',{name:'What it goes behind'}).selectOption('select');await page.getByRole('group',{name:'Select on the monitor'}).waitFor();await page.mouse.click(...await at(disc(0)));await page.getByRole('button',{name:'Use selection'}).click();
  await smoke.getByText('Outlined on one picture').waitFor();await smoke.getByRole('button',{name:'Follow to the end'}).click();await smoke.getByText('Outlined for the whole clip').waitFor({timeout:60000});await shot('simulation-behind');
  const p=await saved(),c=p.clips.find(c=>c.type==='scene');assert.equal(p.version,5);assert.equal(c.scene.behind,p.outlines[0].id);assert.equal(p.outlines[0].frames.length,15);
  await smoke.getByRole('combobox',{name:'What it goes behind'}).selectOption('');assert.equal((await saved()).outlines?.length??0,0);
 });
 }
 if(runs('depth')){
 // Stands in for the model: the disc is near, the rest runs away to the top. After the cut every number is on another scale, as with the real model.
 const stub=`let n=0;onmessage=async({data:d})=>{if(d.cancel)return;let result=true;if(d.step==='status')result={ready:true,bytes:0,name:'Stand-in',by:'the test',licence:'MIT',device:'cpu'};
  if(d.step==='depth'){await new Promise(r=>setTimeout(r,25));const w=196,h=112,c=new OffscreenCanvas(w,h),x=c.getContext('2d');x.drawImage(d.bitmap,0,0,w,h);const p=x.getImageData(0,0,w,h).data,late=p[0]>p[2];
   result={values:Float32Array.from({length:w*h},(_,i)=>(p[i*4]-p[i*4+1]>90?9:Math.floor(i/w)/h*4)*(late?3:1)+(late?50:0)),width:w,height:h,name:'Stand-in'};}
  postMessage({id:d.id,result});};`;
 await page.route('**/ai-worker.js',route=>route.fulfill({contentType:'text/javascript',body:stub}));await page.goto(page.url());await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});
 await page.evaluate(async([s])=>{const api=await import(s);globalThis.fxStill=async(p,t)=>{const b=await createImageBitmap(await api.exportStill(p,t)),c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);return x.getImageData(0,0,c.width,c.height);};globalThis.fxApi=api;},[script]);
 const saved=()=>page.evaluate(()=>new Promise(resolve=>setTimeout(()=>{const r=indexedDB.open('fluxcreate-local');r.onsuccess=()=>{const g=r.result.transaction('projects').objectStore('projects').get('fluximiere-project-v1');g.onsuccess=()=>{r.result.close();resolve(g.result);};};},700)));
 // The stored project keeps footage apart, so its effects and depth are tried on the same edit with its footage.
 const withFootage=p=>validateProject({...plain,clips:[{...plain.clips[0],fx:p.clips[0].fx}],depths:p.depths});
 const spots=(p,frames)=>page.evaluate(async([p,frames,discs])=>{const out=[];for(let k=0;k<frames.length;k++){const s=await fxStill(p,frames[k]/30),mean=(a,b,w,h)=>{let sum=0;for(let y=b;y<b+h;y++)for(let x=a;x<a+w;x++)for(let c=0;c<3;c++)sum+=s.data[(y*s.width+x)*4+c];return sum/(w*h*3);},[u,v]=discs[k];out.push([mean(u-8,v-8,16,16),mean(u<160?270:10,4,30,20)]);}return out;},[p,frames,frames.map(disc)]);
 const effects=page.getByRole('region',{name:'Effects'}),undo=page.getByRole('button',{name:'Undo'}),depth=effects.getByRole('group',{name:'Depth',exact:true}).first(),frames=[0,20,44,45,59],plainSpots=await spots(plain,frames);
 await open(plain);await toStart();await page.getByRole('button',{name:'Clip: shot',exact:true}).click();
 await check('stopping keeps the depth found so far, and the rest is found later on the same scale',async()=>{
  await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Depth haze'}).click();await effects.getByText('Needs the depth of the footage').waitFor();
  await depth.getByRole('button',{name:'Find depth'}).click();await depth.getByText(/Finding depth: \d+ of 60/).waitFor();await page.waitForFunction(()=>/: (1\d|2\d) of/.test(document.querySelector('[role=group][aria-label=Depth] p')?.textContent??''));await shot('depth-finding');await depth.getByRole('button',{name:'Stop and keep'}).click();
  await depth.getByText(/Depth found for \d+ of 60 pictures/).waitFor();const part=(await saved()).depths[0];assert.ok(part.shots[0].frames.length>5&&part.shots[0].frames.length<45);
  await depth.getByRole('button',{name:'Find the rest'}).click();await depth.getByText('Depth found for the whole clip').waitFor({timeout:60000});const p=await saved();assert.equal(p.version,6);
  assert.deepEqual(p.depths[0].shots.map(s=>[s.first,s.frames.length]),[[0,45],[45,15]]);await shot('depth-haze');return `${Math.round(p.depths[0].shots.reduce((n,s)=>n+s.frames.join('').length,0)/60)} characters a picture`;
 });
 await check('mist gathers behind the disc and leaves the disc alone, on both sides of the cut',async()=>{
  const lit=withFootage(await saved()),b=await spots(lit,frames);frames.forEach((f,k)=>{near(b[k][0],plainSpots[k][0],4,`disc on frame ${f}`);assert.ok(Math.abs(b[k][1]-plainSpots[k][1])>15,`top on frame ${f}: ${b[k]} from ${plainSpots[k]}`);});
 });
 await check('monitor, still and movie show the same depth on every picture',async()=>{
  const p=withFootage(await saved());await open(p);await toStart();const worst=[];for(let i=0;i<60;i++){if(i)await page.keyboard.press('ArrowRight');if(![0,7,30,44,45,58].includes(i))continue;
   worst.push(await page.evaluate(async([p,t])=>{let last=null,same=0;const c=document.querySelector('.monitor-wrap canvas'),read=()=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<150&&same<5;i++){await new Promise(r=>setTimeout(r,30));const now=read();same=last&&now.every((v,i)=>v===last[i])?same+1:0;last=now;}const s=(await fxStill(p,t)).data;let max=0;if(s.length!==last.length)throw Error('Sizes differ');for(let i=0;i<s.length;i++)max=Math.max(max,Math.abs(s[i]-last[i]));return max;},[p,i/30]));}
  assert.ok(Math.max(...worst)<=1,`largest differences ${worst}`);
  const means=await page.evaluate(async p=>{const blob=await fxApi.exportWebM(p,()=>{}),input=new fxApi.Input({source:new fxApi.BlobSource(blob),formats:fxApi.ALL_FORMATS}),track=await input.getPrimaryVideoTrack(),out=[];let i=0;for await(const item of new fxApi.CanvasSink(track).canvases()){if(i%9===0){const m=item.canvas.getContext('2d').getImageData(0,0,320,180).data,s=(await fxStill(p,i/30)).data;let sum=0;for(let k=0;k<s.length;k++)sum+=Math.abs(m[k]-s[k]);out.push(sum/s.length);}i++;}input.dispose();return out;},p);
  assert.equal(means.length,7);assert.ok(Math.max(...means)<6,`${means}`);return `monitor within ${Math.max(...worst)} of 255`;
 });
 await check('a click on the monitor chooses what is sharp',async()=>{
  await open(plain);await toStart();await page.getByRole('button',{name:'Clip: shot',exact:true}).click();await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Depth blur'}).click();
  await depth.getByRole('button',{name:'Find depth'}).click();await depth.getByText('Depth found for the whole clip').waitFor({timeout:60000});const focus=async()=>(await saved()).clips[0].fx.effects[0].settings.focus,b=await page.locator('.monitor-wrap canvas').boundingBox(),click=([x,y])=>page.mouse.click(b.x+x/W*b.width,b.y+y/H*b.height);
  await depth.getByRole('button',{name:'Choose what is sharp'}).click();await click([280,6]);const far=await focus();assert.ok(far>93,`far: ${far}`);
  await depth.getByRole('button',{name:'Choose what is sharp'}).click();await click(disc(0));const close=await focus();assert.ok(close<5,`near: ${close}`);await shot('depth-blur');
 });
 await check('Living Light follows the shapes, and removing depth can be undone',async()=>{
  await effects.getByRole('button',{name:'Remove Depth blur'}).click();await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Living Light'}).click();await depth.getByText('Depth found for the whole clip').waitFor();await shot('depth-light');
  const p=await saved(),change=await page.evaluate(async([a,b])=>{const x=(await fxStill(a,.5)).data,y=(await fxStill(b,.5)).data;let sum=0;for(let i=0;i<x.length;i++)sum+=Math.abs(x[i]-y[i]);return sum/x.length;},[withFootage(p),withFootage({...p,depths:undefined})]);assert.ok(change>.5,`${change}`);
  await depth.getByRole('button',{name:'Remove depth'}).click();assert.ok(!(await saved()).depths);await undo.click();assert.equal((await saved()).depths.length,1);return `relief and shadows change the picture by ${change.toFixed(1)} of 255 on average`;
 });
 }
 }
 if(runs('scenes')){
 // Smoke, sparks, water and 3D type as clips. The outline is a box at the left, standing in for something that was selected.
 const run=(kind,start,frames,extra={},more={})=>{const {version,place,settings}=newScene(kind,more);return makeClip('scene',{id:kind,name:kind,track:'V2',start:start/FPS,duration:frames/FPS,sourceIn:1,x:W/2,y:H/2,width:W,height:H,...extra,scene:{version,kind,place,settings,...extra.scene}});};
 const box=(x,y,w,h)=>encodeLoops([[x,y,x+w,y,x+w,y+h,x,y+h]]),outlines=[{id:'o',name:'Selection 1',assetId:'src',fps:FPS,first:0,frames:[box(.1,.1,.3,.8)]}];
 const thick={settings:{amount:90,opacity:90,spread:60,rise:80},place:{x:35,y:90,size:120}},base=sequence(src,[video('footage',0,30,10)]);
 const mixed=splitClip(sequence(src,[video('footage',0,30,10),run('smoke',0,30,{sourceIn:2,opacity:.8,fadeIn:.2,scene:{keyframes:{x:[key(2,35),key(3,60)]},behind:'o'},fx:stack(fx('exposure',{stops:.5}))},thick),run('sparks',6,24,{track:'V3'}),run('type',0,30,{track:'V4',sourceIn:0,scene:{keyframes:{turn:[key(0,-50),key(1,50)]}}},{place:{y:30,size:60}})],{outlines}),'smoke',.5,'smoke-b');
 const same=async(p,frames)=>{await open(p);await toStart();const worst=[];for(let i=0;i<=Math.max(...frames);i++){if(i)await page.keyboard.press('ArrowRight');if(!frames.includes(i))continue;worst.push(await page.evaluate(async([p,t])=>{const want=fxTest.pixels(await fxTest.still(p,t));let max=255;for(let i=0;i<100&&max>1;i++){await new Promise(r=>setTimeout(r,100));max=fxTest.compare(fxTest.pixels(fxTest.monitor()),want).max;}return max;},[p,i/FPS]));}return worst;};
 await check('every simulation draws something over the footage and leaves the rest alone',async()=>{
  const out=[];for(const kind of ['smoke','sparks','water','type']){const p=sequence(src,[video('footage',0,30,10),run(kind,0,30,{sourceIn:kind==='water'?.8:kind==='type'?0:2})]);out.push([kind,...await page.evaluate(async([a,b])=>{const x=fxTest.pixels(await fxTest.still(a,.2)),y=fxTest.pixels(await fxTest.still(b,.2));let n=0;for(let i=0;i<x.data.length;i+=4)if(Math.abs(x.data[i]-y.data[i])+Math.abs(x.data[i+1]-y.data[i+1])+Math.abs(x.data[i+2]-y.data[i+2])>12)n++;return [n/(x.data.length/4)];},[base,p])]);}
  for(const [kind,share]of out)assert.ok(share>.002&&share<.9,`${kind} changed ${share}`);return out.map(([k,v])=>`${k} ${(v*100).toFixed(1)}%`).join(', ');
 });
 await check('the paused monitor and a still export are the same picture, also across a split',async()=>{const worst=await same(mixed,[0,5,14,15,16,29]);assert.ok(Math.max(...worst)<=1,`largest differences ${worst}`);return `largest difference ${Math.max(...worst)} of 255`;});
 await check('a decoded movie matches the stills',async()=>{
  const began=Date.now(),means=await page.evaluate(async p=>{const {frames}=await fxTest.movie(p),out=[];for(let i=0;i<frames.length;i+=5)out.push(fxTest.compare(fxTest.pixels(frames[i]),fxTest.pixels(await fxTest.still(p,i/30))).mean);return out;},mixed);assert.equal(means.length,6);assert.ok(Math.max(...means)<6,`${means}`);return `mean difference up to ${Math.max(...means).toFixed(1)}, ${((Date.now()-began)/1000).toFixed(0)} s`;
 });
 await check('smoke behind a selection leaves the selected part untouched',async()=>{
  const make=behind=>sequence(src,[video('footage',0,30,10),run('smoke',0,30,{sourceIn:3,scene:behind?{behind:'o'}:{}},thick)],{outlines}),read=p=>page.evaluate(async p=>{const s=await fxTest.still(p,.5);return [fxTest.mean(s,50,40,60,100),fxTest.mean(s,140,60,40,80)];},p),[plain,front,back]=[await read(base),await read(make(false)),await read(make(true))];
  assert.ok(Math.abs(front[0]-plain[0])>3,`in front ${front} from ${plain}`);assert.ok(Math.abs(back[0]-plain[0])<.2,`behind ${back} from ${plain}`);assert.ok(Math.abs(back[1]-front[1])<.2,`beside it ${back} against ${front}`);
 });
 const water=(id,start,frames,extra,more={settings:{motion:'drop'}})=>run('water',start,frames,{id,name:id,sourceIn:.8,...extra},more),wet=(below,list=[water('wave',0,30)],extra)=>sequence(src,[...below,...list],extra);
 await check('water shows the footage below it, bent, and follows every change there',async()=>{
  const flat=color=>makeClip('card',{id:'bg',name:'bg',color,secondary:color,duration:1,x:W/2,y:H/2,width:W,height:H}),read=p=>page.evaluate(async([p,t])=>{const s=await fxTest.still(p,t),d=fxTest.pixels(s).data,sum=[0,0,0];for(let i=0;i<d.length;i+=4)for(let c=0;c<3;c++)sum[c]+=d[i+c]/(d.length/4);return sum;},[p,.2]);
  // How much of the picture the water covers, from clear water over plain colors: its light has to come from them.
  const [red,blue]=[await read(wet([flat('#c03020')])),await read(wet([flat('#2030c0')]))];assert.ok(red[0]>red[2]+60&&blue[2]>blue[0]+60,`${red} ${blue}`);
  const inside=await page.evaluate(async([a,b,c,d])=>{const px=async p=>fxTest.pixels(await fxTest.still(p,.2)).data,[x,y,u,v]=[await px(a),await px(b),await px(c),await px(d)];let n=0,turned=0;for(let i=0;i<x.length;i+=4){const covered=Math.abs(x[i]-u[i])+Math.abs(x[i+1]-u[i+1])+Math.abs(x[i+2]-u[i+2])>12;if(!covered)continue;n++;if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>12)turned++;}return [n,turned/n];},[wet([flat('#c03020')]),wet([flat('#2030c0')]),sequence(src,[flat('#c03020')]),sequence(src,[flat('#2030c0')])]);
  assert.ok(inside[0]>200&&inside[1]>.8,`${inside}`);return `${(inside[1]*100).toFixed(0)}% of the water changes with the picture below`;
 });
 const deep=splitClip(wet([video('footage',0,30,10,{fx:stack(fx('exposure',{stops:0},{keyframes:{stops:[key(0,-1),key(1,.5)]}}))})],[water('wave',0,30,{opacity:.9,rotation:8,scene:{behind:'o'}}),run('smoke',0,30,{track:'V3',sourceIn:2}),water('second',10,20,{track:'V4',x:W*.6,width:W*.7,height:H*.7})],{outlines}),'wave',.5,'wave-b');
 await check('water in the paused monitor and in a still is the same picture, also turned, stacked and split',async()=>{const worst=await same(deep,[0,5,14,15,16,29]);assert.ok(Math.max(...worst)<=1,`largest differences ${worst}`);await shot('water');return `largest difference ${Math.max(...worst)} of 255`;});
 await check('a paused picture with water comes to rest',async()=>{
  const drawn=await page.evaluate(async()=>{const c=CanvasRenderingContext2D.prototype,own=c.getImageData;let n=0;c.getImageData=function(...a){n++;return own.apply(this,a);};await new Promise(r=>setTimeout(r,1500));c.getImageData=own;return n;});assert.ok(drawn<=4,`${drawn} pictures were read while nothing changed`);
 });
 await check('a decoded movie with water matches the stills',async()=>{
  const means=await page.evaluate(async p=>{const {frames}=await fxTest.movie(p),out=[];for(let i=0;i<frames.length;i+=7)out.push(fxTest.compare(fxTest.pixels(frames[i]),fxTest.pixels(await fxTest.still(p,i/30))).mean);return out;},deep);assert.ok(Math.max(...means)<6,`${means}`);return `mean difference up to ${Math.max(...means).toFixed(1)}`;
 });
 await check('playback keeps the simulation moving',async()=>{
  await open(sequence(src,[makeClip('card',{id:'bg',name:'bg',color:'#203040',secondary:'#203040',duration:4,x:W/2,y:H/2,width:W,height:H}),run('smoke',0,120,{sourceIn:0},thick)],{duration:4}));await toStart();await page.waitForTimeout(500);await page.locator('.play-button').click();
  const seen=await page.evaluate(async()=>{const out=[];let last=null;for(let i=0;i<12;i++){await new Promise(r=>setTimeout(r,250));const now=fxTest.pixels(fxTest.monitor());if(last)out.push(fxTest.compare(last,now).mean);last=now;}return out;});await page.keyboard.press('Space');
  assert.ok(seen.filter(v=>v>.05).length>=6,`changes ${seen.map(v=>v.toFixed(2))}`);
 });
 await check('what cannot be drawn is refused in plain words',async()=>{
  const many=sequence(src,Array.from({length:5},(_,i)=>run('sparks',0,30,{id:`s${i}`,name:`s${i}`,track:`V${i+1}`},{settings:{seed:i+1}}))),said=await page.evaluate(async([many,one])=>{const say=async run=>{try{await run();return 'done';}catch(e){return e.message;}};return [await say(()=>fxTest.still(many,.2)),await say(()=>fxTest.movie(one,{mode:'realtime'}))];},[many,mixed]);
  assert.match(said[0],/Up to 4 simulations/);assert.match(said[1],/cannot be exported in real time/);
 });
 await check('the panel adds, places, animates and undoes a simulation',async()=>{
  const bin=page.locator('.media-panel'),panel=name=>page.getByRole('region',{name,exact:true}),last=()=>page.evaluate(()=>new Promise(resolve=>setTimeout(()=>{const r=indexedDB.open('fluxcreate-local');r.onsuccess=()=>{const g=r.result.transaction('projects').objectStore('projects').get('fluximiere-project-v1');g.onsuccess=()=>{r.result.close();resolve(g.result.clips.find(c=>c.type==='scene'));};};},700)));
  await open(validateProject({...createProject(),name:'Smoke'}));await toStart();await bin.getByRole('button',{name:'Simulations'}).click();await bin.getByRole('button',{name:/^Smoke/}).click();
  let c=await last();assert.equal(c.scene.kind,'smoke');assert.equal(c.sourceIn,3);assert.equal(c.track,'V3');await page.waitForTimeout(3000);await shot('simulation');
  const dot=page.locator('.scene-anchor circle'),from=await dot.boundingBox();await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(from.x-80,from.y+20,{steps:5});await page.mouse.up();
  c=await last();assert.ok(c.scene.place.x<45,`x ${c.scene.place.x}`);await page.getByRole('button',{name:'Undo'}).click();assert.equal((await last()).scene.place.x,50);
  const smoke=panel('Smoke');await smoke.getByRole('button',{name:'Add keyframe for Smoke size'}).click();const ruler=await page.locator('.time-ruler').boundingBox();await page.mouse.click(ruler.x+ruler.width*.15,ruler.y+12);
  const size=smoke.getByRole('spinbutton',{name:'Smoke size number',exact:true});await size.fill('200');await size.press('Enter');c=await last();assert.deepEqual(c.scene.keyframes.size.map(k=>k.value),[100,200]);assert.equal(c.scene.keyframes.size[0].time,3);assert.equal(await page.locator('.clip-key').count(),2);
  const running=smoke.getByRole('spinbutton',{name:'Smoke running for number',exact:true});await running.fill('5');await running.press('Enter');c=await last();assert.equal(c.sourceIn,5);assert.equal(c.scene.keyframes.size[0].time,5);
  await smoke.getByRole('button',{name:'Another variation'}).click();assert.notEqual((await last()).scene.settings.seed,c.scene.settings.seed);
  await bin.getByRole('button',{name:/^3D type/}).click();const words=panel('3D type').getByRole('textbox',{name:'Text',exact:true});await words.fill('Hello');await words.press('Enter');await page.waitForTimeout(2500);await shot('simulation-type');
 });
 }
 if(runs('model')){
 const {serveModels}=await import('../../Fluxoto/scripts/ai-models.mjs'),models=await serveModels(process.env.FLUX_MODELS);
 const job=process.env.FLUX_CLICK?'select':'depth';
 try{await check(job==='select'?'the real model selects and follows':'the real model finds depth',async()=>{
  const data=await fs.readFile(process.env.FLUX_SHOT),url=`data:video/${process.env.FLUX_SHOT.split(".").at(-1)};base64,${data.toString('base64')}`,info=await page.evaluate(async url=>{const input=new fxTest.api.Input({source:new fxTest.api.BlobSource(await (await fetch(url)).blob()),formats:fxTest.api.ALL_FORMATS}),t=await input.getPrimaryVideoTrack(),out={width:t.displayWidth,height:t.displayHeight,duration:await input.computeDuration(),fps:(await t.computePacketStats()).averagePacketRate};input.dispose();return out;},url);
  await page.route('**/ai-worker.js',async route=>route.fulfill({contentType:'text/javascript',body:models.rewrite(await fs.readFile(`${root}dist/ai-worker.js`,'utf8'))}));
  const duration=Math.round(info.duration*info.fps)/info.fps,shotProject=validateProject({...createProject(),width:info.width,height:info.height,fps:Math.round(info.fps),duration,name:'Following',assets:[{id:'src',type:'video',name:'shot',src:url,...info,duration,fps:Math.round(info.fps)}],clips:[makeClip('video',{id:'shot',name:'shot',assetId:'src',start:0,duration,x:info.width/2,y:info.height/2,width:info.width,height:info.height,muted:true,fx:job==='depth'?null:stack({...fx('exposure',{stops:-2.5}),area:{shape:'ellipse'}})})]});
  await page.goto(page.url());await page.locator('.sequence-loading-veil').waitFor({state:'hidden'});await open(shotProject);await toStart();await page.getByRole('button',{name:'Clip: shot',exact:true}).click();
  if(job==='depth'){
   const effects=page.getByRole('region',{name:'Effects'}),depth=effects.getByRole('group',{name:'Depth',exact:true});await effects.getByRole('button',{name:'Add effect'}).click();await effects.getByRole('button',{name:'Depth haze'}).click();
   await depth.getByRole('button',{name:'Find depth'}).click();const ask=page.getByRole('button',{name:'Download'}),began=Date.now();await ask.or(depth.getByText(/Finding depth:/)).first().waitFor({timeout:60000});if(await ask.isVisible()){await shot('model-depth-ask');await ask.click();}
   await depth.getByText('Depth found for the whole clip').waitFor({timeout:1500000});await shot('model-depth');return `${((Date.now()-began)/1000).toFixed(0)} s with the download, for ${Math.round(info.duration*info.fps)} pictures`;
  }
  const effects=page.getByRole('region',{name:'Effects'}),[across,down]=process.env.FLUX_CLICK.split(',').map(Number);await effects.locator('.fx-name').first().click();await effects.getByRole('combobox',{name:'Where Exposure applies'}).selectOption('select');
  await shot('model-ask');await page.getByRole('button',{name:'Download'}).click();await page.getByText('Studying the picture').waitFor({timeout:120000});const b=await page.locator('.monitor-wrap canvas').boundingBox();let began=Date.now();await page.mouse.click(b.x+b.width*across,b.y+b.height*down);
  await page.getByText('Click to add or leave out more').waitFor({timeout:300000});const first=Date.now()-began;await page.getByRole('button',{name:'Larger',exact:true}).click();await shot('model-select');await page.getByRole('button',{name:'Use selection'}).click();
  if(process.env.FLUX_THEME==='dark')await page.getByRole('button',{name:"Switch to dark appearance"}).click();
  await effects.getByRole('button',{name:'Inside the area'}).click();began=Date.now();await effects.getByRole('button',{name:'Follow to the end'}).click();await effects.getByText(/Following: 1 of/).waitFor({timeout:300000});await shot('model-following');await effects.getByText('Outlined for the whole clip').waitFor({timeout:1500000});await shot('model-done');
  return `first selection ${(first/1000).toFixed(0)} s, following ${((Date.now()-began)/1000).toFixed(0)} s for ${Math.round(info.duration*info.fps)-1} pictures`;
 });}finally{await models.close();}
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
