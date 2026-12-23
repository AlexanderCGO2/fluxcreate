import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,parseProject,applyPatch,describeCommand} from '../src/engine/project.ts';
import {premultipliedRows,splitAlpha} from '../src/engine/transparentExport.ts';
import {newEffect} from '../../FluxFX/format.mjs';
import {STARTER_LOOKS} from '../../FluxFX/looks.mjs';
import {stackFromLook} from '../../Fluxoto/src/looks.mjs';
import {buildSceneContext} from '../src/flux/context.ts';
import {exportExchange} from '../src/hosted/exchange.mjs';
import {planChange} from '../server/planner.mjs';

const patch=(project,...commands)=>applyPatch(project,{baseRevision:project.revision,summary:'Change look',commands});
const blank=()=>createProject(crypto.randomUUID(),'motion');
const look=(...effects)=>({version:1,effects});
const glow=(values={})=>newEffect('glow',{note:'private client note',...values});

test('scenes saved before looks existed open without a look field',()=>{
  const saved=JSON.parse(JSON.stringify(blank()));
  assert.deepEqual(parseProject(saved),saved);
  assert.equal('look' in parseProject(saved),false);
});
test('every starter look is kept through save and reload',()=>{
  for(const starter of STARTER_LOOKS){
    const value=stackFromLook(starter),next=patch(blank(),{op:'look',value});
    assert.deepEqual(parseProject(JSON.parse(JSON.stringify(next))).look,value,starter.name);
  }
});
test('animated settings are kept',()=>{
  const value=look(glow({keyframes:{amount:[{time:0,value:0,ease:'smooth'},{time:2,value:60,ease:'hold'}]}}));
  assert.deepEqual(patch(blank(),{op:'look',value}).look,value);
});
test('removing a look restores a scene without the field',()=>{
  const next=patch(patch(blank(),{op:'look',value:look(glow())}),{op:'look',value:null});
  assert.equal('look' in next,false);
});
test('a wrong setting is refused with the reason from the shared format',()=>{
  const effect=glow();effect.settings.amount=900;
  assert.throws(()=>patch(blank(),{op:'look',value:look(effect)}),/Glow: Amount must be between 0 and 100/);
});
test('an effect from a newer FluxCreate is refused, not dropped',()=>{
  assert.throws(()=>parseProject({...blank(),look:look({...glow(),version:99})}),/newer version/);
});
test('effects that belong to one photo are refused with a reason',()=>{
  assert.throws(()=>patch(blank(),{op:'look',value:look(newEffect('depth-blur'))}),/depth/i);
  const masked={...glow(),mask:{enabled:true,width:1,height:1,data:'AAAA'}};
  assert.throws(()=>patch(blank(),{op:'look',value:look(masked)}));
});
test('history names the effects but no notes, and the AI sees no notes',()=>{
  const command={op:'look',value:look(glow(),newEffect('grain'))},next=patch(blank(),command);
  assert.equal(describeCommand(command,next),'Set the look: Glow, Grain');
  assert.equal(describeCommand({op:'look',value:null},next),'Remove the look');
  assert.doesNotMatch(JSON.stringify(buildSceneContext(next,'softer',[],[],[],[])),/private client/);
});
test('a scene with a look can still be shared through Flux exchange',()=>{
  const next=patch(blank(),{op:'look',value:look(glow())});
  assert.deepEqual(exportExchange(next,[],undefined).exchange.snapshots.fluxini.project.look,next.look);
});
test('an AI proposal cannot replace or remove the look',async()=>{
  const project=patch(blank(),{op:'look',value:look(glow())}),memory={assemble:()=>({tokenEstimate:1})};
  for(const command of [{op:'look',value:null},{op:'look',value:look(glow())}])
    await assert.rejects(()=>planChange(project,'Change the look',memory,async()=>({object:{summary:'Swap',commands:[command]}})),{name:'ZodError'});
});
test('graded pixels go through the transparent video path unchanged',()=>{
  // Two pixels wide, two high, straight colour with the top row first, as a 2D canvas returns it.
  const straight=Uint8ClampedArray.from([255,0,0,255, 0,255,0,255, 0,0,255,255, 0,0,0,0]);
  const {color,alpha}=splitAlpha(premultipliedRows(straight,2,2),2,2);
  assert.deepEqual([...color],[255,0,0,255, 0,255,0,255, 0,0,255,255, 0,0,0,255]);
  assert.deepEqual([...alpha.slice(0,4)],[255,255,255,0]);
});
