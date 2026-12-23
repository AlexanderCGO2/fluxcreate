import test from 'node:test';import assert from 'node:assert/strict';
import {finishChecks} from '../src/finish-checks.mjs';import {validateProject,newLayer} from '../src/model.mjs';import {normalizeFinished} from '../../FluxCreate/shared/finished.mjs';import {encodeProject,decodeProject} from '../../FluxCreate/shared/browser.mjs';
const PIXEL='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const project=(layers,more={})=>validateProject({format:'fluxoto-project',version:1,id:'p',name:'P',width:1000,height:800,background:'#ffffff',layers,...more});
const texts=(p,size)=>finishChecks(p,size).map(x=>x.text);
test('a clean picture has nothing to report',()=>{assert.deepEqual(texts(project([newLayer('image',{id:'a',src:PIXEL,x:0,y:0,width:1000,height:800})]),()=>({width:2000,height:1600})),[]);});
test('soft photos, lost layers, sample words and hidden layers are named',()=>{
  const p=project([newLayer('image',{id:'a',name:'Beach',src:PIXEL,x:0,y:0,width:1000,height:800}),newLayer('shape',{id:'b',name:'Circle',x:2000,y:0}),newLayer('text',{id:'c',name:'Title',x:0,y:0,width:400}),newLayer('shape',{id:'d',visible:false}),newLayer('image',{id:'e',name:'Gone',src:''})]);
  const found=finishChecks(p,()=>({width:500,height:400}));assert.match(found.find(f=>f.id==='a').text,/200%/);assert.match(found.find(f=>f.id==='b').text,/outside/);assert.match(found.find(f=>f.id==='c').text,/sample words/);assert.match(found.find(f=>f.id==='e').text,/lost its picture/);assert.match(found.at(-1).text,/1 hidden layer /);
});
test('unknown photo size is not guessed, and a turned layer is measured by its real corners',()=>{
  assert.deepEqual(texts(project([newLayer('image',{id:'a',src:PIXEL,x:0,y:0,width:1000,height:800})])),[]);
  assert.deepEqual(texts(project([newLayer('shape',{id:'b',x:1010,y:300,width:200,height:20,rotation:0})])),['“Shape” lies outside the canvas and will not be seen.']);
  assert.deepEqual(texts(project([newLayer('shape',{id:'b',x:-160,y:100,width:150,height:400,rotation:90})])),[]);
});
test('the idea is kept, and projects without one stay as they were',()=>{assert.equal(project([],{brief:'Quiet morning'}).brief,'Quiet morning');assert.ok(!('brief' in project([])));assert.throws(()=>project([],{brief:'x'.repeat(2001)}));});
test('the finished picture travels in the file and a damaged one is ignored',()=>{
  const finished={version:1,width:1,height:1,savedAt:new Date().toISOString(),exact:true,picture:PIXEL},file=decodeProject(encodeProject('fluxoto',project([]),null,finished));
  assert.deepEqual(normalizeFinished(file.finished),finished);assert.ok(!('finished' in decodeProject(encodeProject('fluxoto',project([]),null))));
  for(const bad of [null,{...finished,version:2},{...finished,picture:'https://example.com/a.png'},{...finished,picture:'data:image/svg+xml;base64,AAAA'},{...finished,width:0}])assert.equal(normalizeFinished(bad),null);
  assert.equal(normalizeFinished({...finished,exact:'yes'}).exact,false);
});
