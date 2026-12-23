// The finished picture inside a saved project: a plain image, so the work can be seen without the app that made it.
// Never needed to open a file. A missing or damaged one is ignored, not an error.
export const FINISHED_LIMIT=24*1024*1024;
const PICTURE=/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
export function normalizeFinished(raw){
  if(!raw||typeof raw!=='object'||raw.version!==1||typeof raw.picture!=='string'||raw.picture.length>FINISHED_LIMIT*4/3+64)return null;
  const side=v=>Number.isInteger(v)&&v>0&&v<=16384,match=PICTURE.exec(raw.picture);
  if(!match||!side(raw.width)||!side(raw.height))return null;
  const saved=typeof raw.savedAt==='string'&&raw.savedAt.length<=40&&Number.isFinite(Date.parse(raw.savedAt))?raw.savedAt:null;
  return{version:1,width:raw.width,height:raw.height,savedAt:saved,exact:raw.exact===true&&match[1]==='png',...(Number.isFinite(raw.time)&&raw.time>=0?{time:raw.time}:{}),picture:raw.picture};
}
const read=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('The finished picture could not be read.'));r.readAsDataURL(blob);});
// Draws the finished work at full size: `source` is a canvas, or a function that returns a Blob for 'image/png' or 'image/webp'.
// `limit` is the most bytes the picture may take inside the file (after base64). An exact PNG comes first, then a compact WebP
// (which keeps transparency), then smaller ones. Returns null when nothing fits.
export async function makeFinished(source,{width,height,time,limit=FINISHED_LIMIT*4/3}={}){
  const render=typeof source==='function'?source:type=>new Promise((resolve,reject)=>source.toBlob(b=>b?resolve(b):reject(Error('The finished picture could not be drawn.')),type,.92));
  const most=Math.floor(Math.min(limit,FINISHED_LIMIT*4/3)/4)*3-64,field=async(blob,w,h,exact)=>normalizeFinished({version:1,width:w,height:h,savedAt:new Date().toISOString(),exact,...(time===undefined?{}:{time}),picture:await read(blob)});
  const png=await render('image/png');if(png.size<=most)return field(png,width,height,true);
  const webp=await render('image/webp');if(webp.type==='image/webp'&&webp.size<=most)return field(webp,width,height,false);
  const full=await createImageBitmap(png);
  try{for(const f of [.5,.25,.125]){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(width*f));c.height=Math.max(1,Math.round(height*f));const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(full,0,0,c.width,c.height);const small=await new Promise(r=>c.toBlob(r,'image/webp',.9));if(small&&small.size<=most)return field(small,c.width,c.height,false);}}finally{full.close();}
  return null;
}
