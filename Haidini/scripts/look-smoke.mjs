// Browser check for looks on the finished scene. Needs ffmpeg on PATH for an independent reading of the
// exported files. Set FLUXCREATE_TEST_BROWSER to a Chrome or Edge executable if Playwright's own Chromium
// is not installed. Parts run alone with --part=still, video or panel.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {createWorkbench} from '../server/index.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
const {chromium}=createRequire(new URL('../../FluxCreate/package.json',import.meta.url))('@playwright/test');
const part=process.argv.find(a=>a.startsWith('--part='))?.slice(7),runs=name=>!part||part===name;
const out=path.resolve('artifacts/look',part||'');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const raw=(file,...pre)=>execFileSync('ffmpeg',['-v','error',...pre,'-i',file,'-f','rawvideo','-pix_fmt','rgba','-'],{maxBuffer:2**30});
const app=await createWorkbench({dataDir:await mkdtemp(path.resolve('.test-data/look-')),webDir:path.resolve(process.argv.includes('--staging')?'.staging-dist':'dist'),port:0});
const executablePath=process.env.FLUXCREATE_TEST_BROWSER?.includes(path.sep)?process.env.FLUXCREATE_TEST_BROWSER:undefined;
const browser=await chromium.launch({executablePath,args:['--enable-unsafe-swiftshader']}),checks=[],errors=[],pass=name=>{checks.push(name);console.log('ok',name);};
// One stop brighter doubles the light, which is linear; files hold sRGB values.
const linear=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;},display=v=>{v=Math.min(1,v);return 255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055);},brighter=v=>display(linear(v)*2);
const exposure=(values={})=>({version:1,effects:[newEffect('exposure',{settings:{stops:1},...values})]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text());});
 const button=name=>page.getByRole('button',{name,exact:true}),saved=()=>page.getByText('All changes saved locally').waitFor(),project=id=>app.projects.get(id).project;
 const until=async(test,what)=>{for(let i=0;i<100;i++){if(await test())return;await page.waitForTimeout(100);}throw Error('Timed out: '+what);};
 const show=async id=>{await page.goto(app.origin+'/?project='+id);await page.locator('.viewport-canvas canvas').first().waitFor();await saved();await page.waitForTimeout(500);};
 const open=async(template,commands=[])=>{const p=app.projects.create(undefined,template).project;if(commands.length)app.projects.patch(p.id,{baseRevision:0,summary:'Fixture',commands});await show(p.id);return p.id;};
 const change=async(id,...commands)=>{app.projects.patch(id,{baseRevision:project(id).revision,summary:'Fixture',commands});await show(id);};
 const exported=async(kind,{background='filled',type,start,end}={})=>{
  await button('Export').click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:kind,exact:true}).click();await dialog.getByLabel('Background').selectOption(background);if(type)await dialog.getByLabel('File type').selectOption(type);
  if(start!==undefined){await dialog.getByLabel('Render start').fill(String(start));await dialog.getByLabel('Render end').fill(String(end));}
  const waiting=page.waitForEvent('download',{timeout:100000}).catch(async()=>{throw Error('No download: '+await page.locator('[role=alert]').allTextContents());});
  await dialog.getByRole('button',{name:kind==='Image'?'Save image':'Render video'}).click();const file=await waiting,target=path.join(out,checks.length+'-'+file.suggestedFilename());await file.saveAs(target);await dialog.waitFor({state:'detached'});return target;};
 const compare=(before,after,want,tolerance,what)=>{assert.equal(before.length,after.length);let worst=0,changed=0;for(let i=0;i<before.length;i+=4){assert.equal(after[i+3],before[i+3],what+': alpha');if(before[i+3]<255)continue;for(let c=0;c<3;c++){worst=Math.max(worst,Math.abs(after[i+c]-want(before[i+c])));changed+=after[i+c]!==before[i+c];}}assert.ok(worst<=tolerance,`${what}: off by ${worst}`);return changed;};

 if(runs('still')){
 const id=await open('motion');assert.equal(await page.locator('.viewport-canvas canvas').count(),1);
 const plain=raw(await exported('Image')),clear=raw(await exported('Image',{background:'transparent'}));
 await change(id,{op:'look',value:exposure()});assert.equal(await page.locator('.viewport-canvas canvas').count(),2);
 assert.ok(compare(plain,raw(await exported('Image')),brighter,2,'filled')>10000);pass('a saved image has exactly the look');
 compare(clear,raw(await exported('Image',{background:'transparent'})),brighter,3,'transparent');pass('transparent output keeps its transparency under a look');
 await change(id,{op:'look',value:exposure({enabled:false})});assert.equal(await page.locator('.viewport-canvas canvas').count(),1);assert.deepEqual(raw(await exported('Image')),plain);pass('a look that is turned off changes nothing');
 await change(id,{op:'look',value:null});assert.deepEqual(raw(await exported('Image')),plain);pass('removing a look gives the exact scene back');
 await button('Picture').first().click();execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=640x360:d=1','-frames:v','1',out+'/photo.png']);
 await page.getByLabel('Picture file').setInputFiles(out+'/photo.png');await until(()=>project(id).picture,'picture saved');await saved();await page.waitForTimeout(500);
 const photo=raw(await exported('Image'));await change(id,{op:'look',value:exposure({settings:{stops:-1}})});compare(photo,raw(await exported('Image')),v=>display(linear(v)/2),2,'photo');
 // The editor shows the same look: compare the middle of a plain colour in the photo.
 const [shown,behind]=await page.evaluate(()=>[...document.querySelectorAll('.viewport-canvas canvas')].map(c=>{const copy=document.createElement('canvas');copy.width=c.width;copy.height=c.height;const x=copy.getContext('2d');x.drawImage(c,0,0);return [...x.getImageData(Math.round(c.width*.93),Math.round(c.height*.4),1,1).data];}));
 const w=640,i=(Math.round(360*.4)*w+Math.round(w*.93))*4;for(let c=0;c<3;c++)assert.ok(Math.abs(shown[c]-display(linear(photo[i+c])/2))<=6,`editor ${shown} for ${[...photo.slice(i,i+3)]}`);assert.equal(behind[3],0);
 await page.screenshot({path:out+'/photo-look.png'});pass('a look covers the photo and the scene, in files and in the editor');
 }
 if(runs('video')){
 const id=await open('motion',[{op:'timeline',duration:1,fps:24}]),range={start:0,end:.5},size=1280*720*4;
 const before=raw(await exported('Video',{...range,background:'transparent',type:'webm'}),'-c:v','libvpx-vp9');
 await change(id,{op:'look',value:exposure({settings:{stops:-1},keyframes:{opacity:[{time:.2,value:0,ease:'hold'},{time:.3,value:1,ease:'hold'}]}})});
 const after=raw(await exported('Video',{...range,background:'transparent',type:'webm'}),'-c:v','libvpx-vp9');assert.equal(after.length,before.length);assert.equal(after.length,12*size);
 // Average light of the solid pixels: video coding moves single pixels, not the whole picture.
 const light=(p,f)=>{let sum=0,n=0;for(let i=f*size;i<(f+1)*size;i+=4)if(before[i+3]>250){sum+=linear(p[i])+linear(p[i+1])+linear(p[i+2]);n++;}return sum/n;};
 for(const f of [0,4])assert.ok(Math.abs(light(after,f)/light(before,f)-1)<.02,`frame ${f}: ${light(after,f)/light(before,f)}`);
 for(const f of [8,11])assert.ok(Math.abs(light(after,f)/light(before,f)-.5)<.03,`frame ${f}: ${light(after,f)/light(before,f)}`);
 let solid=0;for(let i=3;i<size;i+=4)solid+=Math.abs(after[i]-before[i])>8;assert.ok(solid<size/4*.001,'alpha changed on '+solid);pass('an animated look starts at its keyframe in a transparent video');
 const filled=raw(await exported('Video',range));assert.equal(filled.length,12*size);pass('a filled video renders with a look');
 }
 if(runs('panel')){
 const id=await open('motion');await button('Looks').first().click();
 await button('Night film').click();await until(()=>project(id).look?.effects.length===4,'look saved');await saved();await page.waitForTimeout(500);await page.screenshot({path:out+'/look.png'});
 await page.getByRole('button',{name:/^Halation/}).click();const dial=page.getByRole('slider',{name:'Halation amount',exact:true});await dial.focus();await dial.press('ArrowRight');await until(()=>project(id).look.effects[1].settings.amount===49,'slider saved');await saved();pass('a starter look opens and its settings can be changed');
 await page.getByRole('button',{name:'Add keyframe for Halation amount'}).click();await until(()=>project(id).look.effects[1].keyframes.amount?.length===1,'keyframe saved');await saved();await page.screenshot({path:out+'/open.png'});pass('a setting can be animated');
 for(let i=0;i<3;i++){await button('Undo').click();await saved();await page.waitForTimeout(300);}assert.equal(project(id).look,undefined);assert.equal(await page.locator('.viewport-canvas canvas').count(),1);pass('undo takes the look away again');
 await writeFile(out+'/photo.fluxoto',JSON.stringify({format:'fluxoto-project',name:'Harbour',layers:[{name:'Photo',fx:{version:1,effects:[newEffect('grain'),newEffect('vignette')]}}]}));
 await page.getByLabel('Open look file').setInputFiles(out+'/photo.fluxoto');await until(()=>project(id).look?.effects.length===2,'look from a photo');await saved();assert.deepEqual(project(id).look.effects.map(e=>e.effect),['grain','vignette']);pass('the effects of a FluxFoto project open as a look');
 await page.locator('.fx-looks summary').click();const waiting=page.waitForEvent('download');await button('Download as a look file').click();const file=JSON.parse(await readFile(await (await waiting).path(),'utf8'));assert.equal(file.format,'flux-look');assert.equal(file.effects.length,2);pass('a look can be saved as a file for the other studios');
 const hold=button('Original');await hold.focus();await page.keyboard.down('Enter');await until(async()=>await page.locator('.viewport-canvas canvas').count()===1,'original shown');await page.keyboard.up('Enter');await until(async()=>await page.locator('.viewport-canvas canvas').count()===2,'look shown again');pass('holding Original shows the scene without its look');
 await page.reload();await page.locator('.look-canvas').waitFor();pass('the look returns after a reload');
 // The look fills the scene's place exactly, and handles stay on top of it.
 const boxes=await page.locator('.viewport-canvas canvas').evaluateAll(list=>list.map(c=>{const r=c.getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));assert.deepEqual(boxes[0],boxes[1]);
 await button('Looks').first().click();await page.locator('.scene-node').first().click();await page.waitForTimeout(500);await page.screenshot({path:out+'/handles.png'});
 }
 assert.deepEqual(errors,[]);console.log(checks.length+' checks passed');
}finally{await browser.close();await app.close?.();}
process.exit(0);
