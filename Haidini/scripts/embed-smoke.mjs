// Browser check for src/embed.ts: other apps must get the same picture as the transparent PNG export.
// Needs ffmpeg. Run one group with --part=still, simulation, volume, picture, water or life.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createWorkbench} from '../server/index.mjs';
const {chromium}=createRequire(new URL('../../FluxCreate/package.json',import.meta.url))('@playwright/test');
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=name=>!part||part===name,W=640,H=360;
const out=path.resolve('artifacts/embed',part||'');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y',...args],{maxBuffer:2**29}),raw=file=>ff('-i',file,'-f','rawvideo','-pix_fmt','rgba','-');
ff('-f','lavfi','-i',`testsrc2=s=${W}x${H}:d=1`,'-frames:v','1',out+'/photo.png');
for(const [name,value] of [['half',i=>i%W<W/2?255:0],['ramp',i=>i%W*255/(W-1)]]){await writeFile(out+`/${name}.pgm`,Buffer.concat([Buffer.from(`P5 ${W} ${H} 255\n`),Buffer.from(Uint8Array.from({length:W*H},(_,i)=>value(i)))]));ff('-i',out+`/${name}.pgm`,out+`/${name}.png`);}
// A plain page from another origin stands in for the other app.
await build({stdin:{contents:"export {createSceneRenderer} from './src/embed.ts';",resolveDir:process.cwd()},bundle:true,format:'esm',target:'es2022',minify:true,outfile:out+'/embed.js'});
await build({entryPoints:['src/engine/simulation.worker.ts'],bundle:true,format:'esm',target:'es2022',outfile:out+'/worker.js'});
const host=createServer(async(req,res)=>{const name=path.basename(new URL(req.url,'http://x').pathname);try{const type={'.js':'text/javascript','.png':'image/png'}[path.extname(name)];if(!type){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Host</title>');return;}res.setHeader('Content-Type',type);res.end(await readFile(path.join(out,name)));}catch{res.statusCode=404;res.end();}});
await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
const app=await createWorkbench({dataDir:await mkdtemp(path.resolve('.test-data/embed-')),webDir:path.resolve(process.argv.includes('--staging')?'.staging-dist':'dist'),port:0});
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']}),errors=[],pass=name=>console.log('ok',name);
try{
 const page=await browser.newPage({viewport:{width:900,height:400},acceptDownloads:true}),other=await browser.newPage();
 for(const p of [page,other])p.on('pageerror',e=>errors.push(e.message));
 await other.goto(`http://127.0.0.1:${host.address().port}/app/editor`);
 await other.evaluate(async()=>{const {createSceneRenderer}=await import('/embed.js');window.make=()=>createSceneRenderer({workerURL:'/worker.js'});window.scene=make();window.bitmap=async name=>createImageBitmap(await (await fetch('/'+name+'.png')).blob());
  window.shot=async(frame,project)=>{if(project)await scene.setProject(project);const picture=frame.picture&&{...frame.picture};for(const role of ['source','mask','depth'])if(picture?.[role])picture[role]=await bitmap(picture[role]);const canvas=await scene.render({...frame,picture});const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;copy.getContext('2d').drawImage(canvas,0,0);return canvas.toDataURL('image/png').split(',')[1];};});
 const saved=()=>page.getByText('All changes saved locally').waitFor(),project=id=>app.projects.get(id).project;
 const node=(id,type,params)=>[{op:'add',id,type,x:0,y:0},...Object.entries(params).map(([param,value])=>({op:'set',nodeId:id,param,value})),{op:'connect',edge:{id:'e_'+id,source:id,target:'output',input:'scene'}}];
 async function compare(name,template,commands=[],files={},settings={},tolerance=0){
  const id=app.projects.create(undefined,template).project.id;if(commands.length)app.projects.patch(id,{baseRevision:0,summary:'Fixture',commands});
  await page.goto(app.origin+'/?project='+id);await page.locator('.viewport-canvas canvas').waitFor();await saved();await page.getByRole('button',{name:'Picture',exact:true}).first().click();
  for(const [row,key,file] of [['Photo or clip','source','photo'],['Subject mask','mask',files.mask],['Depth map','depth',files.depth]])if(file){const chooser=page.waitForEvent('filechooser');await page.locator('.picture-file',{hasText:row}).getByRole('button',{name:'Choose file'}).click();await (await chooser).setFiles(out+'/'+file+'.png');for(let i=0;!project(id).picture?.[key];i++){assert.ok(i<100,'file '+row);await page.waitForTimeout(100);}await saved();}
  if(Object.keys(settings).length){const p=project(id);app.projects.patch(id,{baseRevision:p.revision,summary:'Distances',commands:[{op:'picture',value:{...p.picture,...settings}}]});await page.reload();await page.locator('.viewport-canvas canvas').waitFor();await saved();}
  await page.waitForTimeout(500);await page.getByRole('button',{name:'Export',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Image',exact:true}).click();await dialog.getByLabel('Background').selectOption('transparent');
  const waiting=page.waitForEvent('download',{timeout:90000});await dialog.getByRole('button',{name:'Save image'}).click();const file=await waiting;await file.saveAs(`${out}/${name}-export.png`);await page.goto('about:blank');
  const p=project(id),time=Number(/frame-(\d+)/.exec(file.suggestedFilename())[1])/p.timeline.fps,{subject,near,far,whiteIsNear}=p.picture;
  await writeFile(`${out}/${name}-embed.png`,Buffer.from(await other.evaluate(([frame,p])=>shot(frame,p),[{time,width:W,height:H,picture:{source:'photo',...files,subject,near,far,whiteIsNear}},p]),'base64'));
  const a=raw(`${out}/${name}-export.png`),b=raw(`${out}/${name}-embed.png`);assert.equal(a.length,W*H*4);assert.equal(b.length,a.length);let most=0,count=0,shown=0;for(let i=0;i<a.length;i++){const alpha=i|3,d=tolerance&&i!==alpha?Math.abs(a[i]*a[alpha]-b[i]*b[alpha])/255:Math.abs(a[i]-b[i]);most=Math.max(most,d);count+=d>0;if(i%4===3)shown+=a[i]>0;}
  assert.ok(shown>200,name+' is empty');assert.ok(most<=tolerance,`${name}: ${count} values differ, by up to ${most}`);pass(most?`${name} is within ${most.toFixed(1)} levels of the export`:`${name} is identical to the export`);return p;
 }
 // CPU sprites are turned towards the camera in JavaScript, where rounding differs slightly from the page's orbit camera.
 const smoke={count:1500,rate:500,particleStyle:'smoke',size:.3,endSize:3,opacity:.45,lifeTransition:true,buoyancy:1,gravity:0};
 if(runs('still')){await compare('type','motion');await compare('camera','blank',[...node('ball','primitive',{geometry:'torus',size:2,color:'#ff8800'}),...node('shot','camera',{x:6,y:4,z:9})]);}
 if(runs('simulation')){await compare('particles','blank',node('smoke','particleSim',smoke));await compare('particles-cpu','blank',node('smoke','particleSim',{...smoke,simulationBackend:'CPU'}),{},{},2);await compare('water','water');}
 if(runs('water')){
  await compare('water-masked','water',[],{mask:'half'},{subject:14});await compare('water-depth','water',[],{depth:'ramp'},{near:12,far:30});
  const water=project(app.projects.create(undefined,'water').project.id);for(const [name,ok] of await other.evaluate(async p=>{
   const node=p.graph.nodes.find(n=>n.type==='water');Object.assign(node.params,{obstacle:0,showBasin:false});
   const flat=(color,half)=>{const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,half?160:320,180);if(half){x.fillStyle=half;x.fillRect(160,0,160,180);}return c;};
   const draw=async picture=>{await scene.setProject(p);const c=await scene.render({time:1,width:320,height:180,camera:{position:[0,3,14],target:[0,-1,0]},picture}),o=document.createElement('canvas');o.width=320;o.height=180;const x=o.getContext('2d');x.drawImage(c,0,0);return x.getImageData(0,0,320,180).data;};
   const light=d=>{let sum=0,n=0;for(let i=0;i<d.length;i+=4)if(d[i+3]===255){sum+=d[i]+d[i+1]+d[i+2];n++;}return {mean:sum/n/3,n};};
   const day=light(await draw({source:flat('#d8d8d8')})),night=light(await draw({source:flat('#202020')})),hidden=await draw({source:flat('#d8d8d8'),mask:flat('#fff','#000'),subject:2});
   let left=0,right=0;for(let y=0;y<180;y++)for(let x=0;x<320;x++)if(hidden[(y*320+x)*4+3]>0){if(x<158)left++;else if(x>162)right++;}
   const plain=await draw({mask:flat('#000')});node.params.opacity=0;const none=await draw({source:flat('#d8d8d8')});
   return [['water takes its light from the picture',day.n>3000&&night.n>3000&&day.mean>night.mean*2.5],['water stays behind a masked subject',left===0&&right>1000],['water still draws without a picture',plain.some((v,i)=>i%4===3&&v>0)],['water at zero opacity leaves the picture alone',none.every((v,i)=>i%4!==3||v===0)]];},water)){assert.ok(ok,name);pass(name);}
 }
 if(runs('volume')){await compare('tornado','tornado');await compare('cloud','cloud');}
 if(runs('picture')){await compare('masked','motion',[],{mask:'half'},{subject:20});await compare('depth','tornado',[],{depth:'ramp'},{near:15,far:40});}
 if(runs('life')){
  const p=app.projects.create(undefined,'blank').project.id;app.projects.patch(p,{baseRevision:0,summary:'Fixture',commands:node('smoke','particleSim',smoke)});const value=project(p);
  const result=await other.evaluate(async p=>{const size={width:320,height:180,camera:{position:[0,2,14],target:[0,1,0]}},r=[];await scene.setProject(p);
   const first=await shot({time:1,...size});r.push(['a frame drawn again after another time is the same',await shot({time:2,...size})!==first&&await shot({time:1,...size})===first]);
   const stop=new AbortController(),late=scene.render({time:6,...size,signal:stop.signal}).then(()=>'drawn',e=>e.name);setTimeout(()=>stop.abort(),30);r.push(['a render can be cancelled',await late==='AbortError']);
   r.push(['the next render is right after a cancelled one',await shot({time:1,...size})===first]);
   const green=structuredClone(p);for(const n of green.graph.nodes)if(n.type==='particleSim')Object.assign(n.params,{color:'#00ff00',endColor:'#00ff00'});await scene.setProject(green);const canvas=await scene.render({time:1,...size}),c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(canvas,0,0);const d=x.getImageData(0,0,320,180).data;let g=0,o=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>60){d[i+1]>d[i]+30?g++:o++;}r.push(['a colour change shows, with straight alpha',g>50&&o===0]);
   r.push(['a bad size is refused',await scene.render({time:1,...size,width:5000}).then(()=>false,()=>true)]);
   r.push(['a broken scene is refused and the last one stays',await scene.setProject({}).then(()=>false,()=>true)&&!!await scene.render({time:1,...size})]);
   // Browsers keep about 16 graphics contexts; leaking them would break the oldest one.
   for(let i=0;i<20;i++){const extra=make();extra.dispose();}r.push(['closed renderers free their graphics context',await scene.setProject(p).then(()=>shot({time:1,...size}))===first]);
   const pending=scene.render({time:9,...size}).then(()=>false,()=>true);scene.dispose();r.push(['closing stops a running render',await pending&&await scene.render({time:1,...size}).then(()=>false,()=>true)]);return r;},value);
  // An empty frame must not repeat the last one.
  result.push(...await other.evaluate(async p=>{const scene=make(),covered=async()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(await scene.render({time:1,width:320,height:180}),0,0);return x.getImageData(0,0,320,180).data.filter((v,i)=>i%4===3&&v>0).length;};
   const node=p.graph.nodes.find(n=>n.type==='water');Object.assign(node.params,{obstacle:0,showBasin:false});await scene.setProject(p);const shown=await covered();node.params.opacity=0;await scene.setProject(p);const gone=await covered();scene.dispose();return [['a scene faded to nothing gives an empty frame',shown>200&&gone===0]];},project(app.projects.create(undefined,'water').project.id)));
  // Hiding the basin must leave the water itself where it was, without starting the simulation again.
  const water=project(app.projects.create(undefined,'water').project.id);result.push(...await other.evaluate(async p=>{
   const scene=make(),size={width:320,height:180,camera:{position:[0,1,13],target:[0,-1,0]}},pixels=async(time=1)=>{const c=document.createElement('canvas');c.width=320;c.height=180;const x=c.getContext('2d');x.drawImage(await scene.render({time,...size}),0,0);return x.getImageData(0,0,320,180).data;};
   const node=p.graph.nodes.find(n=>n.type==='water');node.params.obstacle=0;await scene.setProject(p);await pixels(.5);const shown=await pixels();node.params.showBasin=false;const Real=Worker;let started=0;window.Worker=class extends Real{constructor(...args){super(...args);started++;}};await scene.setProject(p);const hidden=await pixels();window.Worker=Real;
   let gone=0,kept=0,added=0;for(let i=3;i<shown.length;i+=4){if(shown[i]>0&&hidden[i]===0)gone++;if(hidden[i]>0)kept++;if(hidden[i]>shown[i])added++;}
   node.params.showBasin=true;await scene.setProject(p);const back=await pixels();scene.dispose();return [['the basin can be hidden while the water stays',gone>200&&kept>200&&added===0],['showing it again gives the same picture, without a new simulation',started===0&&back.every((v,i)=>v===shown[i])]];},water));
  for(const [name,ok] of result){assert.ok(ok,name);pass(name);}
 }
 assert.deepEqual(errors,[]);pass('no browser errors');
}finally{await browser.close();await app.close();host.close();}
