import {createSceneRenderer} from '../Haidini/src/embed.ts';
import {createProject,edge,makeNode,validateProject} from '../Haidini/src/engine/project.ts';
import {sceneGraph,sceneTime,sceneView} from './scenes.mjs';

function sceneProject(scene){
  const graph=sceneGraph(scene),project=createProject('00000000-0000-4000-8000-000000000000','blank');
  project.graph.nodes.unshift(...graph.nodes.map((n,i)=>makeNode(n.id,n.type,0,i*150,n.params)));
  project.graph.edges=[...graph.links.map(l=>edge(...l)),...graph.outputs.map(id=>edge(id,'output','scene'))];project.timeline.duration=graph.duration;return validateProject(project);
}
// Draws one scene at a time with the FluxEffects engine. The returned canvas is reused by the next draw.
export function createScenes({workerURL}){
  const renderer=createSceneRenderer({workerURL});let shown='';
  return{
    // `depth` is gray with white near, `subject` is gray with white on the subject. Both show the whole picture.
    // `source` is the photo itself, for water, which bends and mirrors it. Other scenes ignore it.
    async draw(scene,{width,height,depth=null,subject=null,source=null,signal}){
      const {camera,near,far}=sceneView(scene,width/height),key=JSON.stringify(sceneGraph(scene));
      if(key!==shown){shown='';await renderer.setProject(sceneProject(scene));shown=key;}
      const behind=scene.kind==='water'?source:null,picture=depth||subject||behind?{...(behind?{source:behind}:{}),...(depth?{depth}:{}),...(subject?{mask:subject}:{}),subject:.1,near,far,whiteIsNear:true}:undefined;
      return renderer.render({time:sceneTime(scene),width,height,camera,...(picture?{picture}:{}),signal});
    },
    dispose:()=>renderer.dispose(),
  };
}
