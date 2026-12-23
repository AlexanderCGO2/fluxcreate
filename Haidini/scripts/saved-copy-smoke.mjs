// Browser check for the finished picture inside a saved copy. Needs ffmpeg on PATH for an independent reading.
// Set FLUXCREATE_TEST_BROWSER to a Chrome or Edge executable if Playwright's own Chromium is not installed.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {createWorkbench} from '../server/index.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
import {normalizeFinished} from '../../FluxCreate/shared/finished.mjs';
const {chromium}=createRequire(new URL('../../FluxCreate/package.json',import.meta.url))('@playwright/test');
const out=path.resolve('artifacts/saved-copy');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const raw=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-f','rawvideo','-pix_fmt','rgba','-'],{maxBuffer:2**30});
const app=await createWorkbench({dataDir:await mkdtemp(path.resolve('.test-data/saved-copy-')),webDir:path.resolve(process.argv.includes('--staging')?'.staging-dist':'dist'),port:0});
const executablePath=process.env.FLUXCREATE_TEST_BROWSER?.includes(path.sep)?process.env.FLUXCREATE_TEST_BROWSER:undefined;
const browser=await chromium.launch({executablePath,args:['--enable-unsafe-swiftshader']}),errors=[];let checks=0;const pass=name=>{checks++;console.log('ok',name);};
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text());});
 const button=name=>page.getByRole('button',{name,exact:true}),dialog=page.getByRole('dialog');
 const {id}=app.projects.create(undefined,'motion').project;
 app.projects.patch(id,{baseRevision:0,summary:'Fixture',commands:[{op:'look',value:{version:1,effects:[newEffect('exposure',{settings:{stops:-1}})]}}]});
 await page.goto(app.origin+'/?project='+id);await page.locator('.viewport-canvas canvas').first().waitFor();await page.getByText('All changes saved locally').waitFor();await page.waitForTimeout(500);
 const save=async(click,name)=>{const waiting=page.waitForEvent('download',{timeout:100000});await click();const file=await waiting,target=path.join(out,name);await file.saveAs(target);return target;};
 await button('Export').click();const copy=await save(()=>button('Save a copy').click(),'copy.fluxini.json');await button('Save a copy').and(page.locator(':enabled')).waitFor();
 const pack=JSON.parse(await readFile(copy,'utf8')),finished=normalizeFinished(pack.finished);
 assert.ok(finished,'the copy holds a finished picture');assert.equal(finished.exact,true);assert.deepEqual([finished.width,finished.height],[1280,720]);assert.ok(finished.time>=0);assert.ok(!('finished' in pack.project));
 await writeFile(out+'/finished.png',Buffer.from(finished.picture.split(',')[1],'base64'));
 await dialog.getByRole('button',{name:'Image',exact:true}).click();const image=await save(()=>dialog.getByRole('button',{name:'Save image'}).click(),'image.png');await dialog.waitFor({state:'detached'});
 const a=raw(out+'/finished.png'),b=raw(image);assert.equal(a.length,1280*720*4);assert.deepEqual(a,b);assert.ok(new Set(a).size>20,'the picture is not empty');
 pass('a saved copy holds exactly the image that Save image gives, with the look');

 const count=app.projects.list().length;await page.locator('input[type=file][accept*=".fluxini"]').setInputFiles(copy);
 for(let i=0;i<100&&app.projects.list().length===count;i++)await page.waitForTimeout(100);
 const added=app.projects.list().find(p=>p.id!==id&&p.name===pack.project.name);assert.ok(added);const project=app.projects.get(added.id).project;
 assert.deepEqual(project.graph,pack.project.graph);assert.ok(!('finished' in project));pass('the copy opens as before');

 await page.goto(app.origin+'/?project='+id);await page.locator('.viewport-canvas canvas').first().waitFor();await page.getByText('All changes saved locally').waitFor();await page.waitForTimeout(500);
 await page.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(done){done(null);};});
 await button('Export').click();const bare=JSON.parse(await readFile(await save(()=>button('Save a copy').click(),'without.fluxini.json'),'utf8'));
 assert.deepEqual(bare.project,pack.project);assert.ok(!('finished' in bare));await page.getByRole('alert').getByText('without a finished picture').waitFor();pass('a picture that cannot be drawn never stops the copy');
 await page.getByRole('button',{name:'Dismiss message'}).click();await page.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(){};});
 const late=JSON.parse(await readFile(await save(()=>button('Save a copy').click(),'late.fluxini.json'),'utf8'));assert.deepEqual(late.project,pack.project);assert.ok(!('finished' in late));pass('a picture that takes too long is left out after 30 seconds');
 await page.getByText('without a finished picture').waitFor();let downloads=0;page.on('download',()=>downloads++);
 await button('Save a copy').click();await page.getByText('Adding the finished picture…').waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});await page.waitForTimeout(1500);assert.equal(downloads,0);pass('closing the dialog cancels the copy');
 assert.deepEqual(errors,[]);console.log(checks+' checks passed');
}catch(e){console.error(e);if(errors.length)console.error(errors);await browser.contexts()[0]?.pages()[0]?.screenshot({path:out+'/failure.png'});process.exitCode=1;}finally{await browser.close();await app.close();}
