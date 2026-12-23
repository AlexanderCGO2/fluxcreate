import {normalizeFinished} from '../../../FluxCreate/shared/finished.mjs';

/** The most a project file may hold. Import refuses anything larger. */
export const MAX_PACKAGE_BYTES=16*1024*1024;
// Room for the other fields of the picture and for the request around the file on import.
const SPARE=4096;
/** A slow simulation may delay the copy this long, in milliseconds. Then it is saved without the picture. */
export const PICTURE_WAIT=30_000;
export type Finished={version:1;width:number;height:number;savedAt:string|null;exact:boolean;time?:number;picture:string};

/**
 * Adds a picture of the finished scene beside the project, so the work can be seen without FluxEffects.
 * `make` gets the bytes it may use. The project is always saved: with no room or no usable picture it comes back as it was.
 */
export async function packWithPicture<T extends object>(pack:T,make:(limit:number)=>Promise<unknown>):Promise<T&{finished?:Finished}>{
  const limit=MAX_PACKAGE_BYTES-new TextEncoder().encode(JSON.stringify(pack)).length-SPARE;
  if(limit<=0)return pack;
  let finished:Finished|null=null;try{finished=normalizeFinished(await make(limit)) as Finished|null;}catch{}
  return finished&&finished.picture.length<=limit?{...pack,finished}:pack;
}
