import {makeFinished} from '../../FluxCreate/shared/finished.mjs';
import {heldTime} from './frame-time.mjs';

/** The frame at the playhead as the finished picture of a saved project. A project is always saved, also when its frame cannot be drawn:
 *  media may be offline, or the browser may not draw its effects. Then the file has no picture, never a wrong one. */
export async function finishedFrame(project,time,limit){
  try{
    const at=heldTime(Math.max(0,Math.min(time,project.duration-1e-6)),project.fps),{drawStill}=await import('./video-export.mjs'),canvas=await drawStill(project,at,AbortSignal.timeout(15000));
    try{return await makeFinished(canvas,{width:canvas.width,height:canvas.height,time:at,...(limit?{limit}:{})});}finally{canvas.width=canvas.height=1;}
  }catch{return null;}
}
