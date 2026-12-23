import test from 'node:test';
import assert from 'node:assert/strict';
import {activeEffects,depthAt,depthTable,groundDepth,hasActiveStack,newEffect,normalizeDepth,normalizeStack,packDepth,stretchDepth,unpackDepth} from '../index.mjs';

const depth={src:'data:image/png;base64,AA==',width:8,height:6};
test('a depth map keeps 16 bits, can be turned around and stays with its stack',()=>{
  const values=Float32Array.from({length:1000},(_,i)=>i/999),back=unpackDepth(packDepth(values),{encoding:'rg16'});assert.ok(back.every((v,i)=>Math.abs(v-values[i])<1/65535));
  assert.ok(Math.abs(unpackDepth(packDepth(values),{encoding:'rg16',flip:true})[0]-1)<1e-6);
  const only=normalizeStack({version:1,effects:[],depth});assert.equal(only.depth.author,'you');assert.deepEqual(normalizeStack(JSON.parse(JSON.stringify(only))),only);assert.equal(hasActiveStack(only),false);
});
test('unsafe or unknown depth maps are refused',()=>{
  for(const bad of [{src:'https://example.com/a.png'},{width:1},{width:9000},{encoding:'float'},{flip:1},{author:'x'},{note:'x'.repeat(121)}])assert.throws(()=>normalizeDepth({...depth,...bad}));
  assert.throws(()=>stretchDepth([2,2,2]),/no usable depth/);
});
test('effects that need depth wait for it, and Living Light also works without',()=>{
  const effects=['depth-blur','depth-haze','living-light'].map(name=>newEffect(name));
  assert.deepEqual(activeEffects(normalizeStack({version:1,effects})).map(e=>e.entry.effect),['living-light']);
  assert.equal(activeEffects(normalizeStack({version:1,effects,depth})).length,3);
});
test('slopes follow the relief and the ground recedes to the horizon',()=>{
  const ramp=Float32Array.from({length:64*32},(_,i)=>(i%64)/63),t=depthTable(ramp,64,32),mid=(16*64+32)*4;
  assert.ok(Math.abs(t[mid+1]-64/63)<.01);assert.ok(Math.abs(t[mid+2])<1e-6);
  const g=groundDepth(4,10,.5);assert.equal(depthAt(g,4,10,.5,.2),0);assert.ok(depthAt(g,4,10,.5,.99)>depthAt(g,4,10,.5,.6));
});
