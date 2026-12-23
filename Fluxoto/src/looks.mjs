import {newEffect,normalizeStack} from '../../FluxFX/format.mjs';
const KEY='fluxfoto-looks-v1',LIMIT=40;
// A look carries effects but never masks or depth, because those belong to one picture.
export const lookFromStack=(name,fx)=>({name:name.trim().slice(0,60),effects:fx.effects.map(({id,mask,author,note,...e})=>e)});
export const stackFromLook=look=>normalizeStack({version:1,effects:look.effects.map(e=>{const {id}=newEffect(e.effect);return{...e,id,author:'you'};})});
export function readLooks(storage=localStorage){
  try{const saved=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(saved)?saved.filter(look=>{try{return typeof look.name==='string'&&!!stackFromLook(look);}catch{return false;}}).slice(0,LIMIT):[];}catch{return[];}
}
export function writeLooks(looks,storage=localStorage){
  if(looks.length>LIMIT)throw Error(`Keep up to ${LIMIT} looks. Remove one first.`);
  try{storage.setItem(KEY,JSON.stringify(looks));}catch{throw Error('There is no room left on this device for another look. Looks with a lookup table are the largest.');}
}
