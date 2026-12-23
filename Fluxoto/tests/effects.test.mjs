import test from 'node:test';
import assert from 'node:assert/strict';
import {newEffect} from '../../FluxFX/format.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {applyAICommands,AI_SPEC,cropProject,fromMotion,getAIContext,newLayer,resizeProject,toMotion,validateProject} from '../src/model.mjs';
import {lookFromStack,readLooks,stackFromLook,writeLooks} from '../src/looks.mjs';

const photo=(fx,values={})=>newLayer('image',{id:'photo',src:'data:image/png;base64,AA==',...values,...(fx?{fx}:{})});
const project=(...layers)=>validateProject({format:'fluxoto-project',version:1,id:'p',name:'P',width:600,height:400,background:'#ffffff',layers});
const stack=(...effects)=>({version:1,effects});
test('projects without effects keep the old file version and fields',()=>{
  const p=project(photo());assert.equal(p.version,1);assert.equal('fx' in p.layers[0],false);
});
test('a stack marks the project version 2 and survives crop, resize and reopening',()=>{
  const p=project(photo(stack(newEffect('glow'))));assert.equal(p.version,2);assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))),p);
  assert.deepEqual(cropProject(p,{x:10,y:10,width:200,height:200}).layers[0].fx,p.layers[0].fx);assert.deepEqual(resizeProject(p,300,200,true).layers[0].fx,p.layers[0].fx);
  assert.equal(validateProject({...p,layers:p.layers.map(l=>({...l,fx:null}))}).version,1);
  assert.throws(()=>validateProject({...p,version:3}),/FluxFoto project/);assert.throws(()=>project(newLayer('shape',{fx:stack(newEffect('glow'))})),/photo image layers/);
});
test('other studios are warned that a stack needs a rendered copy',()=>{
  const motion=toMotion(project(photo(stack(newEffect('glow')))));assert.ok(motion.warnings.some(w=>/Effect stacks/.test(w)));assert.equal(fromMotion(motion).project.version,1);
});
test('AI can suggest an effect but never replace, hide or disguise one',()=>{
  const p=project(photo(stack(newEffect('exposure'))),newLayer('shape',{id:'box'})),next=applyAICommands(p,[{type:'addEffect',id:'photo',effect:'glow',settings:{amount:20},note:'Softens lamps'}]);
  const [mine,added]=next.layers[0].fx.effects;assert.deepEqual(mine,p.layers[0].fx.effects[0]);assert.equal(added.author,'ai');assert.equal(added.note,'Softens lamps');assert.equal(p.layers[0].fx.effects.length,1);
  for(const command of [{type:'addEffect',id:'photo',effect:'glow',author:'you'},{type:'addEffect',id:'photo',effect:'lut'},{type:'addEffect',id:'box',effect:'glow'},{type:'addEffect',id:'photo',effect:'glow',settings:{amount:900}},{type:'updateLayer',id:'photo',values:{fx:null}}])assert.throws(()=>applyAICommands(p,[command]));
  assert.throws(()=>applyAICommands(project(photo(null,{locked:true})),[{type:'addEffect',id:'photo',effect:'glow'}]),/Unlock/);
  const seen=getAIContext(next).layers[0];assert.equal('fx' in seen,false);assert.equal(seen.effects[1].effect,'glow');assert.match(AI_SPEC.limits,/glow \{amount 0 to 100, 0/);
});
test('looks are saved without masks and rebuilt with fresh ids',()=>{
  const mask={enabled:true,width:4,height:4,src:'',defaultAlpha:0,strokes:[]},p=project(photo(stack(newEffect('glow',{mask,note:'x',author:'ai'})))),look=lookFromStack(' Lamps ',p.layers[0].fx),memory={value:null,getItem(){return this.value;},setItem(k,v){this.value=v;}};
  assert.equal(look.name,'Lamps');writeLooks([look],memory);assert.deepEqual(readLooks(memory),[look]);const made=stackFromLook(look).effects[0];assert.equal(made.mask,null);assert.equal(made.author,'you');assert.notEqual(made.id,p.layers[0].fx.effects[0].id);
  memory.value='[{"name":"bad","effects":[{"effect":"none"}]},7]';assert.deepEqual(readLooks(memory),[]);memory.value='{';assert.deepEqual(readLooks(memory),[]);
  for(const starter of STARTER_LOOKS)assert.equal(stackFromLook(starter).effects.length,starter.effects.length);
});
