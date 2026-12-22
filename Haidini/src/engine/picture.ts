import {z} from 'zod';
// A picture is the photo or clip a scene is composed into. Projects keep a reference and
// settings only; the files themselves stay in this browser's storage, keyed by content hash.
export const MediaSchema=z.object({hash:z.string().regex(/^[0-9a-f]{64}$/),kind:z.enum(['image','video']),name:z.string().min(1).max(200),width:z.number().int().min(1).max(16384),height:z.number().int().min(1).max(16384),duration:z.number().positive().max(999999).optional()}).strict();
export type PictureMedia=z.infer<typeof MediaSchema>;
type Size={width:number;height:number};
/** Masks and depth maps may be any resolution, but must show the same frame as the picture. */
export function sameFraming(a:Size,b:Size){const ratio=a.width/a.height/(b.width/b.height);return Math.abs(ratio-1)<=.02;}
const Distance=z.number().min(.1).max(400);
export const PictureSchema=z.object({source:MediaSchema,mask:MediaSchema.optional(),depth:MediaSchema.optional(),
 // Metres from the camera. The mask is a flat card at `subject`; depth runs from `near` to `far`.
 subject:Distance,near:Distance,far:Distance,whiteIsNear:z.boolean()}).strict().superRefine((p,ctx)=>{
 if(p.far<=p.near)ctx.addIssue({code:'custom',message:'Set the far distance behind the near distance.'});
 for(const [key,label] of [['mask','mask'],['depth','depth map']] as const)if(p[key]&&!sameFraming(p[key],p.source))ctx.addIssue({code:'custom',message:'The '+label+' needs the same framing as the picture.'});
});
export type PictureRole='source'|'mask'|'depth';
export type Picture=z.infer<typeof PictureSchema>;
const metres=(value:number)=>Math.round(Math.max(.1,Math.min(400,value))*10)/10;
/** Starting distances. The subject sits just before the point the camera looks at, so objects there appear behind it. */
export function pictureDefaults(cameraDistance:number){const subject=metres(Math.min(130,Math.max(1,cameraDistance*.8)));return {subject,near:metres(subject*.6),far:metres(subject*4),whiteIsNear:true};}
/** Largest export with the picture's framing. Even sides keep video chroma aligned. */
export function pictureSize(source:Size,longest=3840):Size{const scale=Math.min(1,longest/Math.max(source.width,source.height)),even=(n:number)=>Math.max(2,Math.floor(n*scale/2+1e-6)*2);return {width:even(source.width),height:even(source.height)};}
