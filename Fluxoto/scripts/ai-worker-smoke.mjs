// Runs the built AI worker with the real models: click, correct, clean the edge, find the subject and estimate depth.
// Needs FLUX_MODELS (model files) and FLUX_PHOTO (the zebra sample). Run a build first.
import {chromium} from '@playwright/test';
import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {serveModels} from './ai-models.mjs';
const dist=path.resolve(import.meta.dirname,'../dist'),fx=path.resolve(import.meta.dirname,'../../FluxFX/ai'),photo=await fs.readFile(process.env.FLUX_PHOTO),models=await serveModels(process.env.FLUX_MODELS),types={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm'};
const jobs=(process.env.FLUX_JOBS||'select,depth,cutout').split(',');
const server=http.createServer(async(q,r)=>{const name=path.basename(new URL(q.url,'http://x').pathname);try{if(name==='photo.jpg')return r.end(photo);const from=name.endsWith('.mjs')?fx:dist;if(!name.includes('.'))return r.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><title>AI</title>');let body=await fs.readFile(path.join(from,name));if(name==='ai-worker.js')body=models.rewrite(body.toString());r.writeHead(200,{'content-type':types[path.extname(name)]||'application/octet-stream'}).end(body);}catch{r.writeHead(404).end();}});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch(process.env.FLUX_BROWSER?{executablePath:process.env.FLUX_BROWSER}:{channel:'msedge'});
try{
 const context=await browser.newContext(),{asked}=models,page=await context.newPage();page.on('console',m=>{if(/warn|error/.test(m.type()))console.log(m.type(),m.text().slice(0,300));});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const before=await page.evaluate(async()=>{const {createModelClient}=await import('/client.mjs');window.ai=createModelClient({url:'/ai-worker.js'});return ai.status('select');});
 assert.equal(asked.length,0,'asking for the status downloads nothing');assert.equal(before.ready,false);console.log(before);
  const out=await page.evaluate(async jobs=>{
  const px=await import('/pixels.mjs'),blob=await(await fetch('/photo.jpg')).blob(),bitmap=()=>createImageBitmap(blob),time=async f=>{const t=performance.now(),v=await f();return[v,Math.round(performance.now()-t)];},b=await bitmap(),out={size:[b.width,b.height]};
  const report=a=>({share:+(a.reduce((s,v)=>s+(v>127),0)/a.length).toFixed(4),box:px.bounds(a,b.width,b.height)}),show=(a,w=b.width,h=b.height)=>{const c=new OffscreenCanvas(w,h),x=c.getContext('2d'),d=x.createImageData(w,h);a.forEach((v,i)=>{d.data[i*4]=d.data[i*4+1]=d.data[i*4+2]=v;d.data[i*4+3]=255;});x.putImageData(d,0,0);return c.convertToBlob().then(x=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(x);}));};
  let alpha;
  if(jobs.includes('select')){
   let progress=0;[,out.load]=await time(()=>ai.load('select',{onProgress:v=>progress=v}));out.progress=progress;
   [,out.look]=await time(async()=>ai.ask('look',{key:'a',bitmap:await bitmap()}));
   const [first,t1]=await time(()=>ai.ask('select',{key:'a',points:[[.6,.35,1]],box:null}));out.click=t1;out.guesses=first.guesses.map(g=>px.area(g));out.best=first.best;
   const [second,t2]=await time(()=>ai.ask('select',{key:'a',points:[[.6,.35,1],[.2,.42,0]],box:null,previous:first.guesses[first.best]}));out.correct=t2;
   alpha=px.scoresToAlpha(second.guesses[0],256,256,b.width,b.height);out.selected=report(alpha);out.pictures={selected:await show(alpha)};
   const boxed=await ai.ask('select',{key:'a',points:[],box:[.33,.1,1,.86]});out.boxed=boxed.guesses.map(g=>px.area(g));
   out.wrongKey=await ai.ask('select',{key:'b',points:[[.5,.5,1]]}).catch(e=>e.message);
  }
  if(jobs.includes('depth')){const [d,t]=await time(async()=>ai.ask('depth',{bitmap:await bitmap()}));out.depth={ms:t,size:[d.width,d.height],min:d.values.reduce((a,b)=>Math.min(a,b)),max:d.values.reduce((a,b)=>Math.max(a,b))};const {min,max}=out.depth;(out.pictures??={}).depth=await show(d.values.map(v=>(v-min)/(max-min)*255),d.width,d.height);}
  if(jobs.includes('cutout')){const [m,t]=await time(async()=>ai.ask('cutout',{bitmap:await bitmap(),alpha:alpha??null}));out.cutout={ms:t,...report(m.alpha)};(out.pictures??={}).cutout=await show(m.alpha);}
  return out;
 },jobs);
 const pictures=out.pictures;delete out.pictures;console.log(JSON.stringify(out,null,1));
 if(process.env.FLUX_SHEET)for(const [n,d] of Object.entries(pictures))await fs.writeFile(path.join(process.env.FLUX_SHEET,n+'.png'),Buffer.from(d.split(',')[1],'base64'));
 if(jobs.includes('cutout'))assert.ok(out.cutout.share>.15&&out.cutout.share<.4);
 if(jobs.includes('select')){assert.equal(out.progress,1);assert.match(out.wrongKey,/again/);assert.ok(out.selected.share>.15&&out.selected.share<.32,'the large zebra is selected');assert.ok(out.selected.box.x>180,'the young zebra is left out');
  // Everything is kept: a second visit works with the connection cut.
  await models.close();await page.reload();
  const again=await page.evaluate(async()=>{const {createModelClient}=await import('/client.mjs'),ai=createModelClient({url:'/ai-worker.js'}),s=await ai.status('select');await ai.load('select');return s;});assert.equal(again.ready,true);assert.equal(again.bytes,0);}
 console.log('PASS');
}finally{await browser.close();server.close();await models.close().catch(()=>{});}
