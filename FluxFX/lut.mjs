// 3D lookup tables, stored as 16-bit whole numbers in base64 so that a project file stays plain JSON.
export const LUT_LIMITS=Object.freeze({min:2,max:65,bytes:12*1024*1024});
const encode=bytes=>{let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);};
export function normalizeLut(raw){
  if(raw==null)return null;
  if(typeof raw!=='object'||Array.isArray(raw)||typeof raw.name!=='string'||raw.name.length>240||!Number.isInteger(raw.size)||raw.size<LUT_LIMITS.min||raw.size>LUT_LIMITS.max)throw Error('Invalid lookup table.');
  const bytes=raw.size**3*6;
  if(typeof raw.data!=='string'||raw.data.length!==Math.ceil(bytes/3)*4||!/^[a-z\d+/]+=*$/i.test(raw.data))throw Error('This lookup table is incomplete.');
  return{name:raw.name,size:raw.size,data:raw.data};
}
export function parseCube(text,name='Lookup table'){
  if(typeof text!=='string'||text.length>LUT_LIMITS.bytes)throw Error('Choose a .cube file up to 12 MB.');
  let size=0;const values=[];
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();if(!line||line.startsWith('#')||/^TITLE\b/i.test(line))continue;
    if(/^LUT_1D_SIZE\b/i.test(line))throw Error('This is a 1D table. Choose a 3D .cube file.');
    if(/^LUT_3D_SIZE\b/i.test(line)){size=Number(line.split(/\s+/)[1]);if(!Number.isInteger(size)||size<LUT_LIMITS.min||size>LUT_LIMITS.max)throw Error('3D tables from 2 to 65 points per side are supported.');continue;}
    if(/^DOMAIN_(MIN|MAX)\b/i.test(line)){const expected=/MIN/i.test(line)?0:1;if(line.split(/\s+/).slice(1).some(v=>Number(v)!==expected))throw Error('Only tables with a 0 to 1 input range are supported.');continue;}
    const numbers=line.split(/\s+/).map(Number);
    if(numbers.length!==3||numbers.some(n=>!Number.isFinite(n)))throw Error('This .cube file has a line that could not be read.');
    values.push(...numbers);
    if(values.length>LUT_LIMITS.max**3*3)throw Error('This .cube file has too many values.');
  }
  if(!size)throw Error('This .cube file does not state its 3D size.');
  if(values.length!==size**3*3)throw Error('This .cube file is incomplete.');
  const bytes=new Uint8Array(values.length*2);
  values.forEach((v,i)=>{const n=Math.round(Math.min(1,Math.max(0,v))*65535);bytes[i*2]=n&255;bytes[i*2+1]=n>>8;});
  return normalizeLut({name:name.slice(0,240),size,data:encode(bytes)});
}
// Four floats per entry, red changing fastest, ready for a 3D texture.
export function lutTable(lut){
  const text=atob(lut.data),table=new Float32Array(lut.size**3*4).fill(1);
  for(let i=0,entry=0;entry<lut.size**3;entry++)for(let c=0;c<3;c++,i+=2)table[entry*4+c]=(text.charCodeAt(i)|text.charCodeAt(i+1)<<8)/65535;
  return table;
}
