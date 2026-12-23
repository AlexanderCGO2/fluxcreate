import {pictures,coloursOf,difference,CUT} from './follow.mjs';
import {DepthBuilder,missingDepth} from './depths.mjs';

/** Measures every picture from start to end that has no depth yet. `builder` keeps what was found, also after stopping early.
 *  Returns why it stopped, or '' at the end. */
export async function measureDepth({ai,asset,builder,fps,start,end,room,signal,onPicture}){
  const todo=missingDepth({shots:builder.shots},start,end),runs=[];for(const i of todo)if(runs.at(-1)?.at(-1)===i-1)runs.at(-1).push(i);else runs.push([i]);let done=0;
  for(const run of runs){
    // The measured neighbours on both sides are looked at again, to know whether they belong to the same shot.
    const indexes=[...(builder.has(run[0]-1)?[run[0]-1]:[]),...run,...(builder.has(run.at(-1)+1)?[run.at(-1)+1]:[])];let before=null;
    for await(const {index,bitmap}of pictures(asset,indexes,fps,signal)){
      const spread=coloursOf(bitmap),cut=!!before&&difference(before,spread)>CUT;before=spread;
      if(builder.has(index)){bitmap.close();if(index>run[0]&&!cut)builder.join(index);continue;}
      const {values,width,height,name}=await ai.ask('depth',{bitmap},{transfer:[bitmap],signal});signal?.throwIfAborted();
      const picture=builder.add(index,values,width,height,{cut,note:name});onPicture?.({done:++done,total:todo.length,picture});
      if(builder.characters>room)return 'Finding depth stopped because this project has no room for more. The pictures up to there are kept.';
    }
  }
  return '';
}
