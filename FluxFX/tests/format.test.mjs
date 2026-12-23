import test from 'node:test';
import assert from 'node:assert/strict';
import {EFFECT_NAMES,activeEffects,curveAt,curveTable,definition,describeEffect,hasActiveStack,lutTable,newEffect,normalizePoints,normalizeStack,parseCube,settingsAt} from '../index.mjs';

const stack=(...effects)=>({version:1,effects});
test('all twelve effects start visible, reset to neutral and describe themselves',()=>{
  assert.equal(EFFECT_NAMES.length,12);
  for(const name of EFFECT_NAMES){
    const entry=newEffect(name),def=definition(name),neutral=normalizeStack(stack({effect:name})).effects[0];
    assert.ok(describeEffect(entry).length>5);assert.equal(!!def.active(neutral.settings),false,name+' neutral');
    if(!['curves','lut'].includes(name))assert.ok(def.active(entry.settings),name+' start');
  }
});
test('a stack survives saving and reopening unchanged',()=>{
  const mask={enabled:true,width:8,height:6,src:'',defaultAlpha:0,strokes:[{mode:'reveal',size:2,points:[[1,1],[4,4]]}],invert:true};
  const saved=normalizeStack(stack(newEffect('glow',{author:'ai',note:'Softer lamps',opacity:.5,blend:'screen',mask,keyframes:{amount:[{time:2,value:80},{time:0,value:10,ease:'linear'}]}}),newEffect('curves')));
  assert.deepEqual(normalizeStack(JSON.parse(JSON.stringify(saved))),saved);assert.equal(saved.effects[0].mask.invert,true);
  assert.deepEqual(saved.effects[0].keyframes.amount.map(k=>k.time),[0,2]);
});
test('invalid, unknown and newer content is refused with a clear message',()=>{
  assert.equal(normalizeStack(null),null);assert.equal(normalizeStack(stack()),null);
  for(const [raw,message] of [
    [{version:2,effects:[]},/newer version/],[stack({effect:'sparkle'}),/Unknown effect/],[stack({effect:'constructor'}),/Unknown effect/],[stack({effect:'glow',version:9}),/newer version of Glow/],
    [stack({effect:'glow',settings:{amount:101}}),/between 0 and 100/],[stack({effect:'glow',settings:{amount:NaN}}),/between/],[stack({effect:'glow',settings:{shine:1}}),/no setting/],
    [stack({effect:'glow',opacity:2}),/opacity/],[stack({effect:'glow',blend:'burn'}),/blend/],[stack({effect:'glow',author:'someone'}),/author/],
    [stack({effect:'glow',id:'a'},{effect:'grain',id:'a'}),/same id/],[stack({effect:'glow',keyframes:{hue:[]}}),/cannot animate/],
    [stack({effect:'glow',keyframes:{amount:[{time:1,value:1},{time:1,value:2}]}}),/same time/],[stack({effect:'glow',mask:{enabled:true,width:1,height:1,src:'https://example.com/a.png',strokes:[],defaultAlpha:255}}),/local PNG/],
    [stack(...Array.from({length:25},()=>({effect:'glow'}))),/up to 24/],
  ])assert.throws(()=>normalizeStack(raw),message);
});
test('only effects that change pixels are active',()=>{
  const s=normalizeStack(stack(newEffect('glow',{enabled:false}),{effect:'exposure'},newEffect('grain',{opacity:0}),newEffect('vignette')));
  assert.deepEqual(activeEffects(s).map(e=>e.entry.effect),['vignette']);assert.equal(hasActiveStack(s),true);
  assert.equal(hasActiveStack(normalizeStack(stack({effect:'exposure'}))),false);assert.equal(hasActiveStack(null),false);
});
test('keyframes ease, hold and stay flat outside their range',()=>{
  const e=ease=>normalizeStack(stack({effect:'exposure',keyframes:{stops:[{time:1,value:0,ease},{time:3,value:2}],opacity:[{time:0,value:.5}]}})).effects[0];
  assert.equal(settingsAt(e('linear'),2).settings.stops,1);assert.equal(settingsAt(e('linear'),1.5).settings.stops,.5);
  assert.ok(settingsAt(e('smooth'),1.5).settings.stops<.5);assert.equal(settingsAt(e('hold'),2.9).settings.stops,0);
  assert.equal(settingsAt(e('linear'),0).settings.stops,0);assert.equal(settingsAt(e('linear'),9).settings.stops,2);assert.equal(settingsAt(e('linear'),2).opacity,.5);
});
test('curves pass through their points, never overshoot and combine in order',()=>{
  const points=[[0,0],[.25,.1],[.5,.9],[1,1]];for(const [x,y] of points)assert.ok(Math.abs(curveAt(points,x)-y)<1e-9);
  const values=curveAt(points,Array.from({length:501},(_,i)=>i/500));assert.ok(values.every((v,i)=>v>=0&&v<=1&&(!i||v>=values[i-1]-1e-9)));
  const line=normalizePoints(),table=curveTable({rgb:[[0,1],[1,0]],red:line,green:[[0,0],[1,.5]],blue:line},256);
  assert.equal(table[0],1);assert.equal(table[1],.5);assert.equal(table[255*4],0);
  assert.throws(()=>normalizePoints([[0,0],[.5,.5],[.5,.6],[1,1]]),/left to right/);assert.throws(()=>normalizePoints([[.1,0],[1,1]]),/start at 0/);
});
test('.cube files load, and unsupported ones say why',()=>{
  const rows=[];for(let b=0;b<2;b++)for(let g=0;g<2;g++)for(let r=0;r<2;r++)rows.push(`${r} ${g} ${b}`);
  const lut=parseCube(`TITLE "x"\n# note\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n${rows.join('\r\n')}\n`,'Identity');
  assert.deepEqual([...lutTable(lut).slice(4,8)],[1,0,0,1]);assert.equal(normalizeStack(stack({effect:'lut',settings:{lut}})).effects[0].settings.lut.name,'Identity');
  assert.throws(()=>parseCube('LUT_1D_SIZE 4'),/1D/);assert.throws(()=>parseCube('LUT_3D_SIZE 2\n0 0 0'),/incomplete/);assert.throws(()=>parseCube('LUT_3D_SIZE 99'),/2 to 65/);assert.throws(()=>parseCube('LUT_3D_SIZE 2\nDOMAIN_MAX 2 2 2'),/0 to 1/);
});
