import {z} from 'zod';
import {normalizeStack,definition} from '../../../FluxFX/format.mjs';
// A look is a shared FluxFX effect stack on the finished scene. FluxFX/format.mjs owns the format and its checks.
export type LookKeyframe={time:number;value:number;ease:'linear'|'smooth'|'hold'};
export type LookEffect={id:string;effect:string;version:number;enabled:boolean;settings:Record<string,any>;opacity:number;blend:string;mask:null;keyframes:Record<string,LookKeyframe[]>;author:'you'|'ai'|'ai-pixels';note:string};
export type Look={version:1;effects:LookEffect[]};
// Every saved revision keeps the whole look, and a project file holds 16 MB.
export const MAX_LOOK_BYTES=6*1024*1024;
export const needsDepth=(effect:string)=>definition(effect,undefined)?.needs==='depth';
function readLook(value:unknown):Look{
 const stack=normalizeStack(value) as (Look&{depth?:unknown})|null;
 if(!stack?.effects.length)throw new Error('A look needs at least one effect.');
 // Drawing one of these without its photo would be a wrong result, not a simpler one.
 if(stack.effects.some(e=>e.mask))throw new Error('This look has an effect with a painted area, which belongs to one photo. Remove the area first.');
 if(stack.depth||stack.effects.some(e=>needsDepth(e.effect)))throw new Error('FluxEffects cannot show depth effects in a look yet. Remove them first.');
 if(new TextEncoder().encode(JSON.stringify(stack)).length>MAX_LOOK_BYTES)throw new Error('This look is too large. Use a smaller lookup table.');
 return stack;
}
export const LookSchema=z.unknown().transform((value,ctx):Look=>{try{return readLook(value);}catch(e){ctx.addIssue({code:'custom',message:(e as Error).message});return z.NEVER;}});
export const lookLabels=(look:Look)=>look.effects.map(e=>definition(e.effect,e.version)!.label).join(', ');
