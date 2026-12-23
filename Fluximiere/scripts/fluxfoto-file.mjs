// Saves a project the way FluxFoto does, for the browser check that opens it in FluxVideo.
import {drawProject,portableProject,readyImages} from '../../Fluxoto/src/renderer.mjs';
import {createDemoProject,newLayer,toMotion,validateProject} from '../../Fluxoto/src/model.mjs';
import {newEffect} from '../../FluxFX/format.mjs';
import {encodeProject} from '../../FluxCreate/shared/browser.mjs';

import {depthRecord} from '../../Fluxoto/src/depth-tools.mjs';

const W=1430,H=640,places=[['editable',20,20],['masked effect',490,20],['levels too',20,330],['stretched',490,330],['with depth',960,20]],SIZE=[440,290];
function photo(width,height){const c=document.createElement('canvas');c.width=width;c.height=height;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,width,height);g.addColorStop(0,'#203050');g.addColorStop(1,'#d0a070');x.fillStyle=g;x.fillRect(0,0,width,height);x.fillStyle='#e8e0d0';x.beginPath();x.arc(width*.6,height*.4,height*.2,0,7);x.fill();return c.toDataURL('image/png');}
const effects=()=>[newEffect('exposure',{settings:{stops:.7}}),newEffect('vignette',{settings:{amount:60}})];
async function draw(project){const p=validateProject(project),c=document.createElement('canvas');await readyImages(p);drawProject(c,p);return c.getContext('2d').getImageData(0,0,c.width,c.height);}
const mean=(a,b,[,x0,y0])=>{let sum=0;for(let y=y0+4;y<y0+SIZE[1]-4;y++)for(let x=x0+4;x<x0+SIZE[0]-4;x++)for(let k=0;k<3;k++){const i=(y*W+x)*4+k;sum+=Math.abs(a.data[i]-b.data[i]);}return sum/((SIZE[0]-8)*(SIZE[1]-8)*3);};
export async function photoProject(){
  // Near at the bottom and on the disc, far at the top.
  const DW=660,DH=435,depth=depthRecord(Float32Array.from({length:DW*DH},(_,i)=>{const x=i%DW,y=Math.floor(i/DW);return Math.hypot(x-DW*.6,y-DH*.4)<DH*.2?.9:y/DH*.6;}),DW,DH);
  const near=()=>[newEffect('depth-haze',{settings:{amount:70}}),newEffect('living-light'),newEffect('depth-blur',{settings:{focus:10,radius:40}})];
  const mask={enabled:true,width:440,height:290,defaultAlpha:0,src:'',strokes:[{mode:'reveal',size:150,points:[[120,140],[190,140],[260,140]]}]};
  const layers=places.map(([name,x,y],i)=>newLayer('image',{id:`photo-${i}`,name,src:photo(i===3?400:880,580),x,y,width:SIZE[0],height:SIZE[1],fx:i===4?{version:1,effects:near(),depth}:{version:1,effects:i===1?effects().map(e=>({...e,mask})):effects()},...(i===2?{brightness:80}:{})}));
  const project=validateProject({...createDemoProject(),name:'Photo',width:W,height:H,background:'#101019',layers}),shown=await draw(project),without=await draw({...project,layers:project.layers.map(l=>({...l,fx:null}))});
  return {text:encodeProject('fluxoto',project,toMotion(await portableProject(project))),plain:mean(shown,without,places[0])};
}
/** How far the monitor is from FluxFoto's own picture, for each photo. */
export async function compareWithPhoto(monitor,text){
  const shown=await draw(JSON.parse(text).project),c=document.createElement('canvas');c.width=monitor.width;c.height=monitor.height;c.getContext('2d').putImageData(monitor,0,0);
  const same=document.createElement('canvas');same.width=W;same.height=H;const x=same.getContext('2d');x.drawImage(c,0,0,W,H);const now=x.getImageData(0,0,W,H);return Object.fromEntries(places.map(p=>[p[0],mean(now,shown,p)]));
}
