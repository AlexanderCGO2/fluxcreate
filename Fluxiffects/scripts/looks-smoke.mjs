// Shared looks on layers in a real browser: preview, still and decoded movie compared as pixels, then the panel used by hand.
// --part=picture or --part=panel runs one of them. FLUXCREATE_TEST_BROWSER=chromium picks the browser of Playwright.
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serve} from './serve.mjs';
import {createBlankProject,createLayer,getComp,parseProject} from '../src/core.mjs';
import {stampVersion} from '../src/layer-look.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),name=`looks-test-${process.pid}.js`,bundle=path.join(root,'dist',name);
await build({stdin:{contents:"export * from './src/renderer.mjs';export {parseProject} from './src/core.mjs';export {effectsSupport} from '../Fluximiere/src/effect-renderer.mjs';export {Input,BlobSource,ALL_FORMATS,CanvasSink,Output,WebMOutputFormat,BufferTarget,CanvasSource,Quality} from 'mediabunny';",resolveDir:root},bundle:true,format:'esm',outfile:bundle});
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=n=>!part||part===n;
const channel=process.env.FLUXCREATE_TEST_BROWSER??'msedge',shots=process.env.FLUXCREATE_TEST_SHOTS;
const server=serve(0);if(!server.listening)await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:shots?2:1,acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const failures=[],check=async(title,run)=>{try{const note=await run();console.log('PASS',title,note?`(${note})`:'');}catch(error){failures.push(title);console.log('FAIL',title,'\n    ',String(error.message).split('\n').slice(0,14).join('\n     '));}};
const fx=(effect,settings,more={})=>newEffect(effect,{settings,...more}),stack=(...effects)=>({version:1,effects});
const three=JSON.parse(await fs.readFile(path.join(root,'public/examples/3d-motion-study.fluxiffects.json'),'utf8'));
const box=(type,extra={})=>createLayer(type,{id:type,x:160,y:90,width:200,height:112,anchorX:100,anchorY:56,start:0,end:2,fill:'#6a7f9c',cornerRadius:0,...extra});
const project=(layers,assets=[])=>{const p=createBlankProject({width:320,height:180,fps:30,duration:2});p.assets=assets;Object.assign(getComp(p),{background:'#102030',layers});return stampVersion(p);};
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.locator('canvas').first().waitFor();await page.getByText('Saved on this device',{exact:true}).waitFor();
 await page.evaluate(async script=>{
  const api=await import(script);
  const pixels=image=>{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0);return x.getImageData(0,0,c.width,c.height);};
  const compare=(a,b)=>{if(a.width!==b.width||a.height!==b.height)throw Error(`sizes differ: ${a.width}x${a.height}, ${b.width}x${b.height}`);let max=0,sum=0;for(let i=0;i<a.data.length;i++){const d=Math.abs(a.data[i]-b.data[i]);sum+=d;if(d>max)max=d;}return {max,mean:sum/a.data.length};};
  const open=p=>{const o=api.parseProject(JSON.stringify(p)).project;return {comp:o.compositions.find(c=>c.id===o.activeCompId),assets:o.assets};};
  globalThis.lt={api,pixels,compare,open,
   picture(){const c=document.createElement('canvas');c.width=640;c.height=400;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,640,400);g.addColorStop(0,'#203050');g.addColorStop(1,'#f0c080');x.fillStyle=g;x.fillRect(0,0,640,400);x.fillStyle='#fff';x.beginPath();x.arc(420,140,40,0,7);x.fill();return c.toDataURL();},
   async footage(){const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d'),target=new api.BufferTarget(),out=new api.Output({format:new api.WebMOutputFormat(),target}),v=new api.CanvasSource(c,{codec:'vp8',quality:new api.Quality({bitrate:4e6}),keyFrameInterval:1});out.addVideoTrack(v,{frameRate:30});await out.start();for(let i=0;i<60;i++){x.fillStyle=`rgb(${40+i*3},110,90)`;x.fillRect(0,0,320,180);x.fillStyle='#d8c8a0';x.fillRect(i*4,40,60,90);await v.add(i/30,1/30);}v.close();await out.finalize();return new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(new Blob([target.buffer],{type:'video/webm'}));});},
   async still(p,t){const {comp,assets}=open(p);return pixels(await createImageBitmap(await api.exportFrame(comp,assets,t)));},
   async preview(p,t,scale=1,options={}){const {comp,assets}=open(p);for(const r of await api.prepareAssets(assets))if(r.status==='rejected')throw r.reason;const c=document.createElement('canvas');c.width=Math.round(comp.width*scale);c.height=Math.round(comp.height*scale);let last=null,same=0;for(let i=0;i<100&&same<4;i++){api.syncMedia(comp,assets,t,false);api.renderComposition(c.getContext('2d'),comp,assets,t,{onLookProblem:m=>{throw Error(m);},...options});const now=pixels(c);same=last&&compare(last,now).max===0?same+1:0;last=now;await new Promise(r=>setTimeout(r,25));}api.disposeCompositionMedia(comp.id);return last;},
   async movie(p){const {comp,assets}=open(p),{blob}=await api.exportVideo(comp,assets,()=>{},{pictureOnly:true}),input=new api.Input({source:new api.BlobSource(blob),formats:api.ALL_FORMATS}),track=await input.getPrimaryVideoTrack(),frames=[];for await(const f of new api.CanvasSink(track).canvases())frames.push(pixels(f.canvas));input.dispose();return frames;},
   mean(d,x=0,y=0,w=d.width,h=d.height){let s=0,n=0;for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){const p=(j*d.width+i)*4;s+=d.data[p]+d.data[p+1]+d.data[p+2];n+=3;}return s/n;}};
 },`/${name}`);
 const support=await page.evaluate(()=>lt.api.effectsSupport());assert.ok(support.supported,support.reason);
 if(runs('picture')){
  const src=await page.evaluate(()=>lt.picture()),film=await page.evaluate(()=>lt.footage());
  const assets=[{id:'p',type:'image',name:'p',src,width:640,height:400},{id:'v',type:'video',name:'v',src:film,width:320,height:180,duration:2}];
  const look=stack(fx('exposure',{stops:-1.2}),fx('grain',{amount:30}));
  const kinds={rectangle:box('rectangle'),ellipse:box('ellipse'),text:box('text',{text:'Flux',fontSize:70}),image:box('image',{assetId:'p'}),video:box('video',{assetId:'v'})};
  for(const [kind,layer] of Object.entries(kinds))await check(`A look changes a layer of type ${kind}, and preview and still are identical`,async()=>{
   const r=await page.evaluate(async([plain,looked])=>{const a=await lt.still(plain,.5),b=await lt.still(looked,.5),c=await lt.preview(looked,.5);return {change:lt.compare(a,b).mean,same:lt.compare(b,c),corner:[...b.data.slice(0,4)]};},[project([layer],assets),project([{...layer,fx:look}],assets)]);
   assert.ok(r.change>1,`mean change ${r.change}`);assert.ok(r.same.max<=(kind==='video'?2:0),`largest difference ${r.same.max}`);assert.deepEqual(r.corner,[16,32,48,255]);return `mean change ${r.change.toFixed(1)}, largest difference ${r.same.max}`;});
  await check('Every starter look draws on text, and nothing outside it is touched',async()=>{for(const l of STARTER_LOOKS){const effects=l.effects.map(e=>newEffect(e.effect,{settings:e.settings,opacity:e.opacity??1,blend:e.blend??'normal'})).filter(e=>!e.effect.startsWith('depth'));if(!effects.length)continue;const r=await page.evaluate(async([a,b])=>{const x=await lt.still(a,.5),y=await lt.still(b,.5);return {mean:lt.compare(x,y).mean,corner:[...y.data.slice(0,3)]};},[project([kinds.text]),project([{...kinds.text,fx:stack(...effects)}])]);assert.ok(r.mean>.01,`${l.name}: ${r.mean}`);assert.deepEqual(r.corner,[16,32,48],l.name);}return `${STARTER_LOOKS.length} looks`;});
  await check('The movie shows what the preview shows',async()=>{
   const animated=stack(fx('exposure',{stops:0},{keyframes:{stops:[{time:0,value:-3,ease:'linear'},{time:1.9,value:1.5,ease:'linear'}]}}));
   const r=await page.evaluate(async p=>{const frames=await lt.movie(p),rows=[];for(const i of [0,20,45,59])rows.push([lt.compare(frames[i],await lt.preview(p,i/30)).mean,lt.mean(frames[i],100,60,120,60)]);return {count:frames.length,rows};},project([{...kinds.image,fx:animated}],assets));
   assert.equal(r.count,60);for(const [mean] of r.rows)assert.ok(mean<4,JSON.stringify(r.rows));assert.ok(r.rows[3][1]>r.rows[0][1]*2,JSON.stringify(r.rows));return r.rows.map(x=>x[0].toFixed(2)).join(', ')+' mean difference after compression';});
  await check('Text that reaches outside its box is not cut off by a look',async()=>{
   const wide=box('text',{text:'Wideword',fontSize:60,width:60,height:30,x:100,stroke:'#ffffff',strokeWidth:6}),r=await page.evaluate(async([a,b])=>{const x=await lt.still(a,.5),y=await lt.still(b,.5);let worst=0;for(let i=0;i<x.data.length;i+=4){const ink=Math.abs(x.data[i]-16)+Math.abs(x.data[i+1]-32),left=Math.abs(y.data[i]-16)+Math.abs(y.data[i+1]-32);if(ink>150&&left<5)worst++;}return worst;},[project([wide]),project([{...wide,fx:stack(fx('exposure',{stops:-.3}))}])]);assert.equal(r,0,`${r} letter pixels lost`);});
  await check('Position, size and edges stay where they were',async()=>{
   for(const layer of [box('rectangle',{rotation:23,scaleX:1.3,scaleY:.7,cornerRadius:20}),box('image',{assetId:'p',rotation:-12,cornerRadius:24}),box('ellipse',{stroke:'#ffffff',strokeWidth:9})]){
    const r=await page.evaluate(async([a,b])=>lt.compare(await lt.still(a,.5),await lt.still(b,.5)),[project([layer],assets),project([{...layer,fx:stack(fx('exposure',{stops:.02}))}],assets)]);assert.ok(r.mean<1.2,`${layer.type}: ${JSON.stringify(r)}`);}});
  await check('Basic effects and opacity work on top of a look',async()=>{
   const layer=box('rectangle',{opacity:.5,effects:[{id:'b',type:'blur',enabled:true,amount:12}],fx:stack(fx('exposure',{stops:-2}))}),r=await page.evaluate(async([a,b])=>{const x=await lt.still(a,.5),y=await lt.still(b,.5);return {inside:lt.mean(x,150,80,20,20),plain:lt.mean(y,150,80,20,20),edge:lt.mean(x,59,80,2,20)};},[project([layer]),project([{...layer,fx:undefined}])]);
   assert.ok(r.inside<r.plain-10,JSON.stringify(r));assert.ok(Math.abs(r.edge-32)>.5,JSON.stringify(r));});
  await check('A 3D layer takes a look and keeps its transparent background',async()=>{
   const p=structuredClone(three),comp=getComp(p),layer=comp.layers.find(l=>l.type==='scene3d'),looked=structuredClone(p);getComp(looked).layers.find(l=>l.id===layer.id).fx=stack(fx('exposure',{stops:-2}));
   const r=await page.evaluate(async([a,b])=>{const x=await lt.still(a,1),y=await lt.still(b,1);return {...lt.compare(x,y),corner:lt.compare({...x,width:1,height:1,data:x.data.slice(0,4)},{width:1,height:1,data:y.data.slice(0,4)}).max};},[p,stampVersion(looked)]);assert.ok(r.mean>.2&&r.corner===0,JSON.stringify(r));return `mean change ${r.mean.toFixed(1)}`;});
  await check('Two layers with looks do not mix, and a turned off look changes nothing',async()=>{
   const a=box('rectangle',{id:'a',x:80,width:100,fx:stack(fx('exposure',{stops:-3}))}),b=box('rectangle',{id:'b',x:240,width:100,fx:stack(fx('exposure',{stops:1.5}))}),off={...b,fx:stack(fx('exposure',{stops:1.5},{enabled:false}))};
   const r=await page.evaluate(async([p,q,plain])=>{const x=await lt.still(p,.5);return {a:lt.mean(x,60,80,40,20),b:lt.mean(x,220,80,40,20),off:lt.compare(await lt.still(q,.5),await lt.still(plain,.5)).max};},[project([a,b]),project([off]),project([{...b,fx:undefined}])]);assert.ok(r.b>r.a*2&&r.off===0,JSON.stringify(r));});
 }
 if(runs('panel')){
  const save=async()=>{await page.keyboard.press('Escape');const pending=page.waitForEvent('download');await page.keyboard.press('Control+s');return JSON.parse(await fs.readFile(await (await pending).path(),'utf8'));};
  const canvas=()=>page.evaluate(async()=>{let last=null,same=0;for(let i=0;i<120&&same<4;i++){await new Promise(r=>setTimeout(r,30));const now=lt.pixels(document.querySelector('canvas'));same=last&&lt.compare(last,now).max===0?same+1:0;last=now;}return [...last.data].reduce((a,v,i)=>(a*31+v*(i%7+1))%1000000007,7);});
  const panel=page.getByRole('region',{name:'Look',exact:true}),selected=p=>getComp(p).layers.find(l=>l.name==='Rectangle');
  await page.getByRole('button',{name:'Add rectangle (R)',exact:true}).click();await page.getByRole('button',{name:'Design',exact:true}).click();
  const plain=await canvas();
  await check('A starter look can be put on a layer, and undone',async()=>{
   await panel.getByRole('button',{name:STARTER_LOOKS[0].name,exact:true}).click();await panel.locator('.fx-stack>li').first().waitFor();const looked=await canvas();assert.notEqual(looked,plain);
   const saved=await save();assert.equal(saved.version,2);assert.ok(selected(saved).fx.effects.length);assert.deepEqual(parseProject(JSON.stringify(saved)).project,saved);
   await page.getByRole('button',{name:'Undo (Ctrl+Z)',exact:true}).click();assert.equal(await canvas(),plain);assert.equal((await save()).version,1);
   await page.getByRole('button',{name:'Redo (Ctrl+Shift+Z)',exact:true}).click();assert.equal(await canvas(),looked);await page.getByRole('button',{name:'Undo (Ctrl+Z)',exact:true}).click();});
  await check('An effect can be added, changed as one undo step, and compared with the original',async()=>{
   await panel.getByRole('button',{name:'Add effect',exact:true}).click();await panel.locator('.fx-menu').getByRole('button',{name:'Exposure',exact:true}).click();
   const dial=panel.locator('input[type=range]').first();await dial.focus();for(let i=0;i<8;i++)await dial.press('ArrowRight');await dial.blur();const bright=await canvas();assert.notEqual(bright,plain);
   const value=selected(await save()).fx.effects[0].settings.stops;assert.ok(value>0);
   const hold=panel.getByRole('button',{name:'Original',exact:true});await hold.evaluate(e=>e.scrollIntoView({block:'center'}));const b=await hold.boundingBox();await page.mouse.move(b.x+5,b.y+5);await page.mouse.down();assert.equal(await canvas(),plain);await page.mouse.up();assert.equal(await canvas(),bright);return `exposure ${value}`;});
  await check('A setting can move over time, and the timeline shows it',async()=>{
   await panel.getByRole('button',{name:/^Add.*keyframe/i}).first().click();assert.equal(Object.keys(selected(await save()).fx.effects[0].keyframes).length,1);assert.ok(await page.locator('.look-key').count()>0);});
  if(shots){await panel.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,'panel.png')});}
  await check('The look is still there after reopening the browser tab',async()=>{const saved=await save();await page.getByText('Saved on this device',{exact:true}).waitFor();await page.reload();await page.getByText('Saved on this device',{exact:true}).waitFor();const again=await save();assert.deepEqual(selected(again).fx,selected(saved).fx);});
  await check('Nothing crashed',async()=>assert.deepEqual(errors,[]));
 }
}finally{await browser.close();server.close();await fs.rm(bundle,{force:true});}
if(errors.length)console.log('Page errors',errors);
if(failures.length||errors.length){console.log(`${failures.length} failed`);process.exitCode=1;}
