// Browser check for transparent output and picture scenes. Needs ffmpeg on PATH for an independent
// reading of the exported files. Set FLUXCREATE_TEST_BROWSER to a Chrome or Edge executable if
// Playwright's own Chromium is not installed. Parts run alone with --part=picture, clip, alpha, cloud, tornado, mask or solid.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {createWorkbench} from '../server/index.mjs';
const {chromium}=createRequire(new URL('../../FluxCreate/package.json',import.meta.url))('@playwright/test');
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=name=>!part||part===name;
const out=path.resolve('artifacts/picture',part||'');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-y',...args],{maxBuffer:2**29});
const raw=(file,...pre)=>ff(...pre,'-i',file,'-f','rawvideo','-pix_fmt','rgba','-');
const W=640,H=360,at=(p,x,y,f=0)=>[...p.subarray((f*W*H+y*W+x)*4,(f*W*H+y*W+x)*4+4)];
// Synthetic inputs: a textured photo, a mask and a depth map covering the left half, and a clip whose brightness counts frames.
ff('-f','lavfi','-i',`testsrc2=s=${W}x${H}:d=1`,'-frames:v','1',out+'/photo.png');
await writeFile(out+'/half.pgm',Buffer.concat([Buffer.from(`P5 ${W} ${H} 255\n`),Buffer.from(Uint8Array.from({length:W*H},(_,i)=>i%W<W/2?255:0))]));ff('-i',out+'/half.pgm',out+'/half.png');
for(const [name,value] of [['white',()=>255],['ramp',i=>i%W*255/(W-1)]]){await writeFile(out+`/${name}.pgm`,Buffer.concat([Buffer.from(`P5 ${W} ${H} 255\n`),Buffer.from(Uint8Array.from({length:W*H},(_,i)=>value(i)))]));ff('-i',out+`/${name}.pgm`,out+`/${name}.png`);}
ff('-f','lavfi','-i',`color=black:s=${W/2}x${W/2}:d=1`,'-frames:v','1',out+'/square.png');
ff('-f','lavfi','-i',`color=black:s=${W}x${H}:r=30:d=1,format=yuv420p,geq=lum='40+N*6':cb=128:cr=128`,'-pix_fmt','yuv420p','-c:v','libvpx-vp9','-b:v','2M',out+'/clip.webm');
const app=await createWorkbench({dataDir:await mkdtemp(path.resolve('.test-data/picture-')),webDir:path.resolve(process.argv.includes('--staging')?'.staging-dist':'dist'),port:0});
const executablePath=process.env.FLUXCREATE_TEST_BROWSER?.includes(path.sep)?process.env.FLUXCREATE_TEST_BROWSER:undefined;
const browser=await chromium.launch({executablePath,args:['--enable-unsafe-swiftshader']}),checks=[],errors=[],pass=name=>{checks.push(name);console.log('ok',name);};
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text());});
 const button=name=>page.getByRole('button',{name,exact:true}),saved=()=>page.getByText('All changes saved locally').waitFor();
 async function open(template,commands=[]){const p=app.projects.create(undefined,template).project;if(commands.length)app.projects.patch(p.id,{baseRevision:0,summary:'Fixture',commands});await page.goto(app.origin+'/?project='+p.id);await page.locator('.viewport-canvas canvas').waitFor();await saved();await page.waitForTimeout(500);return p.id;}
 async function exported(kind,{background='filled',type,start,end}={}){
  await button('Export').click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:kind,exact:true}).click();
  await dialog.getByLabel('Background').selectOption(background);if(type)await dialog.getByLabel('File type').selectOption(type);
  if(start!==undefined){await dialog.getByLabel('Render start').fill(String(start));await dialog.getByLabel('Render end').fill(String(end));}
  const waiting=page.waitForEvent('download',{timeout:100000}).catch(async()=>{throw Error('No download: '+await page.locator('[role=alert]').allTextContents());});
  await dialog.getByRole('button',{name:kind==='Image'?'Save image':'Render video'}).click();const file=await waiting,target=path.join(out,checks.length+'-'+file.suggestedFilename());await file.saveAs(target);await dialog.waitFor({state:'detached'});return target;}
 async function choose(row,file){const chooser=page.waitForEvent('filechooser');await page.locator('.picture-file',{hasText:row}).getByRole('button',{name:/Choose file|Replace|Find file/}).click();await (await chooser).setFiles(out+'/'+file);}
 const project=id=>app.projects.get(id).project;
 const until=async(test,what)=>{for(let i=0;i<100;i++){if(await test())return;await page.waitForTimeout(100);}throw Error('Timed out: '+what);};
 // A flat wall facing the camera, 25 m away, fills the frame; anything hiding it is the picture.
 const front=[{op:'add',id:'wall',type:'primitive',x:0,y:0},...Object.entries({geometry:'box',size:12,scale:5,z:-30,color:'#ff0000'}).map(([param,value])=>({op:'set',nodeId:'wall',param,value})),{op:'add',id:'shot',type:'camera',x:0,y:100},...Object.entries({x:0,y:0,z:25}).map(([param,value])=>({op:'set',nodeId:'shot',param,value})),...['wall','shot'].map(id=>({op:'connect',edge:{id:'e_'+id,source:id,target:'output',input:'scene'}}))];

 if(runs('picture')){
 await open('motion');
 const clear=await exported('Image',{background:'transparent'}),pixels=raw(clear);let empty=0,solid=0;for(let i=3;i<pixels.length;i+=4){empty+=pixels[i]===0;solid+=pixels[i]===255;}
 assert.ok(empty>pixels.length/4*.5&&solid>1000,`empty ${empty}, solid ${solid}`);pass('a PNG has an empty background and solid type');

 const id=await open('blank',front);await button('Picture').first().click();
 await choose('Photo or clip','photo.png');await until(()=>project(id).picture,'picture saved');await saved();
 const box=await page.locator('.viewport-canvas canvas').boundingBox();assert.ok(Math.abs(box.width/box.height-W/H)<.01);pass('the canvas takes the framing of the picture');
 await page.waitForTimeout(500);
 const covered=raw(await exported('Image')),photo=raw(out+'/photo.png');assert.equal(covered.length,photo.length);assert.notDeepEqual(at(covered,480,180),at(photo,480,180));
 await choose('Subject mask','square.png');await page.getByText('same framing').waitFor();assert.equal(project(id).picture.mask,undefined);pass('a mask with other framing is refused with a reason');
 await choose('Subject mask','half.png');await until(()=>project(id).picture.mask,'mask saved');await saved();await page.waitForTimeout(500);
 const masked=raw(await exported('Image'));
 for(let y=0;y<H;y+=7)for(let x=0;x<W/2-2;x+=5)assert.deepEqual(at(masked,x,y),at(photo,x,y),`subject pixel ${x},${y}`);
 for(let y=0;y<H;y+=7)for(let x=W/2+2;x<W;x+=5)assert.deepEqual(at(masked,x,y),at(covered,x,y),`background pixel ${x},${y}`);
 pass('effects behind the subject are hidden and its pixels equal the original photo');
 const holdout=raw(await exported('Image',{background:'transparent'}));assert.equal(at(holdout,100,180)[3],0);assert.equal(at(holdout,480,180)[3],255);pass('transparent output cuts out the subject');
 // Depth alone: white (near, half the camera distance) hides the wall; black (far, three times) does not.
 await button('Remove subject mask').click();await until(()=>!project(id).picture.mask,'mask removed');await saved();
 await choose('Depth map','half.png');await until(()=>project(id).picture.depth,'depth saved');await saved();await page.waitForTimeout(500);
 const deep=raw(await exported('Image'));assert.deepEqual(at(deep,100,180),at(photo,100,180));assert.deepEqual(at(deep,480,180),at(covered,480,180));
 await page.getByLabel('White is near').click();await until(()=>!project(id).picture.whiteIsNear,'direction saved');await saved();
 const flipped=raw(await exported('Image'));assert.deepEqual(at(flipped,480,180),at(photo,480,180));assert.deepEqual(at(flipped,100,180),at(covered,100,180));pass('depth hides effects behind nearer parts, in either direction');
 await page.screenshot({path:out+'/panel.png'});

 await page.reload();await page.locator('.viewport-canvas canvas').waitFor();await page.waitForTimeout(1000);assert.equal(await page.locator('.picture-note').count(),0);assert.deepEqual(at(raw(await exported('Image')),480,180),at(photo,480,180));pass('the picture returns after a reload');
 await page.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('fluxini-pictures-v1');r.onsuccess=()=>{const tx=r.result.transaction('files','readwrite');tx.objectStore('files').clear();tx.oncomplete=()=>{r.result.close();resolve();};tx.onerror=reject;};}));
 await page.reload();await page.locator('.picture-note').waitFor();await button('Export').click();await page.getByRole('dialog').getByRole('button',{name:'Image',exact:true}).click();await button('Save image').click();await page.getByRole('alert').getByText('not stored in this browser').waitFor();
 await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();await button('Picture').first().click();await choose('Photo or clip','photo.png');await choose('Depth map','half.png');await page.locator('.picture-note').waitFor({state:'detached'});pass('a missing file stops the export with a reason and can be found again');

 }
 if(runs('clip')){
 const clip=await open('blank');await button('Picture').first().click();await choose('Photo or clip','clip.webm');await until(()=>project(clip).picture,'clip saved');await saved();assert.equal(project(clip).timeline.duration,1);await page.waitForTimeout(500);
 const frames=raw(await exported('Video',{start:0,end:1})),source=raw(out+'/clip.webm');assert.equal(frames.length,30*W*H*4);
 for(let f=0;f<30;f++)assert.ok(Math.abs(at(frames,320,180,f)[0]-at(source,320,180,f)[0])<=2,`frame ${f}: ${at(frames,320,180,f)} for ${at(source,320,180,f)}`);
 pass('every exported frame shows the matching clip frame');
 // The same clip as a moving mask over a red wall: each frame is then picture × mask + wall × (1 − mask).
 app.projects.patch(clip,{baseRevision:project(clip).revision,summary:'Wall',commands:front});await page.reload();await page.locator('.viewport-canvas canvas').waitFor();await saved();await page.waitForTimeout(500);const wall=at(raw(await exported('Image')),320,180)[1];await button('Picture').first().click();
 await choose('Subject mask','clip.webm');await until(()=>project(clip).picture.mask,'mask clip saved');await saved();await page.waitForTimeout(500);
 const moving=raw(await exported('Video',{start:0,end:1}));for(let f=0;f<30;f++){const v=at(source,320,180,f)[1],want=v*v/255+wall*(1-v/255),got=at(moving,320,180,f)[1];assert.ok(Math.abs(got-want)<=4,`mask frame ${f}: ${got} for ${want}`);}
 pass('a moving mask stays on the same frame as the clip');

 }
 if(runs('alpha')){
 await open('motion',[{op:'timeline',duration:1,fps:24}]);
 const alphaFile=await exported('Video',{background:'transparent',type:'webm',start:0,end:.5});
 const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',alphaFile])).streams[0];assert.equal(probe.tags.alpha_mode??probe.tags.ALPHA_MODE,'1');
 const zipFile=await exported('Video',{background:'transparent',type:'frames',start:0,end:.5});
 execFileSync('python3',['-c','import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;assert len(z.namelist())==12;z.extractall(sys.argv[2])',zipFile,out+'/frames']);pass('PNG frames arrive as a valid ZIP');
 const size=1280*720*4,video=raw(alphaFile,'-c:v',probe.codec_name==='vp9'?'libvpx-vp9':'libvpx');assert.equal(video.length,size*12);let worst=0;
 for(const f of [0,5,11]){const still=raw(`${out}/frames/frame-${String(f).padStart(5,'0')}.png`);let sum=0;for(let i=3;i<size;i+=4)sum+=Math.abs(still[i]-video[f*size+i]);worst=Math.max(worst,sum/(size/4));}
 assert.ok(worst<2,'mean alpha difference '+worst);pass('WebM alpha read by ffmpeg matches the PNG frames');
 const played=await page.evaluate(async data=>{const v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'video/webm'}));await new Promise((y,n)=>{v.onloadeddata=y;v.onerror=()=>n(Error('decode'));});await v.play();await new Promise(y=>v.requestVideoFrameCallback(y));v.pause();const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const x=c.getContext('2d');x.drawImage(v,0,0);return [x.getImageData(2,2,1,1).data[3],x.getImageData(0,0,c.width,c.height).data.filter((n,i)=>i%4===3&&n>250).length];},(await import('node:fs')).readFileSync(alphaFile).toString('base64'));
 assert.ok(played[0]<=2&&played[1]>1000,String(played));pass('the browser plays the WebM with its transparency');
 }
 if(runs('cloud')||runs('tornado')||runs('mask')||runs('solid')){await page.setViewportSize({width:900,height:400});// Volumes are slow to preview without a graphics card.
 // The cloud's box spans about 20 to 30 m from the camera, so a flat picture 25 m away stands in its middle.
 const total=p=>{let sum=0;for(let i=3;i<p.length;i+=4)sum+=p[i];return sum;};
 // Largest alpha step between neighbours in a row. A soft volume has none; a cut leaves a wall.
 const step=p=>{let most=0;for(let y=0;y<H;y++)for(let x=1;x<W;x++)most=Math.max(most,Math.abs(at(p,x,y)[3]-at(p,x-1,y)[3]));return most;};
 for(const template of ['cloud','tornado'].filter(name=>runs(name)||runs('mask'))){
  const id=await open(template),layer=async change=>{if(change){const p=project(id);app.projects.patch(id,{baseRevision:p.revision,summary:'Distances',commands:[{op:'picture',value:{...p.picture,...change}}]});await page.reload();await page.locator('.viewport-canvas canvas').waitFor();await saved();await page.waitForTimeout(700);}return raw(await exported('Image',{background:'transparent'}));};
  await button('Picture').first().click();await choose('Photo or clip','photo.png');await until(()=>project(id).picture,'picture saved');await saved();const whole=await layer();
  if(runs(template)){
  await choose('Depth map','white.png');await until(()=>project(id).picture.depth,'depth saved');await saved();
  const parts=[];for(const near of [24,26,60])parts.push(total(await layer({near,far:100})));
  assert.ok(parts[0]>0&&parts[0]<parts[1]&&parts[1]<total(whole),template+' '+parts+' of '+total(whole));assert.ok(Math.abs(parts[2]/total(whole)-1)<.01,template+' '+parts+' of '+total(whole));pass(`a ${template} shows only the part in front of the picture`);
  await button('Picture').first().click();await choose('Depth map','ramp.png');await until(()=>project(id).picture.depth.name==='ramp.png','ramp saved');await saved();
  const ramp=await layer({near:15,far:40});assert.ok(total(ramp)>0&&step(ramp)<=step(whole)+6,`${template} step ${step(ramp)}, uncut ${step(whole)}`);pass(`a ${template} fades out along a sloping depth map`);
  }
  if(runs('mask')){
  if(project(id).picture.depth){await button('Picture').first().click();await button('Remove depth map').click();await until(()=>!project(id).picture.depth,'depth removed');await saved();}
  await choose('Subject mask','white.png');await until(()=>project(id).picture.mask,'mask saved');await saved();
  const front=total(await layer({subject:25}));assert.ok(front>0&&front<total(whole)*.95,`${template} ${front} of ${total(whole)}`);pass(`a ${template} keeps the part in front of a masked subject`);
  }
 }
 if(runs('solid')){
 // A solid object still hides the cloud behind it, and is itself covered only by the cloud in front of it.
 const id=await open('cloud',[{op:'add',id:'ball',type:'primitive',x:0,y:0},...Object.entries({geometry:'sphere',size:1,y:2.5,z:9,color:'#ff0000'}).map(([param,value])=>({op:'set',nodeId:'ball',param,value})),{op:'connect',edge:{id:'e_ball',source:'ball',target:'output',input:'scene'}}]);
 const red=p=>{let n=0;for(let i=0;i<p.length;i+=4)n+=p[i]>p[i+2]*2&&p[i+3]===255;return n;},alone=red(raw(await exported('Image',{background:'transparent'})));assert.ok(alone>50,'ball '+alone);
 await button('Picture').first().click();await choose('Photo or clip','photo.png');await until(()=>project(id).picture,'picture saved');await saved();await page.waitForTimeout(500);const before=red(raw(await exported('Image',{background:'transparent'})));
 await choose('Depth map','white.png');await until(()=>project(id).picture.depth,'depth saved');await saved();const place=async z=>{const p=project(id);app.projects.patch(id,{baseRevision:p.revision,summary:'Move',commands:[{op:'picture',value:{...p.picture,near:60,far:100}},{op:'set',nodeId:'ball',param:'z',value:z}]});await page.reload();await page.locator('.viewport-canvas canvas').waitFor();await saved();await page.waitForTimeout(700);return red(raw(await exported('Image',{background:'transparent'})));};
 const near=await place(9);assert.ok(Math.abs(near/before-1)<.05,`ball ${near} for ${before}`);assert.ok(await place(-6)<before/2);pass('solid objects hide the cloud behind them and sit inside it');
 }
 }
 assert.deepEqual(errors,[]);pass('no browser errors');
}finally{await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,1));await browser.close();await app.close();if(errors.length)console.log(errors.slice(0,5));}
