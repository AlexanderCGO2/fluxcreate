import test from 'node:test';import assert from 'node:assert/strict';
import {SCENES,SCENE_NAMES,PLACEMENT,newScene,normalizeScene,sceneGraph,sceneView,sceneTime} from '../scenes.mjs';
import {CATALOG} from '../../Haidini/src/engine/catalog.ts';
import {createProject,makeNode,edge,validateProject} from '../../Haidini/src/engine/project.ts';
const extremes=kind=>{const pick=end=>newScene(kind,{settings:Object.fromEntries(Object.entries(SCENES[kind].controls).filter(([,c])=>c.kind==='number').map(([k,c])=>[k,c[end]]))});return[newScene(kind),pick('min'),pick('max')];};
test('every scene, at every extreme, is a valid FluxEffects project',()=>{
  for(const kind of SCENE_NAMES)for(const scene of extremes(kind)){
    const graph=sceneGraph(scene),project=createProject('00000000-0000-4000-8000-000000000000','blank');
    for(const n of graph.nodes)for(const key of Object.keys(n.params))assert.ok(CATALOG[n.type].params[key],`${n.type}.${key}`);
    project.graph.nodes.unshift(...graph.nodes.map((n,i)=>makeNode(n.id,n.type,0,i*150,n.params)));project.graph.edges=[...graph.links.map(l=>edge(...l)),...graph.outputs.map(id=>edge(id,'output','scene'))];project.timeline.duration=graph.duration;
    validateProject(project);assert.ok(sceneTime(scene)<=graph.duration);
  }
});
const project=(view,point,aspect)=>{const {position:p,target:t,fov}=view.camera,sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),f=sub(t,p),l=Math.hypot(...f),fwd=f.map(v=>v/l),up=[0,-fwd[2],fwd[1]],d=sub(point,p),z=dot(d,fwd),half=Math.tan(fov*Math.PI/360);return{x:(.5+d[0]/(z*2*half*aspect))*100,y:(.5-dot(d,up)/(z*2*half))*100,z};};
test('the scene lands where the person put it, at the depth they chose',()=>{
  for(const kind of SCENE_NAMES)for(const place of [{x:50,y:50},{x:12,y:88,size:40,distance:10},{x:120,y:-20,size:250,distance:100}])for(const aspect of [.6,1.5]){
    const scene=newScene(kind,{place}),view=sceneView(scene,aspect),at=project(view,[0,0,0],aspect);
    assert.ok(Math.abs(at.x-scene.place.x)<.1&&Math.abs(at.y-scene.place.y)<.1,`${kind} ${JSON.stringify(at)}`);
    const v=1-scene.place.distance/100,z=1/((1/view.far)*(1-v)+(1/view.near)*v);assert.ok(Math.abs(z-at.z)/at.z<.002);assert.ok(view.near<view.far);
  }
});
test('smaller scenes stay inside the camera range',()=>{for(const kind of SCENE_NAMES)for(const size of [PLACEMENT.size.min,PLACEMENT.size.max]){const {away}=sceneView(newScene(kind,{place:{size}}),1.5);assert.ok(away>.5&&away<380,`${kind} ${away}`);}});
test('settings are checked',()=>{
  assert.equal(normalizeScene(null),null);const scene=newScene('smoke',{settings:{wind:-40}});assert.equal(scene.settings.wind,-40);assert.deepEqual(normalizeScene(JSON.parse(JSON.stringify(scene))),scene);
  for(const bad of [{version:2,kind:'smoke'},{version:1,kind:'toString'},{version:1,kind:'smoke',settings:{wind:500}},{version:1,kind:'smoke',settings:{nope:1}},{version:1,kind:'type',settings:{text:'a\nb'}},{version:1,kind:'type',settings:{text:' '}},{version:1,kind:'smoke',order:'behind'},{version:1,kind:'smoke',settings:{color:'red'}}])assert.throws(()=>normalizeScene(bad));
});

test('a scene can name the look of the photo it was drawn over',()=>{assert.equal(normalizeScene({...newScene('water',{photo:'p'}),over:'abc123'}).over,'abc123');assert.equal(newScene('water',{photo:'p'}).over,null);assert.throws(()=>normalizeScene({...newScene('water',{photo:'p'}),over:'<b>'}));});
