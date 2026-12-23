import test from 'node:test';
import assert from 'node:assert/strict';
import {areaBounds,changedOutside,frameAround,growRect,matchSurroundings,normalizeRepairs,patchPixels,repairAlpha,repairPrompt,hasRepairs} from '../src/repair.mjs';
import {validateProject,newLayer,getAIContext,toMotion,applyAICommands} from '../src/model.mjs';
import {replacePhotoSource} from '../src/photo-source.mjs';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const repair=(more={})=>({id:'r1',x:2,y:3,width:4,height:5,src:png,enabled:true,...more});
const project=(repairs,more={})=>({format:'fluxoto-project',version:3,id:'p',name:'P',width:100,height:100,layers:[newLayer('image',{id:'photo',src:png,repairs,...more})]});
const noise=(n,seed=1)=>{const out=new Uint8ClampedArray(n*4);for(let i=0;i<out.length;i++){seed=seed*16807%2147483647;out[i]=i%4===3?255:seed&255;}return out;};
// The same arithmetic a canvas uses to lay a patch over an opaque photo.
const over=(photo,w,patch,region)=>{const out=photo.slice();for(let y=0;y<region.height;y++)for(let x=0;x<region.width;x++){const p=(y*region.width+x)*4,o=((y+region.y)*w+x+region.x)*4,a=patch[p+3]/255;for(let c=0;c<3;c++)out[o+c]=patch[p+c]*a+photo[o+c]*(1-a);}return out;};

test('every pixel outside the repair area stays identical, for many shapes and sizes',()=>{
  const w=64,h=48;for(let run=1;run<=25;run++){
    const photo=noise(w*h,run),marked=new Uint8Array(w*h);for(let i=0;i<run*9;i++)marked[(7+(i*run)%30)*w+10+(i*7)%40]=255;
    const area=areaBounds(marked,w,h),region=growRect(area,run%6+2,w,h),core=new Uint8Array(region.width*region.height);for(let y=0;y<region.height;y++)for(let x=0;x<region.width;x++)core[y*region.width+x]=marked[(y+region.y)*w+x+region.x];
    const alpha=repairAlpha(core,region.width,region.height,run%6),patch=patchPixels(noise(core.length,run+99),alpha,[9,-7,3]),after=over(photo,w,patch,region);
    assert.equal(changedOutside(photo,after,w,{...region,alpha}),0);assert.ok(changedOutside(photo,after,w)>0,'the area itself does change');
    for(let i=0;i<core.length;i++)if(core[i])assert.equal(alpha[i],255,'what was marked is replaced completely');
  }
});
test('the check notices a single value that is off by one',()=>{const before=noise(100),after=before.slice();after[42*4+1]^=1;assert.equal(changedOutside(before,after,10,{x:0,y:0,width:2,height:2,alpha:new Uint8Array(4).fill(255)}),1);assert.equal(changedOutside(before,after,10,{x:2,y:4,width:1,height:1,alpha:Uint8Array.of(1)}),0);assert.throws(()=>changedOutside(before,after.slice(4),10),/same size/);});
test('new pixels fade out inside the grown area and stop there',()=>{const core=new Uint8Array(21);core[10]=255;const a=repairAlpha(core,21,1,4);assert.deepEqual([...a.slice(4,11)],[0,0,51,102,153,204,255]);assert.equal(a[15],0);});
test('the model sees the area with surroundings, in a shape it can return',()=>{
  const inside=(f,r)=>f.x<=r.x&&f.y<=r.y&&f.x+f.width>=r.x+r.width&&f.y+f.height>=r.y+r.height;
  for(const [r,w,h]of [[{x:0,y:0,width:20,height:20},4000,3000],[{x:3900,y:2900,width:100,height:100},4000,3000],[{x:100,y:100,width:1900,height:200},4000,3000],[{x:10,y:10,width:60,height:900},100,1000],[{x:0,y:0,width:30,height:20},30,20]]){const f=frameAround(r,w,h);assert.ok(inside(f,r),JSON.stringify([f,r]));assert.ok(Math.abs(f.width/f.height/(f.sendWidth/f.sendHeight)-1)<.02);if(f.width<=w)assert.ok(f.x>=0&&f.x+f.width<=w);}
});
test('a steady color shift is corrected and a changed scene is noticed',()=>{const n=400,source=noise(n),alpha=new Uint8Array(n),shifted=source.map((v,i)=>i%4===3?255:v),base=source.map((v,i)=>i%4===3?255:60+v/4),moved=base.map((v,i)=>i%4===3?255:v+8);const steady=matchSurroundings(moved,base,alpha);assert.ok(steady.offset.every(v=>Math.abs(v+8)<.01)&&steady.error<.01);assert.ok(matchSurroundings(noise(n,777),shifted,alpha).error>16);assert.equal(matchSurroundings(moved,base,alpha.fill(1)).error,null);});
test('repairs are saved with the photo and mark the file as version 3',()=>{
  const saved=validateProject(project([repair({model:'test/editor',createdAt:'2026-12-23T10:00:00.000Z',approvedAt:'2026-12-23T09:59:00.000Z',request:'the bin'})]));assert.equal(saved.version,3);assert.deepEqual(validateProject(JSON.parse(JSON.stringify(saved))),saved);assert.equal(saved.layers[0].repairs[0].model,'test/editor');
  assert.equal(validateProject(project(null)).version,1);assert.equal(validateProject(project([])).layers[0].repairs,undefined);
  for(const bad of [{x:-1},{x:1.5},{width:0},{src:'https://example.com/a.png'},{src:'data:image/svg+xml;base64,AAAA'},{enabled:'yes'},{createdAt:'soon'},{width:16384,height:16384}])assert.throws(()=>normalizeRepairs([repair(bad)]),undefined,JSON.stringify(bad));
  assert.throws(()=>normalizeRepairs([repair(),repair()]));assert.throws(()=>validateProject({...project([repair()]),layers:[{...newLayer('text'),repairs:[repair()]}]}),/photo image layers/);
});
test('repairs stay out of AI requests, survive AI edits, and end with their photo',()=>{
  const p=project([repair()]);assert.ok(!JSON.stringify(getAIContext(p)).includes('repairs'));assert.equal(applyAICommands(p,[{type:'updateLayer',id:'photo',values:{opacity:.5}}]).layers[0].repairs.length,1);assert.throws(()=>applyAICommands(p,[{type:'updateLayer',id:'photo',values:{repairs:[]}}]),/cannot change/);
  assert.equal(replacePhotoSource(p,'photo',png).layers[0].repairs,undefined);assert.match(toMotion(p).warnings.join(' '),/visible again/);assert.ok(!hasRepairs({type:'image',repairs:[repair({enabled:false})]}));
});
test('the instruction names the area and the wish, and only mentions magenta when it is used',()=>{assert.match(repairPrompt('a brick wall',{marked:true}),/magenta area of this photo with: a brick wall\./);assert.doesNotMatch(repairPrompt('',{marked:false}),/magenta/);assert.match(repairPrompt('',{marked:false}),/mask/);});
test('a simulation cannot hold repairs, and both use project version 3',async()=>{
  const {validateProject,newLayer}=await import('../src/model.mjs'),{newScene}=await import('../../FluxFX/scenes.mjs'),src='data:image/png;base64,iVBORw0KGgo=',repair={id:'r',x:0,y:0,width:2,height:2,src};
  const project=layer=>({format:'fluxoto-project',version:3,name:'x',width:10,height:10,background:'#ffffff',layers:[layer]}),kind='smoke';
  assert.equal(validateProject(project(newLayer('image',{src,repairs:[repair]}))).version,3);assert.equal(validateProject(project(newLayer('image',{src,scene:newScene(kind,{})}))).version,3);
  assert.throws(()=>validateProject(project({...newLayer('image',{src}),scene:newScene(kind,{}),repairs:[repair]})),/Repairs are supported/);
});
test('removing something asks for background only, and the editor that did best in the trial comes first',async()=>{assert.match(repairPrompt('',{marked:true}),/only the empty background.*Add no object/);const {modelsFor}=await import('../src/ai-calls.mjs'),models=['openai/gpt-image-2','new/editor','spacexai/grok-imagine-image'].map(id=>({id,imageEdit:{supported:true}}));assert.deepEqual(modelsFor('repair',{models}).map(m=>m.id),['spacexai/grok-imagine-image','openai/gpt-image-2','new/editor']);});
test('video models that can keep the shape of the photo come first, unknown ones are not called unfit',async()=>{const {modelsFor,keepsShape}=await import('../src/ai-calls.mjs'),make=(id,aspectRatios)=>({id,capabilities:['motion'],video:{aspectRatios}}),wide=make('google/veo',['16:9','9:16']),grok=make('spacexai/grok-imagine-video',['16:9','3:2']),quiet=make('other/video',[]),photo={width:1500,height:1000};
 assert.deepEqual([wide,grok,quiet].map(m=>keepsShape(m,photo)),[false,true,null]);assert.equal(keepsShape(wide,{width:1920,height:1080}),true);assert.deepEqual(modelsFor('motion',{models:[wide,quiet,grok]},false,photo).map(m=>m.id),[grok.id,quiet.id,wide.id]);});
