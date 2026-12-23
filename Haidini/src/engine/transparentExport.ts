// Transparent delivery helpers. WebGL returns premultiplied pixels, bottom row first;
// PNG and WebM both store straight colour, so edges keep their colour over any background.
export function splitAlpha(pixels:Uint8Array,width:number,height:number){
 const color=new Uint8Array(width*height*4),chroma=Math.ceil(width/2)*Math.ceil(height/2),alpha=new Uint8Array(width*height+chroma*2);
 for(let y=0;y<height;y++)for(let x=0,from=(height-1-y)*width*4,to=y*width;x<width;x++,from+=4,to++){
  const a=pixels[from+3],out=to*4;alpha[to]=a;
  if(a)for(let c=0;c<3;c++)color[out+c]=Math.min(255,Math.round(pixels[from+c]*255/a));
  color[out+3]=255;
 }
 alpha.fill(128,width*height);
 return {color,alpha};
}
/** A 2D canvas returns straight colour, top row first. This gives the layout that WebGL returns. */
export function premultipliedRows(data:Uint8ClampedArray,width:number,height:number){
 const out=new Uint8Array(data.length);
 for(let y=0;y<height;y++)for(let x=0,from=(height-1-y)*width*4,to=y*width*4;x<width;x++,from+=4,to+=4){
  const a=data[from+3];for(let c=0;c<3;c++)out[to+c]=Math.round(data[from+c]*a/255);out[to+3]=a;
 }
 return out;
}
const table=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^n>>>1:n>>>1;return n;});
export function crc32(data:Uint8Array){let c=0xffffffff;for(let i=0;i<data.length;i++)c=table[(c^data[i])&255]^c>>>8;return (c^0xffffffff)>>>0;}
/** Uncompressed ZIP: PNG frames are already compressed. File data stays in Blobs. */
export class ZipWriter{
 private parts:BlobPart[]=[];private directory:BlobPart[]=[];private offset=0;private directorySize=0;private count=0;
 private limit:number;
 constructor(limit=2*1024**3){this.limit=limit;}
 async add(name:string,file:Blob){
  if(this.offset+file.size>this.limit)throw new Error('The PNG frames reached the '+(this.limit/1024**3).toFixed(0)+' GB limit. Choose a shorter range or a smaller size.');
  const label=new TextEncoder().encode(name),crc=crc32(new Uint8Array(await file.arrayBuffer()));
  const header=(signature:number,extra:number)=>{const view=new DataView(new ArrayBuffer(30+extra)),at=extra?6:4;view.setUint32(0,signature,true);if(extra)view.setUint16(4,20,true);
   // Version 2.0, UTF-8 names, stored, 1 January 1980.
   view.setUint16(at,20,true);view.setUint16(at+2,0x800,true);view.setUint16(at+8,33,true);view.setUint32(at+10,crc,true);view.setUint32(at+14,file.size,true);view.setUint32(at+18,file.size,true);view.setUint16(at+22,label.length,true);return view;};
  const local=header(0x04034b50,0),entry=header(0x02014b50,16);entry.setUint32(42,this.offset,true);
  this.parts.push(local.buffer as ArrayBuffer,label,file);this.directory.push(entry.buffer as ArrayBuffer,label);
  this.offset+=30+label.length+file.size;this.directorySize+=46+label.length;this.count++;
 }
 finish(){const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,this.count,true);end.setUint16(10,this.count,true);end.setUint32(12,this.directorySize,true);end.setUint32(16,this.offset,true);return new Blob([...this.parts,...this.directory,end.buffer as ArrayBuffer],{type:'application/zip'});}
}
