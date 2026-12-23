import test from 'node:test';
import assert from 'node:assert/strict';
import {directionsFor,takesOn,scaleProposal,strengthsOf} from '../src/directions.mjs';
import {applyAICommands,newLayer,validateProject} from '../src/model.mjs';
const src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const make=(more={})=>validateProject({format:'fluxoto-project',version:1,id:'p',name:'P',width:300,height:200,layers:[newLayer('image',{id:'photo',src,x:0,y:0,width:300,height:200,...more}),newLayer('text',{id:'words'})]});
test('every direction offers three different, editable takes and touches only the named photo',()=>{
  const p=make();for(const {id}of directionsFor(p.layers[0],p)){const takes=takesOn(p,'photo',id);assert.equal(takes.length,3);assert.equal(new Set(takes.map(t=>JSON.stringify(t.project.layers[0]).replaceAll(/"id":"[^"]+"/g,''))).size,3,id);for(const t of takes){assert.deepEqual(t.project.layers[1],p.layers[1]);assert.equal(t.project.layers[0].src,src);if(id!=='closer')assert.ok(t.project.layers[0].fx.effects.every(e=>e.author==='you'));assert.doesNotMatch(t.name+t.says,/best|recommend/i);}}
});
test('locked means locked, and closer is only offered when the photo fills the canvas',()=>{
  const locked=make({locked:true});assert.deepEqual(directionsFor(locked.layers[0],locked),[]);assert.throws(()=>takesOn(locked,'photo','colder'),/unlocked/);assert.throws(()=>takesOn(make(),'words','colder'));
  const small=make({width:100});assert.ok(!directionsFor(small.layers[0],small).some(d=>d.id==='closer'));
  for(const {project}of takesOn(make(),'photo','closer')){const l=project.layers[0];assert.ok(l.x<=0&&l.y<=0&&l.x+l.width>=300-1e-9&&l.y+l.height>=200-1e-9);assert.ok(Math.abs(l.width/l.height-1.5)<1e-9);}
});
test('a proposal can be weaker or stronger without asking again',()=>{
  const p=make({brightness:110}),after=applyAICommands(p,[{type:'addEffect',id:'photo',effect:'white-balance',settings:{warmth:-40}},{type:'addEffect',id:'photo',effect:'glow',settings:{amount:80,size:70}},{type:'updateLayer',id:'photo',values:{brightness:130}}]);
  const less=scaleProposal(p,after,.5).layers[0],more=scaleProposal(p,after,1.6).layers[0];assert.equal(less.fx.effects[0].settings.warmth,-20);assert.equal(more.fx.effects[1].settings.amount,100);assert.equal(more.fx.effects[1].settings.size,70);assert.equal(less.brightness,120);assert.equal(more.brightness,142);
  assert.deepEqual(strengthsOf(p,after).map(s=>s.name),['A little','As asked','Further']);assert.equal(strengthsOf(p,applyAICommands(p,[{type:'updateLayer',id:'words',values:{text:'Hi'}}])).length,1);
  const curves=applyAICommands(p,[{type:'addEffect',id:'photo',effect:'curves',settings:{curves:{rgb:[[0,0],[.5,.7],[1,1]]}}}]);assert.ok(Math.abs(scaleProposal(p,curves,.5).layers[0].fx.effects[0].settings.curves.rgb[1][1]-.6)<1e-9);
});
