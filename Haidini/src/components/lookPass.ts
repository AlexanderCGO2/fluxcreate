import {EffectStage,changesNothing} from '../../../Fluximiere/src/effect-renderer.mjs';
import {hasActiveStack} from '../../../FluxFX/format.mjs';
import type {Look} from '../engine/look.ts';
export const showsLook=(look:Look|undefined):look is Look=>!!look&&hasActiveStack(look);
/** Draws the finished scene with its look into a canvas of its own. The scene's canvas is only read. */
export class LookPass{
 readonly canvas=document.createElement('canvas');private stage=new EffectStage();private context=this.canvas.getContext('2d')!;
 constructor(){this.canvas.className='look-canvas';this.canvas.setAttribute('aria-hidden','true');}
 resize(width:number,height:number){if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}}
 /** `exact` is for finished files; without it the picture takes a shorter way to the graphics card. Throws when effects cannot be drawn. */
 draw(source:HTMLCanvasElement,look:Look,{time,fps,opaque,exact}:{time:number;fps:number;opaque:boolean;exact:boolean}){
  const {width,height}=source,clip={id:'scene',type:'adjustment',start:0,fx:look};this.resize(width,height);this.context.clearRect(0,0,width,height);
  if(changesNothing(clip,time,fps)){this.context.drawImage(source,0,0);return;}
  this.stage.draw(this.context,clip,{time,fps,opaque,exact,picture:()=>({image:source,width,height}),outlines:[],sourceTime:0,width,height,x:0,y:0,w:width,h:height});
 }
 /** Straight colour, top row first. */
 pixels(){return this.context.getImageData(0,0,this.canvas.width,this.canvas.height).data;}
 dispose(){this.stage.dispose();this.canvas.remove();this.canvas.width=this.canvas.height=1;}
}
