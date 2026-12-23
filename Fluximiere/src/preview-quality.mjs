// How much detail the monitor draws effects with while playing. A paused picture and every export are always full quality.
export const QUALITIES=Object.freeze([
  {id:'auto',label:'Auto quality',hint:'Full detail, lowered only when playback cannot keep up. Uses preview copies where they exist'},
  {id:'full',label:'Full quality',hint:'Original footage and full detail'},
  {id:'half',label:'Half quality',hint:'Effects at half size, with preview copies where they exist'},
  {id:'quarter',label:'Quarter quality',hint:'Effects at quarter size, with preview copies where they exist'},
]);
const LEVELS=[{detail:1,copies:false},{detail:.5,copies:true},{detail:.25,copies:true}];
const FIXED={full:0,half:1,quarter:2};
/** Watches how many different frames reach the monitor. After a slow second, Auto goes one step down. */
export class QualityWatch {
  constructor(){this.level=0;this.reset();}
  reset(){this.from=null;this.frames=0;this.last=null;}
  /** frame is the sequence frame drawn, now is in milliseconds, wanted is frames per second. Returns true when the level changed. */
  saw(frame,now,wanted){
    if(this.from===null||now-(this.at??now)>500){this.from=now;this.frames=0;}
    this.at=now;if(frame!==this.last){this.last=frame;this.frames++;}
    const seconds=(now-this.from)/1000;if(seconds<1)return false;
    const slow=this.frames/seconds<Math.min(wanted,60)*.85;this.from=now;this.frames=0;
    if(!slow||this.level>=LEVELS.length-1)return false;this.level++;return true;
  }
}
// A preview copy was made on purpose, so Auto uses it from the start.
export const qualityFor=(choice,level=0)=>{const chosen=LEVELS[FIXED[choice]??level];return choice==='auto'?{...chosen,copies:true}:chosen;};
