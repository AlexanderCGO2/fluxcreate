import {isStill,shiftKeyframes} from './simulations.mjs';

// Sequence times are stored in seconds, but every decision about which frame is showing is made in whole frames.
// Seconds such as 7/30+2/30 land a rounding error away from 9/30; comparing them directly blanks or repeats a frame at a cut.

// Media containers round frame times (WebM to whole milliseconds), so a frame can begin just after its nominal time.
// Reading 1 ms later reaches it, and is far below one frame at any supported rate.
export const SOURCE_FRAME_EPSILON=1e-3;
// Tolerance in frames for a time that should sit exactly on a frame boundary.
const GRID=1e-3;
/** Clips with a running time of their own, so a trim at the start also moves where they start. */
export const isTimed=clip=>clip.type==='video'||clip.type==='audio'||clip.type==='scene';
const NTSC_RATES=[24,30,48,60,120];
const ntscBase=fps=>NTSC_RATES.find(rate=>Math.abs(fps-rate*1000/1001)<.001)??0;

/** Whole rates stay whole and NTSC rates become the exact n*1000/1001; other rates keep three decimals. 0 when unusable. */
export function tidyFrameRate(fps){
  if(!Number.isFinite(fps)||fps<1||fps>120)return 0;
  const whole=Math.round(fps);if(Math.abs(fps-whole)<.01)return whole;
  const base=NTSC_RATES.find(rate=>Math.abs(fps-rate*1000/1001)<.01);return base?base*1000/1001:Math.round(fps*1000)/1000;
}
/** The frame on screen at a time. */
export const frameIndex=(time,fps)=>Math.floor(time*fps+GRID);
export const frameTime=(frame,fps)=>frame/fps;
/** The start of the frame on screen at a time. */
export const heldTime=(time,fps)=>frameIndex(time,fps)/fps;
/** The frame boundary closest to a time, for edits. */
export const snapTime=(time,fps)=>Math.round(time*fps)/fps;
/** Frames needed to show a whole duration; a partial last frame counts. */
export const frameCount=(duration,fps)=>Math.max(1,Math.ceil(duration*fps-GRID));
/** First frame of a clip and the first frame after it. Clips that touch in time always share this boundary. */
export const clipFrames=(clip,fps)=>[Math.ceil(clip.start*fps-GRID),Math.ceil((clip.start+clip.duration)*fps-GRID)];
export function clipShows(clip,time,fps){const frame=frameIndex(time,fps),[from,to]=clipFrames(clip,fps);return frame>=from&&frame<to;}
/** Source position for a sequence time, without the read offset. */
export const clipSourceTime=(clip,time)=>clip.sourceIn+Math.max(0,time-clip.start)*clip.playbackRate;
/** Where to read a source so that the frame covering this position is the one decoded. */
export const sourceReadTime=(source,duration=Infinity)=>Math.min(source+SOURCE_FRAME_EPSILON,Math.max(source,duration-SOURCE_FRAME_EPSILON));

/** Put a clip on the frame grid. A clip shortened by the snap keeps valid fades. */
export function snapClip(clip,fps){
  const start=snapTime(clip.start,fps),end=Math.max(Math.round(start*fps)+1,Math.round((clip.start+clip.duration)*fps))/fps;
  return withDuration({...clip,start},Math.max(.01,end-start));
}
function withDuration(clip,duration){
  const next={...clip,duration};for(const key of ['fadeIn','fadeOut'])if(clip[key]>duration&&clip[key]<=clip.duration)next[key]=duration;return next;
}
/** Whole frames that fit inside a source; a partial last frame has no picture of its own. */
export const wholeFrames=(duration,fps)=>Math.max(1,Math.floor(duration*fps+GRID))/fps;

/** Move or trim a clip by a pointer distance in seconds; the edge being dragged lands on a frame. */
export function dragClip(clip,mode,seconds,fps){
  const end=clip.start+clip.duration;
  if(mode==='move')return {...clip,start:Math.max(0,snapTime(clip.start+seconds,fps))};
  if(mode==='out'){const duration=Math.max(.01,1/fps,snapTime(end+seconds,fps)-clip.start);return {...clip,duration,fadeIn:Math.min(clip.fadeIn,duration),fadeOut:Math.min(clip.fadeOut,duration)};}
  const timed=isTimed(clip),still=timed&&clip.scene&&isStill(clip.scene),earliest=timed&&!still?Math.max(0,clip.start-clip.sourceIn/clip.playbackRate):0;
  // Bounds are rounded inwards so a clamped edge is still a whole frame.
  const first=Math.max(0,Math.ceil(earliest*fps-GRID)),last=Math.ceil(end*fps-GRID)-1,start=Math.max(first,Math.min(last,Math.round((clip.start+seconds)*fps)))/fps,duration=Math.max(.01,end-start);
  const from=clip.sourceIn+(start-clip.start)*clip.playbackRate,early=still?Math.min(0,from):0;
  return {...clip,...(early?{scene:shiftKeyframes(clip.scene,-early)}:{}),...(clip.fx?{fxOffset:(clip.fxOffset??0)+start-clip.start}:{}),start,duration,sourceIn:timed?Math.max(0,from):clip.sourceIn,fadeIn:Math.min(clip.fadeIn,duration),fadeOut:Math.min(clip.fadeOut,duration)};
}

/** Labels count whole frames. 29.97, 59.94 and 119.88 use drop-frame labels (;) so they keep up with the clock. */
export function timecode(seconds,fps=30){
  let frame=Math.max(0,Math.round(seconds*fps)),mark=':';const base=ntscBase(fps),two=v=>String(v).padStart(2,'0');let rate=base||Math.round(fps);
  if(!base&&Math.abs(fps-rate)>1e-6){
    // Other fractional rates have no standard labels: count frames within each real second.
    const s=Math.floor((frame+GRID)/fps);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60,frame-Math.ceil(s*fps-GRID)].map(two).join(':');
  }
  if(base&&base%30===0){
    // Two labels per 30 fps are skipped each minute, except every tenth minute. No picture is dropped.
    const drop=base/15,minute=base*60-drop,ten=minute*10+drop,tens=Math.floor(frame/ten),rest=frame%ten;
    frame+=drop*(9*tens+(rest>=base*60?Math.floor((rest-drop)/minute):0));mark=';';
  }
  const s=Math.floor(frame/rate);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(two).join(':')+mark+two(frame%rate);
}

/** Keep a playing picture with the sound clock. `behind` is how far the picture trails, in source seconds.
 *  Small errors are closed by playing slightly faster or slower; only a large one is worth the pause a seek causes. */
export function followClock(behind,rate,fps){
  const seconds=behind/rate;if(Math.abs(seconds)>.3)return {seek:true,rate};
  const nudge=Math.abs(seconds)<.5/fps?0:Math.max(-.5,Math.min(1,seconds*4));
  // Browsers accept 0.0625 to 16; coarse steps avoid restarting the media clock on every frame.
  return {seek:false,rate:Math.max(.0625,Math.min(16,rate*(1+Math.round(nudge*20)/20)))};
}
