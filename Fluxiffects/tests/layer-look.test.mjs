import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlankProject,createLayer,getComp,parseProject} from '../src/core.mjs';
import {canHaveLook,lookFrom,projectVersion,stampVersion,withLook} from '../src/layer-look.mjs';
import {applyProposal,fingerprintProject,projectForAI} from '../src/ai-commands.mjs';
import {stackAt} from '../../Fluximiere/src/effects.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {stackFromLook} from '../../Fluxoto/src/looks.mjs';
import {encodeExchange,decodeExchange,toFluxiffects} from '@flux-studio/exchange';

const stack=(...effects)=>({version:1,effects});
const fade=()=>newEffect('exposure',{settings:{stops:0},keyframes:{stops:[{time:0,value:-2,ease:'linear'},{time:2,value:2,ease:'linear'}]}});
const withLayer=layer=>{const project=createBlankProject();getComp(project).layers.push(layer);return project;};
const reopen=project=>parseProject(JSON.stringify(project)).project;
const stops=(layer,time)=>stackAt(layer,time,30).effects[0].settings.stops;

test('a project without a look keeps its version and gains no fields',()=>{
  const project=withLayer(createLayer('rectangle',{effects:[{id:'b',type:'blur',enabled:true,amount:8}]}));
  assert.deepEqual(reopen(project),project);assert.equal(project.version,1);assert.equal(stampVersion(project),project);
});
test('every starter look survives saving and raises the version',()=>{
  for(const look of STARTER_LOOKS){
    const fx=stackFromLook(look),project=stampVersion(withLayer(withLook(createLayer('text'),fx))),opened=reopen(project);
    assert.equal(project.version,2);assert.equal(opened.version,2);assert.deepEqual(getComp(opened).layers[0].fx,fx);
  }
  const removed=stampVersion({...stampVersion(withLayer(createLayer('text'))),version:2});assert.equal(removed.version,1);
});
test('a newer project is refused, not opened without its content',()=>{assert.throws(()=>parseProject(JSON.stringify({...createBlankProject(),version:3})),/version is not supported/);});
test('only layers with a picture can have a look',()=>{
  assert.equal(canHaveLook(createLayer('video')),true);assert.equal(canHaveLook(createLayer('null')),false);
  assert.throws(()=>reopen(withLayer({...createLayer('audio'),fx:stack(newEffect('glow'))})),/picture/);
});
test('limited and depth effects are refused instead of covering the whole layer',()=>{
  assert.throws(()=>reopen(withLayer({...createLayer('image'),fx:stack(newEffect('depth-blur'))})),/depth/);
  assert.throws(()=>reopen(withLayer({...createLayer('image'),fx:stack({...newEffect('glow'),area:{shape:'ellipse'}})})),/limited to an area/);
});
test('trims and splits leave every keyframe at its moment in the composition',()=>{
  const layer=createLayer('rectangle',{start:1,end:6,fx:stack(fade())}),at=[2,2.5,3];
  const later={...layer,...lookFrom(layer,1.75),start:1.75};
  assert.equal(later.fxOffset,.75);for(const t of at)assert.ok(Math.abs(stops(later,t)-stops(layer,t))<1e-4);
  const earlier={...layer,...lookFrom(layer,.25),start:.25};
  assert.ok(earlier.fx.effects[0].keyframes.stops.every(k=>k.time>=0));for(const t of at)assert.ok(Math.abs(stops(earlier,t)-stops(layer,t))<1e-4);
  const back={...later,...lookFrom(later,1),start:1};assert.equal(back.fxOffset,undefined);assert.deepEqual(back.fx,layer.fx);
  const opened=getComp(reopen(withLayer(later))).layers[0];assert.equal(opened.fxOffset,.75);assert.deepEqual(opened.fx,later.fx);
});
test('the assistant never receives looks, and its edits keep them',()=>{
  const layer=createLayer('rectangle',{id:'box',start:0,end:6,fx:stack(fade())}),project=stampVersion(withLayer(layer)),sent=projectForAI(project);
  assert.ok(!JSON.stringify(sent).includes('exposure'));assert.equal(fingerprintProject(sent),fingerprintProject(project));
  const next=applyProposal(project,{summary:'Start later',baseFingerprint:fingerprintProject(project),mode:'edit',scope:'composition',commands:[{type:'updateLayer',layerId:'box',properties:{start:1}}]}).project;
  assert.equal(getComp(next).layers[0].start,1);assert.ok(Math.abs(stops(getComp(next).layers[0],1.5)-stops(layer,1.5))<1e-4);
});
test('a Flux Exchange file brings a look back',()=>{
  const project=stampVersion(withLayer(withLook(createLayer('text'),stackFromLook(STARTER_LOOKS[1]))));
  const back=toFluxiffects(decodeExchange(encodeExchange({app:'fluxiffects',project}))).project;
  assert.deepEqual(getComp(reopen(back)).layers[0].fx,getComp(project).layers[0].fx);
});
test('removing the last effect removes the look',()=>{assert.equal(projectVersion(withLayer(withLook({...createLayer('text'),fx:stack(fade()),fxOffset:1},stack()))),1);});
